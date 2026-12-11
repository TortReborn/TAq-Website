import { NextRequest, NextResponse } from 'next/server';
import { requireExecSession } from '@/lib/exec-auth';
import { getPool } from '@/lib/db';
import simpleDatabaseCache from '@/lib/db-cache-simple';
import { getAllTimeGraidRaidTotals } from '@/lib/graid-raid-totals';
import { countPendingJoins } from '@/lib/pending-joins';
import { guildAccountUuids, withoutGuildAccounts, uuidKey } from '@/lib/guild-accounts';
import { counterDelta } from '@/lib/counter-delta';

export const dynamic = 'force-dynamic';

// Kick rank order - lower = kicked first (matches bot's Commands/activity.py)
const KICK_RANK_ORDER: Record<string, number> = {
  'Starfish': 0,
  'Manatee': 1,
  'Piranha': 2,
  'Angler': 3,
  'Swordfish': 4,
  'Hammerhead': 5,
  'Sailfish': 6,
  'Dolphin': 7,
  'Narwhal': 9,
  'Hydra': 10,
};

// Default fallback; actual value read from cache_entries 'weekly_threshold'
const DEFAULT_WEEKLY_REQUIREMENT = 4.0;

interface Member {
  username: string;
  uuid: string;
  online?: boolean;
  server?: string | null;
  contributed: number;
  joined?: string;
  guildRankName: string;
  wars: number | null;
  raids: number;
  shells: number;
  lastJoin: string | null;
  playtime: number;
}

interface HistoricalMember {
  uuid: string;
  wars: number | null;
  raids: number;
  shells: number;
  playtime: number;
  contributed: number;
}

const TIME_PERIODS = [7, 14, 30] as const;


export async function GET(request: NextRequest) {
  const session = await requireExecSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const clientIP = request.headers.get('x-forwarded-for') || 'unknown';
    const WEEKLY_REQUIREMENT = await simpleDatabaseCache.getSetting<number>('weekly_threshold', DEFAULT_WEEKLY_REQUIREMENT);
    const guildDataRaw = await simpleDatabaseCache.getGuildData(clientIP);

    if (!guildDataRaw) {
      return NextResponse.json({ error: 'Guild data not available' }, { status: 503 });
    }

    const allSnapshots = await simpleDatabaseCache.getPlayerActivitySnapshots([...TIME_PERIODS], clientIP);

    let allMembers: Member[] = [];
    if (guildDataRaw && (guildDataRaw as any).members) {
      const members = (guildDataRaw as any).members;
      if (Array.isArray(members)) {
        allMembers = members.map((m: any) => ({
          ...m,
          username: m.name,
          guildRankName: m.rank,
          wars: m.wars ?? null,  // private: unknown, not 0 (TAQ-208)
          raids: m.raids || 0,
          shells: m.shells || 0,
          lastJoin: m.lastJoin,
          playtime: m.playtime || 0,
          contributed: m.contributed || 0,
        }));
      }
    }

    // Fetch Discord ranks
    const pool = getPool();
    const client = await pool.connect();

    try {
      // Guild-owned accounts (ingredient / LE storage) are on the roster but
      // are not members to be judged for activity (TAQ-88).
      const roster = await client.query<{
        uuid: string; ign: string; in_game_rank: string; joined_at: Date | null;
      }>('SELECT uuid::text, ign, in_game_rank, joined_at FROM guild_roster');
      const cachedMembers = new Map(allMembers.map(member => [uuidKey(member.uuid), member]));
      allMembers = roster.rows.map(row => ({
        contributed: 0, wars: null, raids: 0, shells: 0, lastJoin: null, playtime: 0,
        ...cachedMembers.get(uuidKey(row.uuid)),
        uuid: row.uuid, username: row.ign, guildRankName: row.in_game_rank,
        joined: row.joined_at?.toISOString(),
      }));
      allMembers = withoutGuildAccounts(allMembers, await guildAccountUuids(client));

      const discordLinksResult = await client.query(
        'SELECT uuid, rank, discord_id, ign FROM discord_links'
      );
      const discordLinks: Record<string, any> = {};
      discordLinksResult.rows.forEach((row: any) => {
        discordLinks[row.uuid] = row;
      });
      const allTimeGraidRaids = await getAllTimeGraidRaidTotals(client);

      const now = Date.now();

      const enrichedMembers = allMembers.map(member => {
        const discord = discordLinks[member.uuid];
        const discordRank = discord?.rank || '';

        // Calculate time frame deltas
        const timeFrames: Record<string, any> = {};
        for (const days of TIME_PERIODS) {
          const historicalData = allSnapshots[days] || {};
          const hist = historicalData[member.uuid] as HistoricalMember | undefined;

          if (!hist) {
            timeFrames[String(days)] = {
              playtime: 0, wars: 0, raids: 0, shells: 0, contributed: 0,
              hasCompleteData: false,
            };
          } else {
            const pt = counterDelta(member.playtime, hist.playtime);
            const wa = counterDelta(member.wars, hist.wars);
            const ra = counterDelta(member.raids, hist.raids);
            const sh = counterDelta(member.shells, hist.shells);
            const co = counterDelta(member.contributed, hist.contributed);
            timeFrames[String(days)] = {
              playtime: pt.value,
              wars: wa.value,
              raids: ra.value,
              shells: sh.value,
              contributed: co.value,
              // Hidden wars count as 0 for the period; they don't make the
              // playtime the activity check runs on incomplete.
              hasCompleteData: pt.hasData,
            };
          }
        }

        // Calculate kick suitability (using 14-day window, matching bot)
        const joinedDate = member.joined ? new Date(member.joined) : null;
        const daysSinceJoin = joinedDate
          ? (now - joinedDate.getTime()) / (1000 * 60 * 60 * 24)
          : 999;
        const isNewMember = daysSinceJoin < 7;

        // Below threshold is calculated per-timeframe on the frontend
        // using proportional threshold: Xh/week = X/7 h/day * N days
        const kickRankScore = KICK_RANK_ORDER[discordRank] ?? 5;

        // Last seen calculation
        const lastJoinDate = member.lastJoin ? new Date(member.lastJoin) : null;
        const inactiveDays = lastJoinDate
          ? Math.floor((now - lastJoinDate.getTime()) / (1000 * 60 * 60 * 24))
          : null;

        return {
          username: member.username,
          uuid: member.uuid,
          online: member.online || false,
          server: member.server,
          discordRank,
          guildRankName: member.guildRankName,
          contributed: member.contributed,
          totalPlaytime: member.playtime,
          totalWars: member.wars ?? 0,
          totalRaids: allTimeGraidRaids.get(member.uuid) || 0,
          joined: member.joined,
          lastJoin: member.lastJoin,
          inactiveDays,
          timeFrames,
          // Kick suitability data
          isNewMember,
          daysInGuild: Math.floor(daysSinceJoin),
          kickRankScore,
        };
      });

      // Count accepted guild applicants who haven't joined yet
      const pendingJoins = await countPendingJoins(client);

      return NextResponse.json({
        members: enrichedMembers,
        weeklyRequirement: WEEKLY_REQUIREMENT,
        pendingJoins,
      }, { headers: { 'Cache-Control': 'private, no-store' } });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Exec activity error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch activity data' },
      { status: 500 }
    );
  }
}
