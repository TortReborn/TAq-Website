import { getPool } from '@/lib/db';
import type { RecentSnipe } from '@/lib/recent-snipes';

export const dynamic = 'force-dynamic';

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET() {
  try {
    const { rows } = await getPool().query<{ data: RecentSnipe[] }>(
      'SELECT data FROM cache_entries WHERE cache_key = $1 AND expires_at > now()',
      ['map-recent-snipes-v1'],
    );
    const cutoff = Date.now() - RECENT_WINDOW_MS;
    const snipes = (rows[0]?.data ?? [])
      .filter(snipe => Date.parse(snipe.capturedAt) >= cutoff)
      .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));

    return Response.json({ snipes }, {
      headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=30' },
    });
  } catch (error) {
    console.error('Failed to load recent snipes:', error);
    return Response.json({ error: 'Could not load recent snipes' }, { status: 503 });
  }
}
