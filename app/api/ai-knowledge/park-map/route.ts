import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { ensureAdminSchema } from '@/lib/admin-auth';
import { callOpenAIJson } from '@/lib/ai/openai';
import {
  ensureKnowledgeSchema,
  isLegacyOwnerEmail,
  normalizeOwnerEmail,
  parkMapSettingKey,
} from '@/lib/ai-planner';
import {
  inferIndoorOutdoorFromResource,
  mergeParkResourcesIntoMapZones,
  sanitizeRoadEdges,
  stripZoneAttributeHeader,
  type ParkMapRoadEdge,
  type ParkResourceSyncItem,
} from '@/lib/park-map-route';
import { generateParkRoadNetworkEdges } from '@/lib/park-road-backbone';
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
  roadEdges?: ParkMapRoadEdge[];
  updatedAt: string;
  updatedBy: string;
};

const PARK_MAP_VISION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['overallLayoutSummary', 'walkingRoutes', 'zones', 'roadEdges'],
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
    roadEdges: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['fromZone', 'toZone', 'walkingMinutes', 'pathType', 'note'],
        properties: {
          fromZone: { type: 'string' },
          toZone: { type: 'string' },
          walkingMinutes: { type: 'number' },
          pathType: { type: 'string', enum: ['road', 'bridge', 'indoor'] },
          note: { type: 'string' },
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
      stripZoneAttributeHeader(String(r.content || '')).cleanContent.slice(0, 1200) ||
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

  const roadEdges = sanitizeRoadEdges(r.roadEdges);

  return {
    mapName: String(r.mapName || '园区功能分区平面图').trim().slice(0, 100),
    imageDataUrl,
    overallLayoutSummary: String(r.overallLayoutSummary || '').trim().slice(0, 2000),
    walkingRoutes,
    zones,
    roadEdges,
    updatedAt: String(r.updatedAt || new Date().toISOString()),
    updatedBy: String(r.updatedBy || ''),
  };
}

export async function readParkMapRecord(
  db: D1Database,
  ownerEmail: string
): Promise<ParkMapRecord | null> {
  await ensureAdminSchema(db);
  const normalizedOwner = normalizeOwnerEmail(ownerEmail);
  const scopedKey = parkMapSettingKey(normalizedOwner);
  let row = await db
    .prepare('SELECT value, updated_by, updated_at FROM site_settings WHERE key = ?')
    .bind(scopedKey)
    .first<{ value: string; updated_by: string; updated_at: string }>();

  let migratedFromLegacy = false;
  if (!row?.value && isLegacyOwnerEmail(normalizedOwner)) {
    row = await db
      .prepare('SELECT value, updated_by, updated_at FROM site_settings WHERE key = ?')
      .bind(PARK_MAP_SETTING_KEY)
      .first<{ value: string; updated_by: string; updated_at: string }>();
    migratedFromLegacy = Boolean(row?.value);
  }

  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    const normalized = normalizeParkMapRecord({
      ...parsed,
      updatedBy: parsed.updatedBy || row.updated_by,
      updatedAt: parsed.updatedAt || row.updated_at,
    });
    if (normalized && migratedFromLegacy) {
      await writeParkMapRecord(db, normalized, normalizedOwner);
    }
    return normalized;
  } catch {
    return null;
  }
}

async function writeParkMapRecord(db: D1Database, record: ParkMapRecord, ownerEmail: string) {
  await ensureAdminSchema(db);
  const normalizedOwner = normalizeOwnerEmail(ownerEmail);
  const scopedKey = parkMapSettingKey(normalizedOwner);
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
    .bind(scopedKey, serialized, normalizedOwner, record.updatedAt)
    .run();
}

async function requireSignedInUser(request: Request) {
  const db = getDb();
  const user = await getGoogleUser(request, () => db);
  if (!user) return null;
  return { user, ownerEmail: normalizeOwnerEmail(user.email), db };
}

async function readActiveParkResourceItems(
  db: D1Database,
  ownerEmail: string
): Promise<ParkResourceSyncItem[]> {
  await ensureKnowledgeSchema(db);
  const normalizedOwner = normalizeOwnerEmail(ownerEmail);
  const res = await db
    .prepare(
      `SELECT id, title, category, tags, capacity, duration_hint, season_hint, content, updated_at
       FROM knowledge_entries
       WHERE owner_email = ? AND scope = 'park_resource' AND is_active = 1
       ORDER BY updated_at DESC
       LIMIT 200`
    )
    .bind(normalizedOwner)
    .all<{
      id: string;
      title: string;
      category: string;
      tags: string;
      capacity: string;
      duration_hint: string;
      season_hint: string;
      content: string;
      updated_at: string;
    }>();
  return (res.results || []).map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    tags: r.tags,
    capacity: r.capacity,
    durationHint: r.duration_hint,
    seasonHint: r.season_hint,
    content: r.content,
    updatedAt: r.updated_at,
  }));
}

