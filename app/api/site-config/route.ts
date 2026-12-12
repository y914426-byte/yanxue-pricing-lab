import { getDb } from '@/db';
import { readSiteConfig } from '@/lib/admin-auth';
import { DEFAULT_SITE_CONFIG } from '@/lib/site-config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const config = await readSiteConfig(db);
    return Response.json(
      { config },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch {
    return Response.json(
      { config: DEFAULT_SITE_CONFIG },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
