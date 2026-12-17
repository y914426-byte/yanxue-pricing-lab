import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import {
  ensureKnowledgeSchema,
  mapKnowledgeRow,
  normalizeOwnerEmail,
  type KnowledgeScope,
} from '@/lib/ai-planner';
import { syncParkResourceToParkMap } from '@/app/api/ai-knowledge/park-map/route';

export const dynamic = 'force-dynamic';

function parseScope(val: unknown): KnowledgeScope | null {
  if (
    val === 'park_resource' ||
    val === 'internal_case' ||
    val === 'external_reference' ||
    val === 'cost_pricing'
  ) {
    return val;
  }
  return null;
}

function sanitizeImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  let totalChars = 0;
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed.startsWith('data:image/') || trimmed.length > 400_000) continue;
    if (totalChars + trimmed.length > 1_800_000) break;
    out.push(trimmed);
    totalChars += trimmed.length;
    if (out.length >= 6) break;
  }
  return out;
}

async function requireSignedInUser(request: Request) {
  const db = getDb();
  const user = await getGoogleUser(request, () => db);
  if (!user) return null;
  return { user, ownerEmail: normalizeOwnerEmail(user.email), db };
}

export async function GET(request: Request) {
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再使用知识库功能' }, 401);
    }

    const { db, ownerEmail } = auth;
    await ensureKnowledgeSchema(db);

    const url = new URL(request.url);
    const scopeParam = parseScope(url.searchParams.get('scope'));
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const rowsRes = await db
      .prepare('SELECT * FROM knowledge_entries WHERE owner_email = ? ORDER BY updated_at DESC LIMIT 300')
      .bind(ownerEmail)
      .all<Parameters<typeof mapKnowledgeRow>[0]>();
    const allItems = (rowsRes.results || []).map(mapKnowledgeRow);

    const counts = {
      park_resource: allItems.filter((x) => x.scope === 'park_resource').length,
      internal_case: allItems.filter((x) => x.scope === 'internal_case').length,
      external_reference: allItems.filter((x) => x.scope === 'external_reference').length,
      cost_pricing: allItems.filter((x) => x.scope === 'cost_pricing').length,
      total: allItems.length,
    };

    const filtered = allItems.filter((item) => {
      if (scopeParam && item.scope !== scopeParam) return false;
      if (q) {
        const hay = `${item.title} ${item.category} ${item.tags} ${item.content} ${item.sourceName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return authReply({ items: filtered, counts, canEdit: true, userEmail: ownerEmail });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '读取知识库失败' },
      500
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) return authReply({ error: '请先登录后再操作知识库' }, 401);

    const { db, user, ownerEmail } = auth;
    await ensureKnowledgeSchema(db);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求参数无效' }, 400);

    // 快捷动作：一键将当前账号下的研学方案库同步沉淀至内部案例库
    if (body.action === 'sync_internal_schemes') {
      const schemesRes = await db
        .prepare(
          'SELECT id, title, file_name, raw_text FROM scheme_documents WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 50'
        )
        .bind(user.userId)
        .all<{ id: string; title: string; file_name: string; raw_text: string }>();
      const existingRes = await db
        .prepare("SELECT id FROM knowledge_entries WHERE owner_email = ? AND id LIKE 'scheme-sync-%'")
        .bind(ownerEmail)
        .all<{ id: string }>();
      const existingIds = new Set((existingRes.results || []).map((r) => r.id));

      const now = new Date().toISOString();
      const toInsert = (schemesRes.results || []).filter(
        (s) =>
          !existingIds.has(`scheme-sync-${ownerEmail}-${s.id}`) &&
          !existingIds.has(`scheme-sync-${s.id}`)
      );

      if (toInsert.length > 0) {
        await db.batch(
          toInsert.map((s) =>
            db
              .prepare(
                `INSERT INTO knowledge_entries
                 (id, owner_email, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
                 VALUES (?, ?, 'internal_case', ?, '历史研学方案沉淀', '内部方案,历史案例', '', '', '', ?, ?, 1, ?, ?, ?)`
              )
              .bind(
                `scheme-sync-${ownerEmail}-${s.id}`,
                ownerEmail,
                s.title,
                s.raw_text.slice(0, 6000),
                `研学方案库：${s.file_name}`,
                ownerEmail,
                now,
                now
              )
          )
        );
      }

      return authReply({
        ok: true,
        importedCount: toInsert.length,
        totalScanned: (schemesRes.results || []).length,
      });
    }

    const scope = parseScope(body.scope);
    const title = String(body.title || '').trim().slice(0, 120);
    const content = String(body.content || '').trim().slice(0, 20000);
    if (!scope || !title || !content) {
      return authReply({ error: '请选择知识分区并填写标题与详细内容' }, 400);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const imagesJson = JSON.stringify(sanitizeImages(body.images));

    const category = String(body.category || '通用').trim().slice(0, 40) || '通用';
    const tags = String(body.tags || '').trim().slice(0, 200);
    const capacity = String(body.capacity || '').trim().slice(0, 80);
    const durationHint = String(body.durationHint || '').trim().slice(0, 80);
    const seasonHint = String(body.seasonHint || '').trim().slice(0, 80);

    await db
      .prepare(
        `INSERT INTO knowledge_entries
         (id, owner_email, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, images_json, is_active, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .bind(
        id,
        ownerEmail,
        scope,
        title,
        category,
        tags,
        capacity,
        durationHint,
        seasonHint,
        content,
        String(body.sourceName || '').trim().slice(0, 100),
        imagesJson,
        ownerEmail,
        now,
        now
      )
      .run();

    if (scope === 'park_resource') {
      await syncParkResourceToParkMap(
        db,
        'upsert',
        {
          title,
          category,
          tags,
          capacity,
          durationHint,
          seasonHint,
          content,
        },
        ownerEmail
      );
    }

    return authReply({ ok: true, id });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '保存知识条目失败' },
      500
    );
  }
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) return authReply({ error: '请先登录后再修改知识库' }, 401);

    const { db, ownerEmail } = auth;
    await ensureKnowledgeSchema(db);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id || !body) return authReply({ error: '缺少条目 ID' }, 400);

    const existing = await db
      .prepare('SELECT * FROM knowledge_entries WHERE id = ? AND owner_email = ?')
      .bind(id, ownerEmail)
      .first<Parameters<typeof mapKnowledgeRow>[0]>();
    if (!existing) return authReply({ error: '未找到对应知识条目' }, 404);

    const now = new Date().toISOString();
    const scope = parseScope(body.scope) ?? (existing.scope as KnowledgeScope);
    const isActive =
      typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : existing.is_active;
    const imagesJson = Array.isArray(body.images)
      ? JSON.stringify(sanitizeImages(body.images))
      : existing.images_json ?? '[]';

    const nextTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : existing.title;
    const nextCategory =
      typeof body.category === 'string' ? body.category.trim().slice(0, 40) : existing.category;
    const nextTags =
      typeof body.tags === 'string' ? body.tags.trim().slice(0, 200) : existing.tags;
    const nextCapacity =
      typeof body.capacity === 'string' ? body.capacity.trim().slice(0, 80) : existing.capacity;
    const nextDurationHint =
      typeof body.durationHint === 'string'
        ? body.durationHint.trim().slice(0, 80)
        : existing.duration_hint;
    const nextSeasonHint =
      typeof body.seasonHint === 'string'
        ? body.seasonHint.trim().slice(0, 80)
        : existing.season_hint;
    const nextContent =
      typeof body.content === 'string' && body.content.trim()
        ? body.content.trim().slice(0, 20000)
        : existing.content;

    await db
      .prepare(
        `UPDATE knowledge_entries
         SET scope = ?, title = ?, category = ?, tags = ?, capacity = ?, duration_hint = ?, season_hint = ?, content = ?, source_name = ?, images_json = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND owner_email = ?`
      )
      .bind(
        scope,
        nextTitle,
        nextCategory,
        nextTags,
        nextCapacity,
        nextDurationHint,
        nextSeasonHint,
        nextContent,
        typeof body.sourceName === 'string' ? body.sourceName.trim().slice(0, 100) : existing.source_name,
        imagesJson,
        isActive,
        now,
        id,
        ownerEmail
      )
      .run();

    if (scope === 'park_resource') {
      if (isActive === 1) {
        await syncParkResourceToParkMap(
          db,
          'upsert',
          {
            title: nextTitle,
            previousTitle: existing.title,
            category: nextCategory,
            tags: nextTags,
            capacity: nextCapacity,
            durationHint: nextDurationHint,
            seasonHint: nextSeasonHint,
            content: nextContent,
          },
          ownerEmail
        );
      } else {
        await syncParkResourceToParkMap(db, 'delete', { title: existing.title }, ownerEmail);
      }
    } else if (existing.scope === 'park_resource') {
      await syncParkResourceToParkMap(db, 'delete', { title: existing.title }, ownerEmail);
    }

    return authReply({ ok: true });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '更新知识条目失败' },
      500
    );
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) return authReply({ error: '请先登录后再删除知识条目' }, 401);

    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) return authReply({ error: '缺少条目 ID' }, 400);

    const existing = await auth.db
      .prepare('SELECT scope, title FROM knowledge_entries WHERE id = ? AND owner_email = ?')
      .bind(id, auth.ownerEmail)
      .first<{ scope: string; title: string }>();

    if (!existing) {
      return authReply({ error: '未找到对应知识条目' }, 404);
    }

    await auth.db
      .prepare('DELETE FROM knowledge_entries WHERE id = ? AND owner_email = ?')
      .bind(id, auth.ownerEmail)
      .run();

    if (existing.scope === 'park_resource' && existing.title) {
      await syncParkResourceToParkMap(
        auth.db,
        'delete',
        { title: existing.title },
        auth.ownerEmail
      );
    }

    return authReply({ ok: true });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '删除知识条目失败' },
      500
    );
  }
}
