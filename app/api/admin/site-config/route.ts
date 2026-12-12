import { authReply, sameOrigin } from '@/lib/google-auth';
import { readSiteConfig, requireAdminUser, saveSiteConfig } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可访问站点配置' }, 403);
    const config = await readSiteConfig(auth.db);
    return authReply({ config });
  } catch {
    return authReply({ error: '读取站点配置失败' }, 500);
  }
}

export async function PUT(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可修改站点配置' }, 403);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return authReply({ error: '配置数据格式无效' }, 400);
    }

    const updatedBy = auth.user.displayName || auth.user.email || '管理员';
    const config = await saveSiteConfig(auth.db, body, updatedBy);
    return authReply({ ok: true, config });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '保存站点配置失败' },
      500
    );
  }
}
