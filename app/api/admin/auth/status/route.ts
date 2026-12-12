import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { isAdminGoogleUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const db = getDb();
    const user = await getGoogleUser(request, () => db);
    const envObj = env as unknown as Record<string, unknown>;
    const clientId =
      typeof envObj.GOOGLE_CLIENT_ID === 'string' && envObj.GOOGLE_CLIENT_ID.trim()
        ? envObj.GOOGLE_CLIENT_ID.trim()
        : null;

    if (!user) {
      return authReply({
        authenticated: false,
        isAdmin: false,
        user: null,
        clientId,
      });
    }

    const isAdmin = isAdminGoogleUser(user);
    const roleInfo = await checkCalendarUserRole(db, user.email);

    return authReply({
      authenticated: true,
      isAdmin,
      user: {
        userId: user.userId,
        displayName: user.displayName,
        email: user.email,
        role: isAdmin ? 'admin' : roleInfo.role,
        department: isAdmin ? '系统总控' : roleInfo.department,
      },
      clientId,
    });
  } catch {
    return authReply({ error: '无法获取后台登录状态' }, 503);
  }
}
