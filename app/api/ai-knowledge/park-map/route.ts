import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { ensureAdminSchema, isAdminGoogleUser } from '@/lib/admin-auth';
import { callOpenAIJson } from '@/lib/ai/openai';
import { ensureKnowledgeSchema } from '@/lib/ai-planner';
import { DEFAULT_AI_ANALYSIS_MODEL, DEFAULT_OPENAI_API_BASE } from '@/lib/scheme-analyzer';

export const dynamic = 'force-dynamic';

export const PARK_MAP_SETTING_KEY = 'park_map_data';

export type ParkMapZone = {
  title: string;
  category: string;
  indoorOutdoor: '室内' | '户外' | '半室内';
  capacity: string;
  durationHint: string;
  seasonHint: string;
  adjacentZones: string;
  tags: string;
  content: string;
  x?: number;
  y?: number;
};

export type ParkMapRecord = {
  mapName: string;
  imageDataUrl: string;
  overallLayoutSummary: string;
  walkingRoutes: string[];
  zones: ParkMapZone[];
  updatedAt: string;
  updatedBy: string;
};

const PARK_MAP_VISION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['overallLayoutSummary', 'walkingRoutes', 'zones'],
  properties: {
    overallLayoutSummary: { type: 'string' },
    walkingRoutes: { type: 'array', items: { type: 'string' } },
    zones: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'title',
          'category',
          'indoorOutdoor',
          'capacity',
          'durationHint',
          'seasonHint',
          'adjacentZones',
          'tags',
          'content',
          'x',
          'y',
        ],
        properties: {
          title: { type: 'string' },
          category: { type: 'string' },
          indoorOutdoor: { type: 'string', enum: ['室内', '户外', '半室内'] },
          capacity: { type: 'string' },
          durationHint: { type: 'string' },
          seasonHint: { type: 'string' },
          adjacentZones: { type: 'string' },
          tags: { type: 'string' },
          content: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
        },
      },
    },
  },
};

function sanitizeZone(raw: unknown, idx: number): ParkMapZone | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = String(r.title || '').trim().slice(0, 80);
  if (!title) return null;
  const io = String(r.indoorOutdoor || '').trim();
  const indoorOutdoor: '室内' | '户外' | '半室内' =
    io === '室内' || io === '半室内' ? io : '户外';

  const rawX = typeof r.x === 'number' ? r.x : Number(r.x);
  const rawY = typeof r.y === 'number' ? r.y : Number(r.y);
  const hasValidCoords =
    r.x !== undefined &&
    r.x !== null &&
    r.y !== undefined &&
    r.y !== null &&
    Number.isFinite(rawX) &&
    Number.isFinite(rawY);

  return {
    title,
    category: String(r.category || '园区功能分区').trim().slice(0, 40) || '园区功能分区',
    indoorOutdoor,
    capacity: String(r.capacity || '待核定').trim().slice(0, 60),
    durationHint: String(r.durationHint || '30-60 分钟').trim().slice(0, 40),
    seasonHint: String(r.seasonHint || '全年可用').trim().slice(0, 40),
    adjacentZones: String(r.adjacentZones || '').trim().slice(0, 120),
    tags: String(r.tags || '').trim().slice(0, 120),
    content:
      String(r.content || '').trim().slice(0, 800) ||
      `地图识别分区 ${idx + 1}：${title}（${indoorOutdoor}）`,
    ...(hasValidCoords
      ? {
          x: Math.max(0, Math.min(100, Math.round(rawX * 10) / 10)),
          y: Math.max(0, Math.min(100, Math.round(rawY * 10) / 10)),
        }
      : {}),
  };
}

function normalizeParkMapRecord(raw: unknown): ParkMapRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const imageDataUrl = typeof r.imageDataUrl === 'string' ? r.imageDataUrl : '';
  if (!imageDataUrl && !r.overallLayoutSummary && !Array.isArray(r.zones)) {
    return null;
  }

  const zones = Array.isArray(r.zones)
    ? r.zones
        .map((z, idx) => sanitizeZone(z, idx))
        .filter((z): z is ParkMapZone => z !== null)
    : [];

  const walkingRoutes = Array.isArray(r.walkingRoutes)
    ? r.walkingRoutes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 15)
    : [];

  return {
    mapName: String(r.mapName || '园区功能分区平面图').trim().slice(0, 100),
    imageDataUrl,
    overallLayoutSummary: String(r.overallLayoutSummary || '').trim().slice(0, 1200),
    walkingRoutes,
    zones,
    updatedAt: String(r.updatedAt || new Date().toISOString()),
    updatedBy: String(r.updatedBy || ''),
  };
}

