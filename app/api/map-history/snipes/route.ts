import { getPool } from '@/lib/db';
import { getGuildPrefixes } from '@/lib/exchange-data';
import type { RecentSnipe } from '@/lib/recent-snipes';

export const dynamic = 'force-dynamic';

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET() {
  try {
    const pool = getPool();
    const { rows } = await pool.query<{ data: RecentSnipe[] }>(
      'SELECT data FROM cache_entries WHERE cache_key = $1 AND expires_at > now()',
      ['map-recent-snipes-v1'],
    );
    const cutoff = Date.now() - RECENT_WINDOW_MS;
    const snipes = (rows[0]?.data ?? [])
      .filter(snipe => Date.parse(snipe.capturedAt) >= cutoff)
      .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
    const prefixes = snipes.length ? await getGuildPrefixes(pool) : new Map<string, string>();

    return Response.json({ snipes: snipes.map(snipe => ({
      ...snipe,
      attackerPrefix: prefixes.get(snipe.attacker),
      defenderPrefix: prefixes.get(snipe.defender),
    })) }, {
      headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=30' },
    });
  } catch (error) {
    console.error('Failed to load recent snipes:', error);
    return Response.json({ error: 'Could not load recent snipes' }, { status: 503 });
  }
}
