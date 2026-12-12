import { authReply } from '@/lib/google-auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  return authReply({ error: '独立密码登录已停用，后台仅支持管理员 Google 账号登录' }, 403);
}