/**
 * 将「园区实景设施」（图二）的新增/修改/删除实时同步到「园区地图打点」（图一）
 */
export async function syncParkResourceToParkMap(
  db: D1Database,
  op: 'upsert' | 'delete',
  payload: {
    title: string;
    previousTitle?: string;
    category?: string;
    tags?: string;
    capacity?: string;
    durationHint?: string;
    seasonHint?: string;
    content?: string;
  },
  ownerEmail: string
): Promise<void> {
  try {
    const normalizedOwner = normalizeOwnerEmail(ownerEmail);
    if (!normalizedOwner) return;
    const existingMap = await readParkMapRecord(db, normalizedOwner);
    if (!existingMap) return;

    const targetTitle = String(payload.title || '').trim().slice(0, 80);
    const prevKey = String(payload.previousTitle || targetTitle).trim().toLowerCase();
    const targetKey = targetTitle.toLowerCase();
    if (!prevKey && !targetKey) return;

    let nextZones = [...(existingMap.zones || [])];
    let nextRoadEdges = [...(existingMap.roadEdges || [])];

    if (op === 'delete') {
      const delKey = targetKey || prevKey;
      nextZones = nextZones.filter((z) => z.title.trim().toLowerCase() !== delKey);
      nextRoadEdges = nextRoadEdges.filter(
        (e) =>
          e.fromZone.trim().toLowerCase() !== delKey &&
          e.toZone.trim().toLowerCase() !== delKey
      );
    } else if (targetTitle) {
      const parsed = stripZoneAttributeHeader(payload.content || '');
      const inferredIo = inferIndoorOutdoorFromResource(payload, parsed.indoorOutdoor);
      const matchIdx = nextZones.findIndex((z) => {
        const key = z.title.trim().toLowerCase();
        return key === prevKey || key === targetKey;
      });

      if (matchIdx >= 0) {
        const prevZone = nextZones[matchIdx];
        const renamed =
          prevZone.title.trim().toLowerCase() !== targetTitle.toLowerCase();
        nextZones[matchIdx] = {
          ...prevZone,
          title: targetTitle,
          category: String(payload.category || prevZone.category || '园区实景场地').trim().slice(0, 40),
          indoorOutdoor: parsed.indoorOutdoor || prevZone.indoorOutdoor || inferredIo,
          capacity: String(payload.capacity || prevZone.capacity || '待核定').trim().slice(0, 60),
          durationHint: String(payload.durationHint || prevZone.durationHint || '30-60 分钟').trim().slice(0, 40),
          seasonHint: String(payload.seasonHint || prevZone.seasonHint || '全年可用').trim().slice(0, 40),
          adjacentZones: (parsed.adjacentZones || prevZone.adjacentZones || '').slice(0, 120),
          tags: String(payload.tags || prevZone.tags || '').trim().slice(0, 120),
          content: parsed.cleanContent.slice(0, 1200) || prevZone.content,
          // 严格保留原有打点坐标
          ...(prevZone.x !== undefined ? { x: prevZone.x } : {}),
          ...(prevZone.y !== undefined ? { y: prevZone.y } : {}),
        };

        if (renamed) {
          const oldKey = prevZone.title.trim().toLowerCase();
          nextRoadEdges = nextRoadEdges.map((e) => ({
            ...e,
            fromZone: e.fromZone.trim().toLowerCase() === oldKey ? targetTitle : e.fromZone,
            toZone: e.toZone.trim().toLowerCase() === oldKey ? targetTitle : e.toZone,
          }));
        }
      } else {
        nextZones.push({
          title: targetTitle,
          category: String(payload.category || '园区实景场地').trim().slice(0, 40) || '园区实景场地',
          indoorOutdoor: inferredIo,
          capacity: String(payload.capacity || '待核定').trim().slice(0, 60) || '待核定',
          durationHint: String(payload.durationHint || '30-60 分钟').trim().slice(0, 40) || '30-60 分钟',
          seasonHint: String(payload.seasonHint || '全年可用').trim().slice(0, 40) || '全年可用',
          adjacentZones: (parsed.adjacentZones || '').slice(0, 120),
          tags: String(payload.tags || '园区实景设施').trim().slice(0, 120),
          content: parsed.cleanContent.slice(0, 1200) || `园区实景设施：${targetTitle}`,
        });
      }
    }

    const updatedRecord: ParkMapRecord = {
      ...existingMap,
      zones: nextZones,
      roadEdges: sanitizeRoadEdges(nextRoadEdges),
      updatedAt: new Date().toISOString(),
      updatedBy: normalizedOwner || existingMap.updatedBy,
    };
    await writeParkMapRecord(db, updatedRecord, normalizedOwner);
  } catch {
    // 双向同步辅助异常不阻断知识库主保存流程
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再查看园区地图' }, 401);
    }

    const { db, ownerEmail } = auth;
    const parkMap = await readParkMapRecord(db, ownerEmail);
    if (!parkMap) {
      return authReply({ ok: true, parkMap: null });
    }
    const resources = await readActiveParkResourceItems(db, ownerEmail);
    const merged = mergeParkResourcesIntoMapZones(parkMap.zones, resources);
    return authReply({
      ok: true,
      parkMap: {
        ...parkMap,
        zones: merged.zones,
      },
    });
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
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply(
        { error: '请先登录后再操作园区地图' },
        401
      );
    }

    const { db, ownerEmail } = auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求参数无效' }, 400);

    const action = String(body.action || 'save');
    const now = new Date().toISOString();

    if (action === 'delete') {
      await ensureAdminSchema(db);
      await db.prepare('DELETE FROM site_settings WHERE key = ?').bind(parkMapSettingKey(ownerEmail)).run();
      if (isLegacyOwnerEmail(ownerEmail)) {
        await db.prepare('DELETE FROM site_settings WHERE key = ?').bind(PARK_MAP_SETTING_KEY).run();
      }
      return authReply({ ok: true, parkMap: null });
    }

    const existing = await readParkMapRecord(db, ownerEmail);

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
        roadEdges: existing?.roadEdges || [],
        updatedAt: now,
        updatedBy: ownerEmail,
      };

      // 先确保地图图片已持久化到数据库，即使视觉识别失败也不丢失地图
      await writeParkMapRecord(db, record, ownerEmail);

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
        const visionPrompt = `你是“苏州江南农耕文化园”资深园区空间规划、道路动线拓扑与研学动线专家。
请像专业导览策划师一样深度剖析这张园区平面图/导览图中的全部功能分区、出入口、湖泊河流与桥梁阻隔、真实可步行道路网、配套服务点及精准坐标。
要求：
1. overallLayoutSummary：用 4-6 句话详尽分析园区空间结构：包含主次出入口方位、周边外部道路/水系边界、园内湖泊水系与过桥节点、核心东西/南北主干道、室内聚集区与户外体验带分布规律、以及游览大环线的合理进出逻辑。
2. walkingRoutes：输出 3-5 条「单向闭环/半环不走回头路、不重复进出同一分区」的推荐研学步行串联动线，格式如“半日顺时针防折返线：北门主入口 -> 游乐区 -> 西门步道过南桥 -> 肥米粒萌宠乐园 -> 东桥 -> 作坊街 -> 北门出”。
3. zones：尽可能完整且细致地提取图中清晰可见或文字标注的所有功能分区与重要配套点位（建议 8-18 个），严格只提取图中实际存在的区域：
   - title：清晰准确的分区名称
   - category：如“出入口与集散”“农耕田块”“室内工坊”“餐饮与休息”“萌宠生态”“户外游乐”“营地草坪”
   - indoorOutdoor：“室内” | “户外” | “半室内”
   - capacity：保守可落地的单批研学接待人数参考（如“单批可容纳 60-80 人，超 80 人建议分 AB 组”）
   - durationHint：建议研学停留时长（如“40-60 分钟”）
   - seasonHint：适用季节/天气/时段提示
   - adjacentZones：沿真实道路或桥梁直连、步行 2-6 分钟内可达的相邻分区名称（严禁把隔湖隔河需绕行的分区写成直连相邻！）
   - tags：逗号分隔关键词
   - content：深入描述（建议 80-180 字）：明确该分区所处具体方位与参照地标、沿哪条路/哪座桥可达、周边是否有卫生间/饮水/遮阳避雨亭/餐厅、场地拥堵风险点以及最适合开展的研学内容。
   - x：中心点在图片中的水平百分比位置（0 最左，100 最右）
   - y：中心点在图片中的垂直百分比位置（0 最顶，100 最底）
4. roadEdges：列出主要相邻分区之间「沿真实道路或桥梁」的实际可步行连通关系（8-20 条）：
   - fromZone / toZone：必须与上方 zones.title 完全一致
   - walkingMinutes：按实际道路/绕湖/过桥长度估算团队步行分钟数（2-15 分钟，比直线距离更保守，考虑带队整队时间）
   - pathType：“road”（主干道/园路）| “bridge”（过桥通道）| “indoor”（室内连廊）
   - note：简述路况、需绕行水系或经由的关键桥梁/路口提示。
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

        const parsedRoadEdges = sanitizeRoadEdges(visionResult.roadEdges);

        record = {
          ...record,
          overallLayoutSummary:
            String(visionResult.overallLayoutSummary || '').trim().slice(0, 2000) ||
            record.overallLayoutSummary,
          walkingRoutes: Array.isArray(visionResult.walkingRoutes)
            ? visionResult.walkingRoutes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 15)
            : record.walkingRoutes,
          zones: parsedZones.length > 0 ? parsedZones : record.zones,
          roadEdges: parsedRoadEdges.length > 0 ? parsedRoadEdges : record.roadEdges,
          updatedAt: new Date().toISOString(),
          updatedBy: ownerEmail,
        };

        await writeParkMapRecord(db, record, ownerEmail);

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

    const roadEdges =
      body.roadEdges !== undefined
        ? sanitizeRoadEdges(body.roadEdges)
        : existing?.roadEdges || [];

    const record: ParkMapRecord = {
      mapName: String(body.mapName ?? existing?.mapName ?? '园区功能分区平面图')
        .trim()
        .slice(0, 100),
      imageDataUrl,
      overallLayoutSummary: String(
        body.overallLayoutSummary ?? existing?.overallLayoutSummary ?? ''
      )
        .trim()
        .slice(0, 2000),
      walkingRoutes,
      zones,
      roadEdges,
      updatedAt: now,
      updatedBy: ownerEmail,
    };

    await writeParkMapRecord(db, record, ownerEmail);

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
        .prepare("SELECT id, title FROM knowledge_entries WHERE owner_email = ? AND scope = 'park_resource'")
        .bind(ownerEmail)
        .all<{ id: string; title: string }>();
      const existingByTitle = new Map<string, string>();
      for (const row of existingRes.results || []) {
        existingByTitle.set(row.title.trim().toLowerCase(), row.id);
      }

      const completedRoadEdges =
        zones.length >= 2
          ? generateParkRoadNetworkEdges(zones, roadEdges).roadEdges
          : roadEdges;

      const formatRoadHint = (e: ParkMapRoadEdge, zoneTitle: string) => {
        const peer =
          e.fromZone.trim().toLowerCase() === zoneTitle.trim().toLowerCase()
            ? e.toZone
            : e.fromZone;
        const kind = e.pathType === 'bridge' ? '过桥' : e.pathType === 'indoor' ? '室内' : '步行';
        return `${peer}(${kind}${e.walkingMinutes}分)`;
      };

      const statements: D1PreparedStatement[] = [];
      for (const z of targetZones) {
        const zKey = z.title.trim().toLowerCase();
        const manualHints = roadEdges
          .filter(
            (e) =>
              e.fromZone.trim().toLowerCase() === zKey ||
              e.toZone.trim().toLowerCase() === zKey
          )
          .map((e) => formatRoadHint(e, z.title));

        const backboneHints = completedRoadEdges
          .filter(
            (e) =>
              (e.fromZone.trim().toLowerCase() === zKey ||
                e.toZone.trim().toLowerCase() === zKey) &&
              String(e.id || '').startsWith('backbone-')
          )
          .map((e) => formatRoadHint(e, z.title));

        const linkedRoadHints = Array.from(new Set([...manualHints, ...backboneHints])).slice(0, 14);

        const cleanBody = stripZoneAttributeHeader(z.content).cleanContent;
        const enrichedContent = [
          `【空间属性】${z.indoorOutdoor}${z.adjacentZones ? ` ｜ 相邻分区：${z.adjacentZones}` : ''}${linkedRoadHints.length > 0 ? ` ｜ 真实道路直达：${linkedRoadHints.join('、')}` : ''}`,
          cleanBody,
        ]
          .filter(Boolean)
          .join('\n');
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
                 WHERE id = ? AND owner_email = ?`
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
                existingId,
                ownerEmail
              )
          );
        } else {
          importedCount += 1;
          statements.push(
            db
              .prepare(
                `INSERT INTO knowledge_entries
                 (id, owner_email, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
                 VALUES (?, ?, 'park_resource', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
              )
              .bind(
                crypto.randomUUID(),
                ownerEmail,
                z.title,
                z.category,
                tags,
                z.capacity,
                z.durationHint,
                z.seasonHint,
                enrichedContent.slice(0, 18000),
                `园区地图识别：${record.mapName}`,
                ownerEmail,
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
