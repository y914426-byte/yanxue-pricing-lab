import { authReply } from '@/lib/google-auth';
import { readSiteConfig, requireAdminUser } from '@/lib/admin-auth';
import { getBeijingMonth } from '@/lib/beijing-time';

export const dynamic = 'force-dynamic';

async function safeCount(db: D1Database, sql: string, binds: unknown[] = []): Promise<number> {
  try {
    const stmt = binds.length > 0 ? db.prepare(sql).bind(...binds) : db.prepare(sql);
    const row = await stmt.first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

async function safeList<T>(db: D1Database, sql: string, binds: unknown[] = []): Promise<T[]> {
  try {
    const stmt = binds.length > 0 ? db.prepare(sql).bind(...binds) : db.prepare(sql);
    const res = await stmt.all<T>();
    return res.results || [];
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdminUser(request);
    if (!auth) return authReply({ error: '仅管理员可访问总览数据' }, 403);

    const { db } = auth;
    const currentMonth = getBeijingMonth();

    const [
      totalEvents,
      monthEvents,
      pendingEvents,
      totalMaterials,
      lowStockMaterials,
      totalSchemes,
      totalPriceCatalogs,
      totalPriceItems,
      totalReviews,
      totalEstimates,
      totalAuthorizedUsers,
      recentEvents,
      recentSchemes,
      siteConfig,
    ] = await Promise.all([
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM learning_calendar_events'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM learning_calendar_events WHERE event_date LIKE ?', [
        `${currentMonth}%`,
      ]),
      safeCount(db, "SELECT COUNT(*) AS cnt FROM learning_calendar_events WHERE status IN ('pending', 'booking')"),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM learning_warehouse_materials'),
      safeCount(
        db,
        'SELECT COUNT(*) AS cnt FROM learning_warehouse_materials WHERE safe_quantity > 0 AND quantity < safe_quantity'
      ),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM scheme_documents'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM price_catalogs'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM price_items'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM learning_calendar_reviews'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM estimates'),
      safeCount(db, 'SELECT COUNT(*) AS cnt FROM calendar_authorized_users'),
      safeList<{
        id: string;
        event_date: string;
        name: string;
        people: number;
        place: string;
        status: string;
        updated_at: string;
      }>(
        db,
        'SELECT id, event_date, name, people, place, status, updated_at FROM learning_calendar_events ORDER BY updated_at DESC LIMIT 6'
      ),
      safeList<{
        id: string;
        title: string;
        file_name: string;
        file_type: string;
        updated_at: string;
      }>(
        db,
        'SELECT id, title, file_name, file_type, updated_at FROM scheme_documents ORDER BY updated_at DESC LIMIT 6'
      ),
      readSiteConfig(db),
    ]);

    return authReply({
      currentMonth,
      counts: {
        totalEvents,
        monthEvents,
        pendingEvents,
        totalMaterials,
        lowStockMaterials,
        totalSchemes,
        totalPriceCatalogs,
        totalPriceItems,
        totalReviews,
        totalEstimates,
        totalAuthorizedUsers,
      },
      recentEvents,
      recentSchemes,
      siteConfig,
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '加载后台总览失败' },
      500
    );
  }
}