export async function readParkMapRecord(db: D1Database): Promise<ParkMapRecord | null> {
  await ensureAdminSchema(db);
  const row = await db
    .prepare('SELECT value, updated_by, updated_at FROM site_settings WHERE key = ?')
    .bind(PARK_MAP_SETTING_KEY)
    .first<{ value: string; updated_by: string; updated_at: string }>();

  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    return normalizeParkMapRecord({
      ...parsed,
      updatedBy: parsed.updatedBy || row.updated_by,
      updatedAt: parsed.updatedAt || row.updated_at,
    });
  } catch {
    return null;
  }
}

async function writeParkMapRecord(db: D1Database, record: ParkMapRecord, userEmail: string) {
  await ensureAdminSchema(db);
  const serialized = JSON.stringify(record);
  if (serialized.length > 1_800_000) {
    throw new Error('园区地图图片体积过大，请压缩至 1MB 以内再上传');
  }
  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .bind(PARK_MAP_SETTING_KEY, serialized, userEmail, record.updatedAt)
    .run();
}

async function requireEditorOrAdmin(request: Request) {
  const db = getDb();
  const user = await getGoogleUser(request, () => db);
  if (!user) return null;
  if (isAdminGoogleUser(user)) return { user, db };
  const role = await checkCalendarUserRole(db, user.email);
  if (!role.canEdit && !role.isAdmin) return null;
  return { user, db };
}

