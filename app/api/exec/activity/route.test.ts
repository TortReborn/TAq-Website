import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn(), guild: vi.fn() }));
vi.mock('@/lib/exec-auth', () => ({ requireExecSession: mocks.session }));
vi.mock('@/lib/db', () => ({ getPool: () => ({ connect: async () => ({ query: mocks.query, release: vi.fn() }) }) }));
vi.mock('@/lib/db-cache-simple', () => ({ default: {
  getGuildData: mocks.guild, getSetting: async () => 4, getPlayerActivitySnapshots: async () => ({}),
} }));
vi.mock('@/lib/graid-raid-totals', () => ({ getAllTimeGraidRaidTotals: async () => new Map() }));
vi.mock('@/lib/pending-joins', () => ({ countPendingJoins: async () => 0 }));

import { GET } from './route';

const PRESENT = '11111111-1111-1111-1111-111111111111';
const JOINED = '22222222-2222-2222-2222-222222222222';
const DEPARTED = '33333333-3333-3333-3333-333333333333';
const request = () => new NextRequest('https://example.test/api/exec/activity');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ ign: 'Manager' });
  mocks.guild.mockResolvedValue({ members: [
    { uuid: PRESENT.replaceAll('-', ''), name: 'OldName', rank: 'captain', playtime: 123 },
    { uuid: DEPARTED, name: 'Kicked', rank: 'recruit', playtime: 456 },
  ] });
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM guild_roster')) return { rows: [
      { uuid: PRESENT, ign: 'Renamed', in_game_rank: 'strategist', joined_at: new Date('2026-01-01') },
      { uuid: JOINED, ign: 'NewJoin', in_game_rank: 'recruit', joined_at: new Date() },
    ] };
    if (sql.includes('FROM discord_links')) return { rows: [{ uuid: PRESENT, rank: 'Swordfish' }] };
    return { rows: [] };
  });
});

describe('executive activity membership', () => {
  it('uses the reconciled roster while retaining cached counters across UUID spellings', async () => {
    const response = await GET(request());
    const data = await response.json();
    expect(data.members.map((member: { username: string }) => member.username)).toEqual(['Renamed', 'NewJoin']);
    expect(data.members[0]).toMatchObject({ uuid: PRESENT, guildRankName: 'strategist', totalPlaytime: 123, discordRank: 'Swordfish' });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('includes a newly observed join without inventing historical measurements', async () => {
    const { members } = await (await GET(request())).json();
    expect(members[1]).toMatchObject({ username: 'NewJoin', isNewMember: true,
      timeFrames: { '14': { hasCompleteData: false } } });
  });

  it('requires an executive session', async () => {
    mocks.session.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
