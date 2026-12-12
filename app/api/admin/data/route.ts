import { authReply, sameOrigin } from '@/lib/google-auth';
import { requireAdminUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

type AdminModule = 'events' | 'materials' | 'schemes' | 'prices' | 'reviews' | 'estimates';

function parseModule(value: string | null): AdminModule | null {
  if (
    value === 'events' ||
    value === 'materials' ||
    value === 'schemes' ||
    value === 'prices' ||
    value === 'reviews' ||
    value === 'estimates'
  ) {
    return value;
  }
  return null;
}

async function safeQuery<T>(db: D1Database, sql: string, binds: unknown[] = []): Promise<T[]> {
  try {
    const stmt = binds.length > 0 ? db.prepare(sql).bind(...binds) : db.prepare(sql);
    const res = await stmt.all<T>();
    return res.results || [];
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可访问数据管理接口' }, 403);

    const url = new URL(request.url);
    const mod = parseModule(url.searchParams.get('module'));
    if (!mod) return authReply({ error: '不支持的数据模块' }, 400);

    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const { db } = auth;

    if (mod === 'events') {
      const rows = await safeQuery<Record<string, unknown>>(
        db,
        'SELECT id, event_date, start_time, duration, name, audience, people, place, status, note, updated_at FROM learning_calendar_events ORDER BY event_date DESC, updated_at DESC LIMIT 200'
      );
      const filtered = q
        ? rows.filter((r) =>
            `${r.name || ''} ${r.place || ''} ${r.audience || ''} ${r.event_date || ''}`
              .toLowerCase()
              .includes(q)
          )
        : rows;
      return authReply({ module: mod, items: filtered });
    }

    if (mod === 'materials') {
      const rows = await safeQuery<Record<string, unknown>>(
        db,
        'SELECT id, name, zone, category, quantity, unit, safe_quantity, specification, unit_price, supplier, status, note, updated_at FROM learning_warehouse_materials ORDER BY updated_at DESC LIMIT 200'
      );
      const filtered = q
        ? rows.filter((r) =>
            `${r.name || ''} ${r.zone || ''} ${r.category || ''} ${r.supplier || ''}`
              .toLowerCase()
              .includes(q)
          )
        : rows;
      return authReply({ module: mod, items: filtered });
    }

    if (mod === 'schemes') {
      const rows = await safeQuery<Record<string, unknown>>(
        db,
        'SELECT id, owner_id, title, file_name, file_type, substr(raw_text, 1, 200) AS preview, length(raw_text) AS text_length, created_at, updated_at FROM scheme_documents ORDER BY updated_at DESC LIMIT 200'
      );
      const filtered = q
        ? rows.filter((r) =>
            `${r.title || ''} ${r.file_name || ''} ${r.preview || ''}`.toLowerCase().includes(q)
          )
        : rows;
      return authReply({ module: mod, items: filtered });
    }

    if (mod === 'prices') {
      const catalogs = await safeQuery<Record<string, unknown>>(
        db,
        'SELECT id, name, source, is_active, version, updated_at FROM price_catalogs ORDER BY updated_at DESC LIMIT 50'
      );
      const items = await safeQuery<Record<string, unknown>>(
        db,
        `SELECT pi.id, pi.catalog_id, pc.name AS catalog_name, pi.group_type, pi.category, pi.name, pi.mode, pi.amount, pi.quantity, pi.capacity, pi.project_name, pi.note
         FROM price_items pi
         LEFT JOIN price_catalogs pc ON pc.id = pi.catalog_id
         ORDER BY pi.sort_order ASC, pi.name ASC
         LIMIT 300`
      );
      const filtered = q
        ? items.filter((r) =>
            `${r.name || ''} ${r.category || ''} ${r.project_name || ''} ${r.catalog_name || ''}`
              .toLowerCase()
              .includes(q)
          )
        : items;
      return authReply({ module: mod, items: filtered, catalogs });
    }

    if (mod === 'reviews') {
      const rows = await safeQuery<Record<string, unknown>>(
        db,
        'SELECT id, event_id, event_title, event_date, actual_participants, overall_rating, highlights, issues, optimizations, action_status, updated_by_name, updated_at FROM learning_calendar_reviews ORDER BY event_date DESC, updated_at DESC LIMIT 200'
      );
      const filtered = q
        ? rows.filter((r) =>
            `${r.event_title || ''} ${r.highlights || ''} ${r.issues || ''} ${r.optimizations || ''}`
              .toLowerCase()
              .includes(q)
          )
        : rows;
      return authReply({ module: mod, items: filtered });
    }

    // estimates
    const rows = await safeQuery<Record<string, unknown>>(
      db,
      'SELECT id, owner_id, title, created_at FROM estimates ORDER BY created_at DESC LIMIT 200'
    );
    const filtered = q
      ? rows.filter((r) => `${r.title || ''} ${r.owner_id || ''}`.toLowerCase().includes(q))
      : rows;
    return authReply({ module: mod, items: filtered });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '读取业务数据失败' },
      500
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可执行此操作' }, 403);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const mod = parseModule(typeof body?.module === 'string' ? body.module : null);
    if (!mod || !body) return authReply({ error: '参数无效' }, 400);

    const { db, user } = auth;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    if (mod === 'events') {
      const name = String(body.name || '').trim();
      const eventDate = String(body.event_date || '').trim();
      if (!name || !eventDate) return authReply({ error: '请填写活动名称与日期' }, 400);

      await db
        .prepare(
          `INSERT INTO learning_calendar_events
           (id, event_date, start_time, duration, name, audience, people, place, status, flow, materials_json, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '[]', ?, ?, ?)`
        )
        .bind(
          id,
          eventDate,
          String(body.start_time || '09:00').trim() || '09:00',
          String(body.duration || '2小时').trim() || '2小时',
          name,
          String(body.audience || '').trim(),
          Math.max(0, Number(body.people) || 0),
          String(body.place || '').trim(),
          String(body.status || 'pending').trim() || 'pending',
          String(body.note || '').trim(),
          now,
          now
        )
        .run();
      return authReply({ ok: true, id });
    }

    if (mod === 'materials') {
      const name = String(body.name || '').trim();
      if (!name) return authReply({ error: '请填写物资名称' }, 400);

      await db
        .prepare(
          `INSERT INTO learning_warehouse_materials
           (id, name, zone, category, quantity, unit, safe_quantity, specification, unit_price, supplier, status, note, updated_by_email, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          name,
          String(body.zone || '').trim(),
          String(body.category || '常规物资').trim() || '常规物资',
          Number(body.quantity) || 0,
          String(body.unit || '件').trim() || '件',
          Number(body.safe_quantity) || 0,
          String(body.specification || '').trim(),
          Number(body.unit_price) || 0,
          String(body.supplier || '').trim(),
          String(body.status || 'normal').trim() || 'normal',
          String(body.note || '').trim(),
          user.email,
          now,
          now
        )
        .run();
      return authReply({ ok: true, id });
    }

    if (mod === 'prices') {
      const name = String(body.name || '').trim();
      const catalogId = String(body.catalog_id || '').trim();
      if (!name || !catalogId) return authReply({ error: '请填写项目名称并选择所属价格库' }, 400);

      await db
        .prepare(
          `INSERT INTO price_items
           (id, catalog_id, group_type, category, name, mode, amount, quantity, capacity, min_people, max_people, actual_only, project_name, valid_from, valid_to, note, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 10000, 0, ?, '', '', ?, 0)`
        )
        .bind(
          id,
          catalogId,
          String(body.group_type || 'student').trim() || 'student',
          String(body.category || '其他').trim() || '其他',
          name,
          String(body.mode || 'per_person').trim() || 'per_person',
          Number(body.amount) || 0,
          Number(body.quantity) || 1,
          Math.max(1, Number(body.capacity) || 1),
          String(body.project_name || '').trim(),
          String(body.note || '').trim()
        )
        .run();
      return authReply({ ok: true, id });
    }

    return authReply({ error: '该模块不支持快捷新增，请前往对应功能页操作' }, 400);
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '新增记录失败' },
      500
    );
  }
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可执行修改' }, 403);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const mod = parseModule(typeof body?.module === 'string' ? body.module : null);
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!mod || !id || !body) return authReply({ error: '参数无效' }, 400);

    const { db, user } = auth;
    const now = new Date().toISOString();

    if (mod === 'events') {
      await db
        .prepare(
          `UPDATE learning_calendar_events
           SET event_date = ?, start_time = ?, duration = ?, name = ?, audience = ?, people = ?, place = ?, status = ?, note = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          String(body.event_date || '').trim(),
          String(body.start_time || '09:00').trim() || '09:00',
          String(body.duration || '2小时').trim() || '2小时',
          String(body.name || '').trim(),
          String(body.audience || '').trim(),
          Math.max(0, Number(body.people) || 0),
          String(body.place || '').trim(),
          String(body.status || 'pending').trim(),
          String(body.note || '').trim(),
          now,
          id
        )
        .run();
      return authReply({ ok: true });
    }

    if (mod === 'materials') {
      await db
        .prepare(
          `UPDATE learning_warehouse_materials
           SET name = ?, zone = ?, category = ?, quantity = ?, unit = ?, safe_quantity = ?, specification = ?, unit_price = ?, supplier = ?, status = ?, note = ?, updated_by_email = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          String(body.name || '').trim(),
          String(body.zone || '').trim(),
          String(body.category || '常规物资').trim(),
          Number(body.quantity) || 0,
          String(body.unit || '件').trim(),
          Number(body.safe_quantity) || 0,
          String(body.specification || '').trim(),
          Number(body.unit_price) || 0,
          String(body.supplier || '').trim(),
          String(body.status || 'normal').trim(),
          String(body.note || '').trim(),
          user.email,
          now,
          id
        )
        .run();
      return authReply({ ok: true });
    }

    if (mod === 'schemes') {
      const title = String(body.title || '').trim();
      if (!title) return authReply({ error: '方案标题不能为空' }, 400);
      await db
        .prepare('UPDATE scheme_documents SET title = ?, updated_at = ? WHERE id = ?')
        .bind(title, now, id)
        .run();
      return authReply({ ok: true });
    }

    if (mod === 'prices') {
      await db
        .prepare(
          `UPDATE price_items
           SET group_type = ?, category = ?, name = ?, mode = ?, amount = ?, quantity = ?, capacity = ?, project_name = ?, note = ?
           WHERE id = ?`
        )
        .bind(
          String(body.group_type || 'student').trim(),
          String(body.category || '其他').trim(),
          String(body.name || '').trim(),
          String(body.mode || 'per_person').trim(),
          Number(body.amount) || 0,
          Number(body.quantity) || 1,
          Math.max(1, Number(body.capacity) || 1),
          String(body.project_name || '').trim(),
          String(body.note || '').trim(),
          id
        )
        .run();
      return authReply({ ok: true });
    }

    if (mod === 'reviews') {
      await db
        .prepare(
          `UPDATE learning_calendar_reviews
           SET overall_rating = ?, action_status = ?, highlights = ?, issues = ?, optimizations = ?, updated_by_email = ?, updated_by_name = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          Math.min(5, Math.max(1, Number(body.overall_rating) || 5)),
          String(body.action_status || 'open').trim(),
          String(body.highlights || '').trim(),
          String(body.issues || '').trim(),
          String(body.optimizations || '').trim(),
          user.email,
          user.displayName || '管理员',
          now,
          id
        )
        .run();
      return authReply({ ok: true });
    }

    if (mod === 'estimates') {
      const title = String(body.title || '').trim();
      if (!title) return authReply({ error: '测算主题不能为空' }, 400);
      await db.prepare('UPDATE estimates SET title = ? WHERE id = ?').bind(title, id).run();
      return authReply({ ok: true });
    }

    return authReply({ error: '不支持修改该模块' }, 400);
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '更新记录失败' },
      500
    );
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可执行删除' }, 403);

    const url = new URL(request.url);
    const mod = parseModule(url.searchParams.get('module'));
    const id = (url.searchParams.get('id') || '').trim();
    if (!mod || !id) return authReply({ error: '缺少必要参数' }, 400);

    const { db } = auth;
    const tableMap: Record<AdminModule, string> = {
      events: 'learning_calendar_events',
      materials: 'learning_warehouse_materials',
      schemes: 'scheme_documents',
      prices: 'price_items',
      reviews: 'learning_calendar_reviews',
      estimates: 'estimates',
    };

    await db.prepare(`DELETE FROM ${tableMap[mod]} WHERE id = ?`).bind(id).run();
    return authReply({ ok: true });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '删除记录失败' },
      500
    );
  }
}
