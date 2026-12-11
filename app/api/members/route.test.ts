import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

const { getGuildData, query } = vi.hoisted(() => ({ getGuildData: vi.fn(), query: vi.fn() }));

vi.mock('@/lib/db', () => ({ getPool: () => ({ query }) }));
vi.mock('@/lib/db-cache-simple', () => ({ default: { getGuildData } }));

const request = () => new NextRequest('http://localhost/api/members');
const player = 'a1000000-0000-0000-0000-000000000001';
const storage = 'b2000000-0000-0000-0000-000000000002';
const alternate = 'c3000000-0000-0000-0000-000000000003';

beforeEach(() => {
  getGuildData.mockReset();
  query.mockReset();
});

it('loads roster details together and keeps storage accounts and private fields out of the response', async () => {
  getGuildData.mockResolvedValue({
    name: 'Fixture Guild',
    members: [
      { name: 'Player', uuid: player, rank: 'RECRUIT', online: true, raids: 100, discord_id: 'private' },
      { name: 'Storage', uuid: storage.replace(/-/g, '').toUpperCase(), rank: 'RECRUIT', online: true },
      { name: 'Alternate', uuid: alternate.toUpperCase(), rank: 'RECRUIT', online: 'false' },
      { name: 'Invalid', uuid: 'unknown-uuid', rank: 'RECRUIT' },
    ],
  });
  query.mockResolvedValue({ rows: [
    { uuid: player, rank: 'Hydra', raids: 12, guildAccount: false },
    { uuid: storage, rank: null, raids: 0, guildAccount: true },
    { uuid: alternate, rank: 'Angler', raids: 9, guildAccount: false },
  ] });

  const response = await GET(request());
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][1]).toEqual([
    [player, storage, alternate].map(uuid => uuid.replace(/-/g, '')),
    'guild_account',
  ]);
  expect(body.guild).toMatchObject({ name: 'Fixture Guild', totalMembers: 3, onlineMembers: 1 });
  expect(body.members.map(({ username, discordRank, raids }: { username: string; discordRank: string; raids: number }) =>
    [username, discordRank, raids])).toEqual([
    ['Player', 'Hydra', 12],
    ['Alternate', '', 0],
    ['Invalid', '', 0],
  ]);
  expect(body.members[0]).not.toHaveProperty('discord_id');
});

it('preserves the nested rank format and returns zero for missing raid data', async () => {
  getGuildData.mockResolvedValue({
    members: { RECRUIT: { Player: { uuid: player, raids: 14, wars: 7 } }, total: 1 },
  });
  query.mockResolvedValue({ rows: [{ uuid: player, rank: null, raids: 0, guildAccount: false }] });

  const response = await GET(request());

  expect(response.status).toBe(200);
  expect((await response.json()).members).toEqual([
    expect.objectContaining({ username: 'Player', guildRankName: 'RECRUIT', wars: 7, raids: 0, discordRank: '' }),
  ]);
});
