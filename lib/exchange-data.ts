/**
 * Reconstruct territory snapshots from the territory_exchanges table.
 *
 * The exchanges table stores individual ownership-change events:
 *   (exchange_time, territory, attacker_name, defender_name)
 *
 * To produce the same HistorySnapshot format the frontend expects, we:
 *   1. Compute the full territory state at a given point in time
 *   2. Walk forward through exchanges, emitting a snapshot per change-event
 *
 * Guild prefixes come from the guild_prefixes lookup table (populated by the
 * import script). Results are cached in-module to avoid repeated DB reads.
 */

import { Pool } from "pg";
import {
  canonicalTerrName,
  toAbbrev,
  OLD_TERRITORY_NAMES,
  REKINDLED_WORLD_CUTOFF_MS,
  ROL_UPDATE_CUTOFF_MS,
  OLD_ROL_TERRITORY_NAMES,
} from "./territory-abbreviations";
import type { HistorySnapshot, SnapshotTerritory } from "./history-data";
import { isKnownWarOutage } from "./war-outages";

// ---------------------------------------------------------------------------
// Guild prefix cache  (small table – load once, refresh hourly)
// ---------------------------------------------------------------------------
let prefixCache: Map<string, string> | null = null;
let prefixCacheTime = 0;
const PREFIX_CACHE_TTL = 60 * 60 * 1000; // 1 hour

// ---------------------------------------------------------------------------
// (Removed) Full-coverage time cache — previously used to delay the timeline
// start until every territory had been exchanged at least once.  This hid
// sparse early data (2018-2020).  Now we use the raw MIN(exchange_time).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Gap cache — periods longer than 1 week with no exchange data.
// ---------------------------------------------------------------------------
let gapCache: Array<{ start: Date; end: Date }> | null = null;
let gapCacheTime = 0;

/** Reset caches (used by tests). */
export function _resetPrefixCache() {
  prefixCache = null;
  prefixCacheTime = 0;
  gapCache = null;
  gapCacheTime = 0;
}

export async function getGuildPrefixes(pool: Pool): Promise<Map<string, string>> {
  if (prefixCache && Date.now() - prefixCacheTime < PREFIX_CACHE_TTL) {
    return prefixCache;
  }

  try {
    const result = await pool.query("SELECT guild_name, guild_prefix FROM guild_prefixes");
    const map = new Map<string, string>();
    for (const row of result.rows) {
      map.set(row.guild_name, row.guild_prefix);
    }
    prefixCache = map;
    prefixCacheTime = Date.now();
    return map;
  } catch {
    // Table might not exist yet — return empty map
    return prefixCache ?? new Map();
  }
}

/** Sanitize a guild prefix: must be 3+ alphabetic characters. */
function sanitizePrefix(prefix: string, guildName: string): string {
  // Already valid: 3+ alpha-only characters
  if (prefix.length >= 3 && /^[A-Za-z]+$/.test(prefix)) return prefix;
  // Strip non-alpha, pad if needed, take first 3
  const alpha = guildName.replace(/[^A-Za-z]/g, '');
  return (alpha.length >= 3 ? alpha.substring(0, 3) : (alpha + 'XXX').substring(0, 3)).toUpperCase();
}

function guildPrefix(prefixes: Map<string, string>, guildName: string): string {
  const stored = prefixes.get(guildName);
  if (stored) return sanitizePrefix(stored, guildName);
  return sanitizePrefix('', guildName);
}

// ---------------------------------------------------------------------------
// (Removed) getFullCoverageTime — previously delayed the timeline start until
// every territory had at least one exchange.  This pushed the start to April
// 2021 when 2018-2020 data existed in the DB.  Now getExchangeBounds() uses
// the raw MIN(exchange_time) directly.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Gap detection — find periods > 7 days with no exchange data.
// ---------------------------------------------------------------------------

const GAP_THRESHOLD_DAYS = 1;

