import { authReply } from '@/lib/google-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  return authReply({ error: 'QQ 登录功能已停用，请使用 Google 账号登录' }, 403);
}

export async function POST() {
  return authReply({ error: 'QQ 登录功能已停用，请使用 Google 账号登录' }, 403);
}
