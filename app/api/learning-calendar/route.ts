import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';

export const dynamic = 'force-dynamic';

type EventRow = {
  id: string;
  event_date: string;
  start_time?: string;
  duration?: string;
  name: string;
  audience: string;
  people: number;
  place: string;
  status: string;
  flow: string;
  materials_json: string;
  note: string;
  precautions?: string;
  created_at: string;
  updated_at: string;
};

let schemaReady: Promise<void> | undefined;

async function ensureCalendarSchema(db: ReturnType<typeof getDb>) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS learning_calendar_events (
        id TEXT PRIMARY KEY NOT NULL,
        event_date TEXT NOT NULL,
        start_time TEXT NOT NULL DEFAULT '09:00',
        duration TEXT NOT NULL DEFAULT '2小时',
        name TEXT NOT NULL,
        audience TEXT NOT NULL DEFAULT '',
        people INTEGER NOT NULL DEFAULT 0,
        place TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        flow TEXT NOT NULL DEFAULT '',
        materials_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        precautions TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
        )
        .run();
      try {
        await db.prepare("ALTER TABLE learning_calendar_events ADD COLUMN precautions TEXT NOT NULL DEFAULT ''").run();
      } catch {}
      try {
        await db.prepare("ALTER TABLE learning_calendar_events ADD COLUMN start_time TEXT NOT NULL DEFAULT '09:00'").run();
      } catch {}
      try {
        await db.prepare("ALTER TABLE learning_calendar_events ADD COLUMN duration TEXT NOT NULL DEFAULT '2小时'").run();
      } catch {}
      await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_learning_calendar_events_date ON learning_calendar_events(event_date)')
        .run();
      await db
        .prepare(
          'CREATE INDEX IF NOT EXISTS idx_learning_calendar_events_status_date ON learning_calendar_events(status,event_date)'
        )
        .run();
    })();
  }
  try {
    await schemaReady;
  } catch (error) {
    schemaReady = undefined;
    throw error;
  }
}

/**
 * 从活动流程文本中智能推断开始时间与持续时长（兼容历史未填时间的数据）
 */
function inferTimeFromFlow(flow: string): { startTime: string; duration: string } {
  if (!flow) return { startTime: '09:00', duration: '2小时' };
  const matches = [...flow.matchAll(/\b(\d{1,2}):(\d{2})\b/g)];
  if (matches.length === 0) return { startTime: '09:00', duration: '2小时' };

  const firstH = String(matches[0][1]).padStart(2, '0');
  const firstM = matches[0][2];
  const startTime = `${firstH}:${firstM}`;

  if (matches.length >= 2) {
    const last = matches[matches.length - 1];
    const startMins = Number(firstH) * 60 + Number(firstM);
    const endMins = Number(last[1]) * 60 + Number(last[2]);
    const diff = endMins - startMins;
    if (diff > 0 && diff <= 720) {
      const hours = Math.round((diff / 60) * 2) / 2;
      if (hours >= 5) return { startTime, duration: `全天 (${hours}小时)` };
      if (hours >= 2.5 && hours <= 3.5) return { startTime, duration: `半天 (${hours}小时)` };
      return { startTime, duration: `${hours}小时` };
    }
  }
  return { startTime, duration: '2小时' };
}

function map(row: EventRow) {
  let materials: unknown[] = [];
  try {
    materials = JSON.parse(row.materials_json || '[]');
  } catch {}
  const inferred = inferTimeFromFlow(row.flow || '');
  const startTime = row.start_time && row.start_time.trim() ? row.start_time.trim() : inferred.startTime;
  const duration = row.duration && row.duration.trim() ? row.duration.trim() : inferred.duration;
  return {
    ...row,
    date: row.event_date,
    startTime,
    duration,
    materials,
    precautions: row.precautions || '',
  };
}