export async function getExchangeGaps(
  pool: Pool,
): Promise<Array<{ start: Date; end: Date }>> {
  if (gapCache && Date.now() - gapCacheTime < PREFIX_CACHE_TTL) {
    return gapCache;
  }

  try {
    // Walks the exchange_time index one day at a time: each step jumps to the
    // first exchange after the current day, so finding the ~3k logged days
    // costs ~3k index probes instead of a scan and sort of every exchange.
    // A gap's end is the first exchange after it, which the walk already
    // has; its start is the last exchange of the day before. Precise
    // ends matter: the UI's "jump to next data" lands on gap_end, which
    // must be the actual moment logging resumed, not midnight of that day
    // (e.g. the 2021-05-11 resumption was at 20:01 UTC — a day-granular
    // end left ~20 hours of unexplained frozen map after the jump).
    const result = await pool.query(`
      WITH RECURSIVE days AS (
        SELECT (SELECT MIN(exchange_time) FROM territory_exchanges) AS t
        UNION ALL
        SELECT (SELECT MIN(te.exchange_time) FROM territory_exchanges te
                 WHERE te.exchange_time >= DATE_TRUNC('day', d.t) + interval '1 day')
        FROM days d
        WHERE d.t IS NOT NULL
      ), daily AS (
        SELECT DATE_TRUNC('day', t)::date AS d, t AS first_t
        FROM days
        WHERE t IS NOT NULL
      ), with_next AS (
        SELECT d,
               LEAD(d) OVER (ORDER BY d) AS next_d,
               LEAD(first_t) OVER (ORDER BY d) AS next_first
        FROM daily
      )
      SELECT
        (SELECT MAX(te.exchange_time) FROM territory_exchanges te
          WHERE te.exchange_time < (g.d + interval '1 day')) AS gap_start,
        g.next_first AS gap_end
      FROM with_next g
      WHERE g.next_d - g.d > $1
    `, [GAP_THRESHOLD_DAYS]);

    gapCache = result.rows
      .map((row: { gap_start: Date; gap_end: Date }) => ({
        start: new Date(row.gap_start),
        end: new Date(row.gap_end),
      }))
      // Windows where wars were genuinely disabled server-side are not
      // missing data — territory state did not change — so don't surface
      // them as gaps (see lib/war-outages.ts for the evidence).
      .filter(gap => !isKnownWarOutage(gap.start, gap.end));
    gapCacheTime = Date.now();
    return gapCache;
  } catch {
    return gapCache ?? [];
  }
}

// ---------------------------------------------------------------------------
// Loose index scan helpers.  DISTINCT ON over the whole multi-million-row
// table forces a full scan (and, with a CASE tiebreaker in ORDER BY, an
// external disk sort).  Instead: enumerate the ~750 distinct territories via
// a recursive CTE (each step is one index hop on the (territory, ...) index),
// then probe each territory's slice with an index lookup.
// ---------------------------------------------------------------------------
const DISTINCT_TERRITORIES_CTE = `RECURSIVE terrs AS (
    (SELECT territory FROM territory_exchanges ORDER BY territory LIMIT 1)
    UNION ALL
    SELECT (
      SELECT te.territory FROM territory_exchanges te
      WHERE te.territory > t.territory
      ORDER BY te.territory LIMIT 1
    )
    FROM terrs t
    WHERE t.territory IS NOT NULL
  )`;

/**
 * Latest owner per territory at or before `timestamp`.  Equivalent to
 * `SELECT DISTINCT ON (territory) ... WHERE exchange_time <= $1
 *  ORDER BY territory, exchange_time DESC, CASE attacker='None'...` —
 * per territory: the row at the max exchange_time <= timestamp, preferring
 * non-'None' among same-timestamp rows — but via O(territories) index
 * probes instead of a full-table scan + sort.
 */
export async function queryLatestOwnersAsOf(
  pool: Pool,
  timestamp: Date,
): Promise<Array<{ territory: string; attacker_name: string; exchange_time: Date }>> {
  const result = await pool.query(
    `WITH ${DISTINCT_TERRITORIES_CTE}
     SELECT t.territory, l.attacker_name, l.exchange_time
     FROM terrs t
     CROSS JOIN LATERAL (
       SELECT te.attacker_name, te.exchange_time
       FROM territory_exchanges te
       WHERE te.territory = t.territory
         AND te.exchange_time = (
           SELECT max(te2.exchange_time)
           FROM territory_exchanges te2
           WHERE te2.territory = t.territory
             AND te2.exchange_time <= $1
         )
       ORDER BY CASE WHEN te.attacker_name = 'None' THEN 1 ELSE 0 END
       LIMIT 1
     ) l
     WHERE t.territory IS NOT NULL`,
    [timestamp.toISOString()]
  );
  return result.rows;
}

