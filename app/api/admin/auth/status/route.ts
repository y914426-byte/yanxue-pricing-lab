import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { ADMIN_LOCAL_EMAIL, hasAdminCredentials } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const db = getDb();
    const [user, credInfo] = await Promise.all([
      getGoogleUser(request, () => db),
      hasAdminCredentials(db),
    ]);

    const envObj = env as unknown as Record<string, unknown>;
    const hasEnvPassword =
      typeof envObj.ADMIN_PASSWORD === 'string' && envObj.ADMIN_PASSWORD.trim().length > 0;

    if (!user) {
      return authReply({
        authenticated: false,
        isAdmin: false,
        user: null,
        passwordInitialized: credInfo.initialized || hasEnvPassword,
        hasDbCredentials: credInfo.initialized,
        adminUsername: credInfo.username || null,
      });
    }

    const isLocalAdmin =
      user.userId.startsWith('admin:') || user.email.toLowerCase() === ADMIN_LOCAL_EMAIL;
    const roleInfo = isLocalAdmin
      ? { isAdmin: true, canEdit: true, role: 'admin', department: '系统总控', displayName: user.displayName }
      : await checkCalendarUserRole(db, user.email);

    return authReply({
      authenticated: true,
      isAdmin: roleInfo.isAdmin,
      user: {
        userId: user.userId,
        displayName: user.displayName,
        email: user.email,
        role: roleInfo.role,
        department: roleInfo.department,
        isLocalAdmin,
      },
      passwordInitialized: credInfo.initialized || hasEnvPassword,
      hasDbCredentials: credInfo.initialized,
      adminUsername: credInfo.username || null,
      passwordUpdatedAt: credInfo.updatedAt || null,
    });
  } catch {
    return authReply({ error: '无法获取后台登录状态' }, 503);
  }
}
