import { authReply } from '@/lib/google-auth';
import { readSiteConfig, requireAdminUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

async function safeAll(db: D1Database, sql: string) {
  try {
    const res = await db.prepare(sql).all();
    return res.results || [];
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可导出全站数据备份' }, 403);

    const { db } = auth;
    const [
      siteConfig,
      events,
      materials,
      reviews,
      reviewComments,
      schemes,
      priceCatalogs,
      priceItems,
      estimates,
      authorizedUsers,
    ] = await Promise.all([
      readSiteConfig(db),
      safeAll(db, 'SELECT * FROM learning_calendar_events ORDER BY event_date DESC'),
      safeAll(db, 'SELECT * FROM learning_warehouse_materials ORDER BY updated_at DESC'),
      safeAll(db, 'SELECT * FROM learning_calendar_reviews ORDER BY event_date DESC'),
      safeAll(db, 'SELECT * FROM learning_calendar_review_comments ORDER BY created_at DESC'),
      safeAll(db, 'SELECT * FROM scheme_documents ORDER BY updated_at DESC'),
      safeAll(db, 'SELECT * FROM price_catalogs ORDER BY updated_at DESC'),
      safeAll(db, 'SELECT * FROM price_items ORDER BY sort_order ASC'),
      safeAll(db, 'SELECT * FROM estimates ORDER BY created_at DESC'),
      safeAll(db, 'SELECT * FROM calendar_authorized_users ORDER BY created_at DESC'),
    ]);

    const exportedAt = new Date().toISOString();
    const dateStamp = exportedAt.slice(0, 10);
    const payload = {
      schemaVersion: 1,
      exportedAt,
      exportedBy: auth.user.email,
      siteConfig,
      data: {
        events,
        materials,
        reviews,
        reviewComments,
        schemes,
        priceCatalogs,
        priceItems,
        estimates,
        authorizedUsers,
      },
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="yanxue-backup-${dateStamp}.json"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch {
    return authReply({ error: '导出全站备份失败' }, 500);
  }
}
