import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';

const mocks = vi.hoisted(() => ({ pool: null as unknown }));
vi.mock('@/lib/exec-auth', () => ({ requireExecSession: async () => ({ ign: 'Manager' }) }));
vi.mock('@/lib/db', () => ({ getPool: () => mocks.pool }));

import { POST } from '@/app/api/exec/applications/[id]/decision/route';
import { guildSlots } from './guild-capacity';

// Runs against the local test database in session TEMP tables, like pending-joins.test.ts.
const config = {
  user: process.env.DB_LOGIN,
  password: process.env.DB_PASS,
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_DATABASE || 'tortreborn',
  max: 1,
  connectionTimeoutMillis: 3000,
};
const probe = new Pool(config);
const available = await probe.query('SELECT 1').then(() => true, () => false);
await probe.end().catch(() => {});

describe.skipIf(!available)('accepting applications against open slots', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool(config);
    mocks.pool = pool;
    for (const table of ['applications', 'discord_links', 'membership_stints', 'guild_roster']) {
      await pool.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS)`);
    }
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => { await pool.query('TRUNCATE applications, discord_links, membership_stints, guild_roster'); });

  const fillRoster = (members: number) => pool.query(
    `INSERT INTO guild_roster (uuid, ign, in_game_rank) SELECT gen_random_uuid(), 'Member' || n, 'recruit' FROM generate_series(1, $1) n`, [members]);
  const apply = (id: number, type = 'guild', status = 'pending', ign = 'Applicant') => pool.query(
    `INSERT INTO applications (id, application_type, discord_id, discord_username, status, answers, submitted_at)
     VALUES ($1, $2, $3, 'applicant', $4, $5, NOW())`, [id, type, String(id), status, JSON.stringify({ ign })]);
  const decide = (id: number, decision = 'accepted') => POST(
    new NextRequest(`https://example.test/api/exec/applications/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }),
    { params: Promise.resolve({ id: String(id) }) });
  const statusOf = async (id: number) => (await pool.query('SELECT status FROM applications WHERE id = $1', [id])).rows[0].status;

  it('refuses a guild accept when the guild is full and leaves it pending', async () => {
    await fillRoster(150);
    await apply(1);
    const response = await decide(1);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe('No open slot: 150 members and 0 accepted but not joined, out of 150. Free a slot first.');
    expect(await statusOf(1)).toBe('pending');
  });

  it('gives the last slot to only one of two applicants', async () => {
    await fillRoster(149);
    await apply(1);
    await apply(2);
    const statuses = (await Promise.all([decide(1), decide(2)])).map(r => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect((await guildSlots(pool)).openSlots).toBe(0);
  });

  it('accepts an applicant who is already in the guild when it is full', async () => {
    await fillRoster(150);
    await apply(1, 'guild', 'pending', 'member7');
    expect((await decide(1)).status).toBe(200);
  });

  it('still denies and accepts community members when the guild is full', async () => {
    await fillRoster(150);
    await apply(1);
    await apply(2, 'community');
    expect((await decide(1, 'denied')).status).toBe(200);
    expect((await decide(2)).status).toBe(200);
  });

  it('reports how far over capacity the guild is', async () => {
    await fillRoster(150);
    await apply(1, 'guild', 'accepted');
    await apply(2, 'guild', 'accepted');
    expect(await guildSlots(pool)).toEqual({ rosterCount: 150, pendingJoins: 2, openSlots: -2 });
  });
});