// ---------------------------------------------------------------------------
// Initial owners — for each territory, the guild that held it before the
// first recorded exchange.  Uses the defender of the first exchange when
// available; falls back to the attacker (first guild to take ownership)
// when the defender is 'None' (territory was unclaimed before first exchange).
// Used to backfill early timestamps where territories haven't been exchanged yet.
// ---------------------------------------------------------------------------
let initialOwnersCache: Array<{ territory: string; guild: string }> | null = null;
let initialOwnersCacheTime = 0;

export async function getInitialOwners(
  pool: Pool,
): Promise<Array<{ territory: string; guild: string }>> {
  if (initialOwnersCache && Date.now() - initialOwnersCacheTime < PREFIX_CACHE_TTL) {
    return initialOwnersCache;
  }

  try {
    // For each territory, get its first exchange.  Use the defender if they're
    // a real guild (they held the territory before data collection started).
    // If the defender is 'None', use the attacker (first guild to claim it).
    const result = await pool.query(`
      WITH ${DISTINCT_TERRITORIES_CTE}
      SELECT t.territory, l.initial_guild
      FROM terrs t
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN te.defender_name != 'None' THEN te.defender_name
          ELSE te.attacker_name
        END AS initial_guild
        FROM territory_exchanges te
        WHERE te.territory = t.territory
          AND (te.attacker_name != 'None' OR te.defender_name != 'None')
        ORDER BY te.exchange_time ASC
        LIMIT 1
      ) l
      WHERE t.territory IS NOT NULL
    `);
    initialOwnersCache = result.rows
      .filter((row: { territory: string; initial_guild: string }) => row.initial_guild !== 'None')
      .map((row: { territory: string; initial_guild: string }) => ({
        territory: row.territory,
        guild: row.initial_guild,
      }));
    initialOwnersCacheTime = Date.now();
    return initialOwnersCache;
  } catch {
    return initialOwnersCache ?? [];
  }
}

// ---------------------------------------------------------------------------
// Build a snapshot territories object from current state
// ---------------------------------------------------------------------------
function stateToTerritories(
  state: Map<string, string>,          // territory full name → guild name
  prefixes: Map<string, string>,       // guild name → prefix
  timestampMs?: number,                // filter territories by era
): Record<string, SnapshotTerritory> {
  const isPostRekindled = timestampMs !== undefined && timestampMs >= REKINDLED_WORLD_CUTOFF_MS;
  const territories: Record<string, SnapshotTerritory> = {};
  for (const [territory, guild] of state) {
    if (guild === "None") continue;    // unclaimed
    // Post-Rekindled: hide old-era territories to prevent spatial overlaps.
    // Pre-Rekindled: show ALL territories — expandSnapshot on the client will
    // naturally skip any without location data in verboseData.
    if (isPostRekindled && OLD_TERRITORY_NAMES.has(territory)) continue;
    // The original Realm of Light region was deleted in the Jan 2021 rework
    if (
      timestampMs !== undefined &&
      timestampMs >= ROL_UPDATE_CUTOFF_MS &&
      OLD_ROL_TERRITORY_NAMES.has(territory)
    ) continue;
    const abbrev = toAbbrev(territory);
    territories[abbrev] = {
      g: guildPrefix(prefixes, guild),
      n: guild,
    };
  }
  return territories;
}

