import { NextRequest, NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse, addRateLimitHeaders } from '@/lib/rate-limit';
import simpleDatabaseCache from '@/lib/db-cache-simple';
import { GUILD_ACCOUNT_TYPE, uuidKey } from '@/lib/guild-accounts';

export const dynamic = 'force-dynamic';

interface MemberDetails {
  uuid: string;
  rank: string | null;
  raids: number;
  guildAccount: boolean;
}

async function getMemberDetails(members: ReadonlyArray<{ uuid?: string | null }>) {
  const uuids = [...new Set(members.map(member => uuidKey(member.uuid)))]
    .filter(uuid => /^[0-9a-f]{32}$/.test(uuid));
  if (uuids.length === 0) return [];

  const { rows } = await getPool().query<MemberDetails>(`
    SELECT roster.uuid::text AS uuid,
           discord.rank,
           (SELECT COUNT(*)::int FROM graid_log_participants WHERE uuid = roster.uuid)
             + COALESCE(offsets.raid_offset, 0) AS raids,
           EXISTS (
             SELECT 1 FROM management_exceptions e
             WHERE e.exception_type = $2 AND e.minecraft_uuid = roster.uuid
           ) AS "guildAccount"
    FROM unnest($1::uuid[]) AS roster(uuid)
    LEFT JOIN discord_links discord ON discord.uuid = roster.uuid
    LEFT JOIN graid_raid_offsets offsets ON offsets.uuid = roster.uuid
  `, [uuids, GUILD_ACCOUNT_TYPE]);
  return rows;
}

export async function GET(request: NextRequest) {
  // Check rate limit
  const rateLimitCheck = checkRateLimit(request, 'members');
  
  if (!rateLimitCheck.allowed) {
    return createRateLimitResponse(rateLimitCheck.resetTime);
  }

  // Increment rate limit counter
  incrementRateLimit(request, 'members');

  try {
    // Get client IP for rate limiting
    const clientIP = request.headers.get('x-forwarded-for') || 
                    request.headers.get('x-real-ip') || 
                    'unknown';

    // Get guild data from database cache only (managed by external bot)
    const guildDataRaw = await simpleDatabaseCache.getGuildData(clientIP);
    if (!guildDataRaw) {
      return NextResponse.json(
        { error: 'Guild member data not available. External bot may be updating data.' },
        { 
          status: 503,
          headers: {
            'X-Cache': 'MISS',
            'X-Cache-Source': 'PostgreSQL-Bot-Managed',
            'Retry-After': '30'
          }
        }
      );
    }

    // Handle new data format - members is already a flat array
    let allMembers: any[] = [];
    
    if (guildDataRaw && (guildDataRaw as any).members) {
      const members = (guildDataRaw as any).members;
      
      if (Array.isArray(members)) {
        // New format: members is a flat array with name, rank, uuid, etc.
        allMembers = members.map((member: any) => ({
          ...member,
          username: member.name,
          guildRankName: member.rank,
          wars: member.wars || 0,
          raids: member.raids || 0,
          shells: member.shells || 0,
          lastJoin: member.lastJoin,
          playtime: member.playtime || 0,
          contributed: member.contributed || 0,
          online: member.online || false,
          server: member.server || null,
        }));
      } else if (members && typeof members === 'object') {
        // Old format: members organized by rank groups
        Object.entries(members).forEach(([rank, rankGroup]) => {
          if (rank === 'total') return;
          Object.entries(rankGroup as any).forEach(([username, memberObj]) => {
            if (memberObj && typeof memberObj === 'object' && (memberObj as any).uuid) {
              allMembers.push({
                ...memberObj,
                username,
                guildRankName: rank,
              });
            }
          });
        });
      }
    }

    const details = await getMemberDetails(allMembers);
    const detailsByUuid = new Map(details.map(row => [row.uuid, row]));
    const guildAccounts = new Set(details.filter(row => row.guildAccount).map(row => uuidKey(row.uuid)));

    // Guild-owned storage accounts are on the roster but are not members
    // to display or count (TAQ-88).
    const people = allMembers.filter(member => !guildAccounts.has(uuidKey(member.uuid)));

    // Map Discord ranks to members by uuid. This endpoint is public, so the
    // response is an explicit allowlist of what the members page renders:
    // everything here is already on the Wynncraft guild page or player
    // stats, plus the Discord rank name. Discord ids and anything else in
    // the bot's blob stay server-side.
    const mappedMembers = people.map(member => {
      const detail = detailsByUuid.get(member.uuid);
      return {
        username: member.username,
        uuid: member.uuid,
        guildRank: member.guildRank,
        guildRankName: member.guildRankName,
        contributed: member.contributed || 0,
        contributionRank: member.contributionRank,
        joined: member.joined,
        lastJoin: member.lastJoin ?? null,
        playtime: member.playtime || 0,
        wars: member.wars || 0,
        shells: member.shells || 0,
        raids: detail?.raids ?? 0,
        discordRank: detail?.rank ?? '',   // rank is NULL for linked non-members (TAQ-76)
        online: member.online === true || member.online === 'true',
        server: member.server || null,
      };
    });

    // Sort by Discord rank priority (custom order)
    const discordRankPriority: Record<string, number> = {
      'Hydra': 1,
      'Narwhal': 2,
      'Dolphin': 3,
      'Sailfish': 4,
      'Hammerhead': 5,
      'Swordfish': 6,
      'Angler': 7,
      'Piranha': 8,
      'Manatee': 9,
      'Starfish': 10
    };

    mappedMembers.sort((a, b) => {
      const aRankPriority = a.discordRank ? (discordRankPriority[a.discordRank] || 999) : 999;
      const bRankPriority = b.discordRank ? (discordRankPriority[b.discordRank] || 999) : 999;
      if (aRankPriority !== bRankPriority) {
        return aRankPriority - bRankPriority;
      }
      if (a.guildRank !== b.guildRank) {
        return b.guildRank - a.guildRank;
      }
      return a.username.localeCompare(b.username);
    });

    const guildData = guildDataRaw as any;
    // Calculate online members from the actual member data
    const onlineCount = mappedMembers.filter(m => m.online === true).length;

    const jsonResponse = NextResponse.json({
      guild: {
        name: guildData.name || 'Tort',
        prefix: guildData.prefix || 'TORT',
        level: guildData.level || 0,
        territories: guildData.territories || 0,
        totalMembers: mappedMembers.length,   // people, not storage accounts (TAQ-88)
        onlineMembers: onlineCount
      },
      members: mappedMembers
    }, {
      headers: {
        'X-Cache': guildDataRaw ? 'HIT' : 'MISS',
        'X-Cache-Timestamp': Date.now().toString(),
        'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=120'
      }
    });

    return addRateLimitHeaders(jsonResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  } catch (error) {
    console.error('Error fetching guild members:', error);
    const errorResponse = NextResponse.json(
      { error: 'Failed to fetch guild members' },
      { status: 500 }
    );
    return addRateLimitHeaders(errorResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  }
}
