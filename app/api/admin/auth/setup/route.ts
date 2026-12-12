import { getDb } from '@/db';
import { authReply, sameOrigin } from '@/lib/google-auth';
import {
  ADMIN_LOCAL_EMAIL,
  createAdminSession,
  ensureAdminSchema,
  hasAdminCredentials,
  hashAdminPassword,
  requireAdminUser,
} from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 40)
        : '后台管理员';

    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      return authReply({ error: '管理员账号需为 3~32 位字母、数字或下划线' }, 400);
    }
    if (password.length < 6 || password.length > 64) {
      return authReply({ error: '管理员密码长度需在 6~64 位之间' }, 400);
    }

    const db = getDb();
    await ensureAdminSchema(db);
    const existing = await hasAdminCredentials(db);

    // 如果已初始化独立密码，则必须先是已登录的管理员才能修改/重置
    if (existing.initialized) {
      const auth = await requireAdminUser(request);
      if (!auth) {
        return authReply({ error: '后台密码已初始化，请先使用管理员账号登录后再修改' }, 403);
      }
    }

    const passwordHash = await hashAdminPassword(password);
    const now = new Date().toISOString();

    await db.batch([
      db.prepare('DELETE FROM admin_credentials'),
      db
        .prepare(
          `INSERT INTO admin_credentials (username, password_hash, display_name, email, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(username, passwordHash, displayName, ADMIN_LOCAL_EMAIL, now),
    ]);

    const cookie = await createAdminSession(request, db, {
      username,
      displayName,
      email: ADMIN_LOCAL_EMAIL,
    });

    const response = authReply({
      ok: true,
      username,
      displayName,
      updatedAt: now,
    });
    response.headers.append('Set-Cookie', cookie);
    return response;
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '设置管理员密码失败' },
      500
    );
  }
}
