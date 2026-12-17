import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { ensureAdminSchema, isAdminGoogleUser } from '@/lib/admin-auth';
import {
  sanitizeRouteMarkers,
  type ParkRouteTemplate,
} from '@/lib/park-map-route';

export const dynamic = 'force-dynamic';

export const PARK_ROUTE_TEMPLATES_KEY = 'park_route_templates';

async function getUserEditPermission(db: D1Database, request: Request) {
  const user = await getGoogleUser(request, () => db);
  if (!user) return { user: null, canEdit: false };
  if (isAdminGoogleUser(user)) return { user, canEdit: true };
  const role = await checkCalendarUserRole(db, user.email);
  return { user, canEdit: role.canEdit || role.isAdmin };
}

function sanitizeTemplates(raw: unknown): ParkRouteTemplate[] {
  if (!Array.isArray(raw)) return [];
  const list: ParkRouteTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : '';
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    const markers = sanitizeRouteMarkers(r.markers);
    if (!id || !name || markers.length === 0) continue;
    list.push({
      id,
      name,
      description:
        typeof r.description === 'string' ? r.description.trim().slice(0, 160) : '',
      routeStyle: r.routeStyle === 'smooth' ? 'smooth' : 'polyline',
      markers,
      updatedAt:
        typeof r.updatedAt === 'string' && r.updatedAt.trim()
          ? r.updatedAt
          : new Date().toISOString(),
      updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : undefined,
    });
  }
  return list.slice(0, 30);
}

async function readTemplates(db: D1Database): Promise<ParkRouteTemplate[]> {
  try {
    await ensureAdminSchema(db);
    const row = await db
      .prepare('SELECT value FROM site_settings WHERE key = ? LIMIT 1')
      .bind(PARK_ROUTE_TEMPLATES_KEY)
      .first<{ value: string }>();
    if (!row?.value) return [];
    return sanitizeTemplates(JSON.parse(row.value));
  } catch {
    return [];
  }
}

async function writeTemplates(
  db: D1Database,
  templates: ParkRouteTemplate[],
  userEmail: string,
  now: string
) {
  await ensureAdminSchema(db);
  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .bind(PARK_ROUTE_TEMPLATES_KEY, JSON.stringify(templates.slice(0, 30)), userEmail, now)
    .run();
}

export async function GET(request: Request) {
  try {
    const db = getDb();
    const { canEdit } = await getUserEditPermission(db, request);
    const templates = await readTemplates(db);
    return authReply({ ok: true, templates, canEdit });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '读取路线模板失败' },
      500
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const db = getDb();
    const { user, canEdit } = await getUserEditPermission(db, request);
    if (!user || !canEdit) {
      return authReply({ error: '请先使用管理员或授权编辑者账号登录后再保存路线模板' }, 403);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求格式无效' }, 400);

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
    if (!name) {
      return authReply({ error: '请填写路线模板名称（例如：亲子半日绕湖线）' }, 400);
    }

    const markers = sanitizeRouteMarkers(body.markers);
    if (markers.length === 0) {
      return authReply({ error: '当前路线至少需要包含 1 个点位才能存为模板' }, 400);
    }

    const now = new Date().toISOString();
    const rawId = typeof body.id === 'string' ? body.id.trim().slice(0, 80) : '';
    const template: ParkRouteTemplate = {
      id: rawId || `tpl-${crypto.randomUUID()}`,
      name,
      description:
        typeof body.description === 'string' ? body.description.trim().slice(0, 160) : '',
      routeStyle: body.routeStyle === 'smooth' ? 'smooth' : 'polyline',
      markers,
      updatedAt: now,
      updatedBy: user.email,
    };

    const existing = await readTemplates(db);
    const nextTemplates = [
      template,
      ...existing.filter((t) => t.id !== template.id),
    ].slice(0, 30);

    await writeTemplates(db, nextTemplates, user.email, now);

    return authReply({ ok: true, template, templates: nextTemplates });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '保存路线模板失败' },
      500
    );
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const db = getDb();
    const { user, canEdit } = await getUserEditPermission(db, request);
    if (!user || !canEdit) {
      return authReply({ error: '仅管理员或授权编辑者可删除路线模板' }, 403);
    }

    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) return authReply({ error: '缺少模板 ID' }, 400);

    const existing = await readTemplates(db);
    const nextTemplates = existing.filter((t) => t.id !== id);
    const now = new Date().toISOString();
    await writeTemplates(db, nextTemplates, user.email, now);

    return authReply({ ok: true, templates: nextTemplates });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '删除路线模板失败' },
      500
    );
  }
}
