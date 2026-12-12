import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, sameOrigin } from '@/lib/google-auth';
import {
  ADMIN_LOCAL_EMAIL,
  createAdminSession,
  ensureAdminSchema,
  verifyAdminPassword,
} from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      return authReply({ error: '请输入管理员账号和密码' }, 400);
    }

    const db = getDb();
    await ensureAdminSchema(db);

    const row = await db
      .prepare(
        'SELECT username, password_hash, display_name, email FROM admin_credentials WHERE LOWER(username) = ?'
      )
      .bind(username)
      .first<{
        username: string;
        password_hash: string;
        display_name: string;
        email: string;
      }>();

    if (row) {
      const ok = await verifyAdminPassword(password, row.password_hash);
      if (!ok) {
        return authReply({ error: '账号或密码不正确' }, 401);
      }

      const cookie = await createAdminSession(request, db, {
        username: row.username,
        displayName: row.display_name || '后台管理员',
        email: row.email || ADMIN_LOCAL_EMAIL,
      });

      const response = authReply({
        ok: true,
        user: {
          displayName: row.display_name || '后台管理员',
          email: row.email || ADMIN_LOCAL_EMAIL,
          isAdmin: true,
        },
      });
      response.headers.append('Set-Cookie', cookie);
      return response;
    }

    // 环境变量兜底登录
    const envObj = env as unknown as Record<string, unknown>;
    const envUser =
      typeof envObj.ADMIN_USERNAME === 'string' && envObj.ADMIN_USERNAME.trim()
        ? envObj.ADMIN_USERNAME.trim().toLowerCase()
        : 'admin';
    const envPass = typeof envObj.ADMIN_PASSWORD === 'string' ? envObj.ADMIN_PASSWORD : '';

    if (envPass && username === envUser && password === envPass) {
      const cookie = await createAdminSession(request, db, {
        username: envUser,
        displayName: '系统主管理员',
        email: ADMIN_LOCAL_EMAIL,
      });
      const response = authReply({
        ok: true,
        user: {
          displayName: '系统主管理员',
          email: ADMIN_LOCAL_EMAIL,
          isAdmin: true,
        },
      });
      response.headers.append('Set-Cookie', cookie);
      return response;
    }

    return authReply({ error: '账号或密码不正确' }, 401);
  } catch {
    return authReply({ error: '后台登录服务暂不可用，请稍后重试' }, 503);
  }
}