export async function GET() {
  try {
    const db = getDb();
    const parkMap = await readParkMapRecord(db);
    return authReply({ ok: true, parkMap });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '读取园区地图失败' },
      500
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);

  try {
    const auth = await requireEditorOrAdmin(request);
    if (!auth) {
      return authReply(
        { error: '请先使用管理员或编辑人员 Google 账号登录后再操作园区地图' },
        403
      );
    }

    const { db, user } = auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求参数无效' }, 400);

    const action = String(body.action || 'save');
    const now = new Date().toISOString();

    if (action === 'delete') {
      await ensureAdminSchema(db);
      await db.prepare('DELETE FROM site_settings WHERE key = ?').bind(PARK_MAP_SETTING_KEY).run();
      return authReply({ ok: true, parkMap: null });
    }

    const existing = await readParkMapRecord(db);

    if (action === 'recognize') {
      const imageDataUrl = String(body.imageDataUrl || existing?.imageDataUrl || '').trim();
      if (!imageDataUrl.startsWith('data:image/')) {
        return authReply({ error: '请先上传有效的园区平面图图片（JPG/PNG/WebP）' }, 400);
      }
      if (imageDataUrl.length > 1_500_000) {
        return authReply({ error: '园区地图文件过大，请使用较小图片重试' }, 400);
      }

      const mapName =
        String(body.mapName || existing?.mapName || '园区平面导览图').trim().slice(0, 100) ||
        '园区平面导览图';

      let record: ParkMapRecord = {
        mapName,
        imageDataUrl,
        overallLayoutSummary: existing?.overallLayoutSummary || '',
        walkingRoutes: existing?.walkingRoutes || [],
        zones: existing?.zones || [],
        updatedAt: now,
        updatedBy: user.email,
      };

      // 先确保地图图片已持久化到数据库，即使视觉识别失败也不丢失地图
      await writeParkMapRecord(db, record, user.email);

      const envObj = env as unknown as Record<string, unknown>;
      const apiKey = typeof envObj.OPENAI_API_KEY === 'string' ? envObj.OPENAI_API_KEY.trim() : '';
      const baseUrl =
        typeof envObj.OPENAI_API_BASE === 'string' && envObj.OPENAI_API_BASE.trim()
          ? envObj.OPENAI_API_BASE.trim()
          : DEFAULT_OPENAI_API_BASE;
      const model =
        typeof envObj.AI_ANALYSIS_MODEL === 'string' && envObj.AI_ANALYSIS_MODEL.trim()
          ? envObj.AI_ANALYSIS_MODEL.trim()
          : DEFAULT_AI_ANALYSIS_MODEL;

      if (!apiKey) {
        return authReply({
          ok: true,
          recognized: false,
          warning: '已保存园区地图。当前未配置 OPENAI_API_KEY，请在下方手动补充园区功能分区后点击保存并入库。',
          parkMap: record,
        });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);

      try {
        const visionPrompt = `你是“苏州江南农耕文化园”园区空间规划与研学动线专家。
请仔细识别这张园区平面图/导览图中的全部功能分区、出入口、建筑设施、田块区域、步行道路和空间相邻关系。
要求：
1. overallLayoutSummary：用 2-4 句话概括整个园区的空间格局（东西南北方位、主入口/出入口、核心中轴或环线动线）。
2. walkingRoutes：列出 2-4 条不走回头路的推荐研学步行串联动线（例如“西门入口 -> 开营草坪 -> 水稻田体验区 -> 农具工坊 -> 稻田餐厅”）。
3. zones：尽可能完整地提取图中清晰可见或合理标注的所有功能分区（建议 4-15 个），严格只提取图中实际存在的区域，不要凭空编造：
   - title：清晰准确的分区名称
   - category：如“农耕田块”“室内工坊”“餐饮配套”“生态营地”“集散广场”“仓储/服务点”
   - indoorOutdoor：“室内” | “户外” | “半室内”
   - capacity：根据区域尺度给出保守可落地的单批研学接待人数参考（例如“可同时容纳 60-80 人”）
   - durationHint：建议研学停留时长（例如“45-60 分钟”）
   - seasonHint：适用季节或全天说明
   - adjacentZones：紧邻或步行 3 分钟内可达的相邻分区名称（非常关键，用于防折返动线规划）
   - tags：逗号分隔关键词（包含适合的研学活动关键词）
   - content：详述该区在图中的位置、周边配套、雨天/防晒适应性及可开展的研学活动形式。
   - x：该分区中心点在图片中的水平百分比位置（0 表示最左端，100 表示最右端）
   - y：该分区中心点在图片中的垂直百分比位置（0 表示最顶端，100 表示最底端）
必须严格输出符合 Schema 的 JSON。`;

        const pdfTextHint =
          typeof body.pdfTextHint === 'string' ? body.pdfTextHint.trim().slice(0, 3500) : '';
        const visionUserText = pdfTextHint
          ? `请识别园区地图《${mapName}》的全部功能分区与空间动线关系。\n\n以下是从该 PDF 地图中提取到的矢量文字标注，请结合图片方位与文字准确命名分区：\n${pdfTextHint}`
          : `请识别园区地图《${mapName}》的全部功能分区与空间动线关系。`;

        const visionResult = (await callOpenAIJson({
          apiKey,
          baseUrl,
          model,
          systemPrompt: visionPrompt,
          userText: visionUserText,
          imageDataUrls: [imageDataUrl],
          responseSchema: PARK_MAP_VISION_SCHEMA,
          responseName: 'park_map_zones',
          maxOutputTokens: 4000,
          signal: controller.signal,
        })) as Record<string, unknown>;

        const parsedZones = Array.isArray(visionResult.zones)
          ? visionResult.zones
              .map((z, idx) => sanitizeZone(z, idx))
              .filter((z): z is ParkMapZone => z !== null)
          : [];

        record = {
          ...record,
          overallLayoutSummary:
            String(visionResult.overallLayoutSummary || '').trim().slice(0, 1200) ||
            record.overallLayoutSummary,
          walkingRoutes: Array.isArray(visionResult.walkingRoutes)
            ? visionResult.walkingRoutes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 15)
            : record.walkingRoutes,
          zones: parsedZones.length > 0 ? parsedZones : record.zones,
          updatedAt: new Date().toISOString(),
          updatedBy: user.email,
        };

        await writeParkMapRecord(db, record, user.email);

        return authReply({
          ok: true,
          recognized: parsedZones.length > 0,
          warning:
            parsedZones.length === 0
              ? '已保存园区地图，但未自动提取出明确分区文字，可在下方手动添加功能分区。'
              : undefined,
          parkMap: record,
        });
      } catch (err) {
        return authReply({
          ok: true,
          recognized: false,
          warning: `已保存园区地图，但自动识图暂不可用（${
            err instanceof Error ? err.message : '当前模型暂不支持图像识别'
          }）。您可在下方直接手动添加/编辑功能分区后一键入库，同样会增强 AI 动线可靠性。`,
          parkMap: record,
        });
      } finally {
        clearTimeout(timer);
      }
    }

    // action === 'save'：保存地图结构并按需批量入库到园区实景设施
    const imageDataUrl = String(body.imageDataUrl ?? existing?.imageDataUrl ?? '').trim();
    if (imageDataUrl && !imageDataUrl.startsWith('data:image/')) {
      return authReply({ error: '无效的地图图片格式' }, 400);
    }

    const zones = Array.isArray(body.zones)
      ? body.zones
          .map((z, idx) => sanitizeZone(z, idx))
          .filter((z): z is ParkMapZone => z !== null)
      : existing?.zones || [];

    const walkingRoutes = Array.isArray(body.walkingRoutes)
      ? body.walkingRoutes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 15)
      : existing?.walkingRoutes || [];

    const record: ParkMapRecord = {
      mapName: String(body.mapName ?? existing?.mapName ?? '园区功能分区平面图')
        .trim()
        .slice(0, 100),
      imageDataUrl,
      overallLayoutSummary: String(
        body.overallLayoutSummary ?? existing?.overallLayoutSummary ?? ''
      )
        .trim()
        .slice(0, 1200),
      walkingRoutes,
      zones,
      updatedAt: now,
      updatedBy: user.email,
    };

    await writeParkMapRecord(db, record, user.email);

    let importedCount = 0;
    let updatedCount = 0;

    const autoImportZones = body.autoImportZones === true;
    const selectedTitles = Array.isArray(body.selectedTitles)
      ? new Set(body.selectedTitles.map((t) => String(t).trim()))
      : null;

    if (autoImportZones && zones.length > 0) {
      await ensureKnowledgeSchema(db);
      const targetZones = selectedTitles
        ? zones.filter((z) => selectedTitles.has(z.title))
        : zones;

      const existingRes = await db
        .prepare("SELECT id, title FROM knowledge_entries WHERE scope = 'park_resource'")
        .all<{ id: string; title: string }>();
      const existingByTitle = new Map<string, string>();
      for (const row of existingRes.results || []) {
        existingByTitle.set(row.title.trim().toLowerCase(), row.id);
      }

      const statements: D1PreparedStatement[] = [];
      for (const z of targetZones) {
        const enrichedContent = [
          `【空间属性】${z.indoorOutdoor}${z.adjacentZones ? ` ｜ 相邻分区：${z.adjacentZones}` : ''}`,
          z.content,
        ].join('\n');
        const tags = Array.from(
          new Set(
            [z.indoorOutdoor, '园区地图分区', ...z.tags.split(/[,，]/).map((s) => s.trim())].filter(
              Boolean
            )
          )
        ).join(',');

        const existingId = existingByTitle.get(z.title.trim().toLowerCase());
        if (existingId) {
          updatedCount += 1;
          statements.push(
            db
              .prepare(
                `UPDATE knowledge_entries
                 SET category = ?, tags = ?, capacity = ?, duration_hint = ?, season_hint = ?,
                     content = ?, source_name = ?, is_active = 1, updated_at = ?
                 WHERE id = ?`
              )
              .bind(
                z.category,
                tags,
                z.capacity,
                z.durationHint,
                z.seasonHint,
                enrichedContent.slice(0, 18000),
                `园区地图识别：${record.mapName}`,
                now,
                existingId
              )
          );
        } else {
          importedCount += 1;
          statements.push(
            db
              .prepare(
                `INSERT INTO knowledge_entries
                 (id, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
                 VALUES (?, 'park_resource', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
              )
              .bind(
                crypto.randomUUID(),
                z.title,
                z.category,
                tags,
                z.capacity,
                z.durationHint,
                z.seasonHint,
                enrichedContent.slice(0, 18000),
                `园区地图识别：${record.mapName}`,
                user.email,
                now,
                now
              )
          );
        }
      }

      for (let i = 0; i < statements.length; i += 50) {
        await db.batch(statements.slice(i, i + 50));
      }
    }

    return authReply({
      ok: true,
      parkMap: record,
      importedCount,
      updatedCount,
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '操作园区地图失败' },
      500
    );
  }
}