async function handle(request: Request) {
  try {
    const db = getDb();
    await ensureCalendarSchema(db);
    const method = request.method.toUpperCase();
    if (method === 'GET') {
      const rows = await db
        .prepare('SELECT * FROM learning_calendar_events ORDER BY event_date ASC, start_time ASC, id ASC')
        .all<EventRow>();
      const user = await getGoogleUser(request, getDb);
      const roleInfo = await checkCalendarUserRole(db, user?.email);
      return authReply({
        events: (rows.results ?? []).map(map),
        canEdit: roleInfo.canEdit,
        isAdmin: roleInfo.isAdmin,
        userRole: roleInfo.role,
        user: user ? { displayName: user.displayName, email: user.email } : null,
      });
    }
    if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
    const user = await getGoogleUser(request, getDb);
    const roleInfo = await checkCalendarUserRole(db, user?.email);
    if (!user || !roleInfo.canEdit)
      return authReply(
        { error: '当前账号没有排期日历编辑权限。请联系管理员分配权限，或切换至管理员邮箱登录。' },
        403
      );
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return authReply({ error: '请求格式无效' }, 415);
    const body = (await request.json()) as Record<string, unknown>;
    const now = new Date().toISOString();
    if (method === 'POST') {
      const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
      const date = String(body.date ?? '').slice(0, 10);
      const name = String(body.name ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name)
        return authReply({ error: '日期和活动名称不能为空' }, 400);
      const startTime = String(body.startTime ?? body.start_time ?? '09:00').trim() || '09:00';
      const duration = String(body.duration ?? '2小时').trim() || '2小时';
      const materials = Array.isArray(body.materials) ? body.materials : [];
      await db
        .prepare(
          'INSERT INTO learning_calendar_events (id,event_date,start_time,duration,name,audience,people,place,status,flow,materials_json,note,precautions,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
        )
        .bind(
          id,
          date,
          startTime,
          duration,
          name,
          String(body.audience ?? ''),
          Number(body.people ?? 0) || 0,
          String(body.place ?? ''),
          String(body.status ?? 'pending'),
          String(body.flow ?? ''),
          JSON.stringify(materials),
          String(body.note ?? ''),
          String(body.precautions ?? ''),
          now,
          now
        )
        .run();
      return authReply({ ok: true, id });
    }
    if (method === 'PUT') {
      const id = String(body.id ?? '');
      if (!id) return authReply({ error: '缺少活动ID' }, 400);
      const existing = await db
        .prepare('SELECT * FROM learning_calendar_events WHERE id=?')
        .bind(id)
        .first<EventRow>();
      if (!existing) return authReply({ error: '未找到该活动记录' }, 404);

      const date = body.date !== undefined ? String(body.date).slice(0, 10) : existing.event_date;
      const startTime =
        body.startTime !== undefined
          ? String(body.startTime).trim() || '09:00'
          : body.start_time !== undefined
          ? String(body.start_time).trim() || '09:00'
          : existing.start_time || '09:00';
      const duration =
        body.duration !== undefined
          ? String(body.duration).trim() || '2小时'
          : existing.duration || '2小时';
      const name = body.name !== undefined ? String(body.name).trim() : existing.name;
      const audience = body.audience !== undefined ? String(body.audience) : existing.audience;
      const people = body.people !== undefined ? Number(body.people) || 0 : existing.people;
      const place = body.place !== undefined ? String(body.place) : existing.place;
      const status = body.status !== undefined ? String(body.status) : existing.status;
      const flow = body.flow !== undefined ? String(body.flow) : existing.flow;
      const materialsJson =
        body.materials !== undefined ? JSON.stringify(Array.isArray(body.materials) ? body.materials : []) : existing.materials_json;
      const note = body.note !== undefined ? String(body.note) : existing.note;
      const precautions =
        body.precautions !== undefined ? String(body.precautions) : existing.precautions || '';

      await db
        .prepare(
          'UPDATE learning_calendar_events SET event_date=?,start_time=?,duration=?,name=?,audience=?,people=?,place=?,status=?,flow=?,materials_json=?,note=?,precautions=?,updated_at=? WHERE id=?'
        )
        .bind(
          date,
          startTime,
          duration,
          name,
          audience,
          people,
          place,
          status,
          flow,
          materialsJson,
          note,
          precautions,
          now,
          id
        )
        .run();
      return authReply({ ok: true });
    }
    if (method === 'DELETE') {
      const id = String(body.id ?? '');
      if (!id) return authReply({ error: '缺少活动ID' }, 400);
      await db.prepare('DELETE FROM learning_calendar_events WHERE id=?').bind(id).run();
      return authReply({ ok: true });
    }
    return authReply({ error: '不支持的请求' }, 405);
  } catch (error) {
    return authReply(
      { error: error instanceof Error ? error.message : '研学日历服务暂不可用' },
      503
    );
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