// ---------------------------------------------------------------------------
// Check whether the exchanges table has data covering a timestamp
// ---------------------------------------------------------------------------
export async function exchangesHaveDataNear(
  pool: Pool,
  timestamp: Date,
  toleranceMs = 7 * 24 * 60 * 60 * 1000, // 1 week
): Promise<boolean> {
  try {
    const result = await pool.query(
      `SELECT 1 FROM territory_exchanges
       WHERE exchange_time BETWEEN $1 AND $2
       LIMIT 1`,
      [
        new Date(timestamp.getTime() - toleranceMs).toISOString(),
        new Date(timestamp.getTime() + toleranceMs).toISOString(),
      ]
    );
    return result.rows.length > 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Reconstruct a single snapshot at a specific timestamp
// ---------------------------------------------------------------------------
export async function reconstructSingleSnapshot(
  pool: Pool,
  timestamp: Date,
): Promise<HistorySnapshot | null> {
  const [prefixes, rows] = await Promise.all([
    getGuildPrefixes(pool),
    queryLatestOwnersAsOf(pool, timestamp),
  ]);

  const owners = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const name = canonicalTerrName(row.territory);
    const previous = owners.get(name);
    if (!previous || row.exchange_time > previous.exchange_time ||
        (+row.exchange_time === +previous.exchange_time && previous.attacker_name === 'None')) {
      owners.set(name, row);
    }
  }

  if (owners.size === 0) return null;
  const state = new Map(Array.from(owners, ([name, row]) => [name, row.attacker_name]));

  return {
    timestamp: timestamp.toISOString(),
    territories: stateToTerritories(state, prefixes, timestamp.getTime()),
  };
}

// ---------------------------------------------------------------------------
// Reconstruct snapshots at regular 10-minute intervals within a time range.
//
// Produces the same dense snapshot stream as the bot (one per 10 min),
// carrying forward the last known territory state and applying exchanges
// as they occur. This ensures the frontend's 30-minute gap threshold is
// always satisfied.
// ---------------------------------------------------------------------------
const SNAPSHOT_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

/** Floor a timestamp to the nearest 10-minute clock boundary */
function floorTo10Min(ms: number): number {
  return ms - (ms % SNAPSHOT_INTERVAL_MS);
}

export async function reconstructSnapshotsFromExchanges(
  pool: Pool,
  startDate: Date,
  endDate: Date,
): Promise<HistorySnapshot[]> {
  const prefixes = await getGuildPrefixes(pool);

  // 1. Start with EMPTY state — territories appear only when first exchanged
  const state = new Map<string, string>();

  // 2. Populate with latest state at startDate for territories
  //    that have exchanged at or before startDate
  //    (tiebreaker: prefer non-None when multiple exchanges share a timestamp)
  const initialRows = await queryLatestOwnersAsOf(pool, startDate);

  for (const row of initialRows) {
    state.set(row.territory, row.attacker_name);
  }

  // 3. All exchanges within the range, ordered chronologically.
  //    Sort None BEFORE non-None at the same timestamp so that
  //    state.set() overwrites None with the real guild (last write wins).
  const exchangesResult = await pool.query(
    `SELECT exchange_time, territory, attacker_name
     FROM territory_exchanges
     WHERE exchange_time > $1 AND exchange_time <= $2
     ORDER BY exchange_time ASC, territory,
              CASE WHEN attacker_name = 'None' THEN 0 ELSE 1 END`,
    [startDate.toISOString(), endDate.toISOString()]
  );

  // If no territory state at all (empty database), nothing to show
  if (state.size === 0 && exchangesResult.rows.length === 0) {
    return [];
  }

  // 4. Walk forward in 10-minute steps aligned to clock boundaries,
  //    applying exchanges as we go
  const snapshots: HistorySnapshot[] = [];
  const exchanges = exchangesResult.rows;
  let exchIdx = 0;

  const startTick = floorTo10Min(startDate.getTime());

  for (
    let t = startTick;
    t <= endDate.getTime();
    t += SNAPSHOT_INTERVAL_MS
  ) {
    // Apply every exchange that occurred up to (and including) this tick
    while (
      exchIdx < exchanges.length &&
      exchanges[exchIdx].exchange_time.getTime() <= t
    ) {
      state.set(
        exchanges[exchIdx].territory,
        exchanges[exchIdx].attacker_name,
      );
      exchIdx++;
    }

    // Only emit once we have at least some territory state
    if (state.size > 0) {
      snapshots.push({
        timestamp: new Date(t).toISOString(),
        territories: stateToTerritories(state, prefixes, t),
      });
    }
  }

  return snapshots;
}

// ---------------------------------------------------------------------------
// Get the time bounds of the exchanges table.
// `earliest` is the raw MIN(exchange_time) so the timeline starts at the
// actual first data point — even if many territories are empty early on.
// ---------------------------------------------------------------------------
export async function getExchangeBounds(
  pool: Pool,
): Promise<{ earliest: Date; latest: Date } | null> {
  try {
    const result = await pool.query(
      `SELECT MIN(exchange_time) AS earliest, MAX(exchange_time) AS latest
       FROM territory_exchanges`
    );
    const row = result.rows[0];
    if (!row?.earliest || !row?.latest) return null;

    return {
      earliest: new Date(row.earliest),
      latest: new Date(row.latest),
    };
  } catch {
    return null;
  }
}
