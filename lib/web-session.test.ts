import { createHmac } from 'crypto';
import { readFileSync } from 'fs';
import { NextRequest, NextResponse } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';

const mocks = vi.hoisted(() => ({ pool: null as unknown }));
vi.mock('@/lib/db', () => ({ getPool: () => mocks.pool }));

import { GET as execSession } from '@/app/api/auth/exec-session/route';
import { POST as logout } from '@/app/api/auth/discord/logout/route';
import { POST as logoutEverywhere } from '@/app/api/auth/discord/logout-everywhere/route';
import { proxy } from '@/proxy';
import { requireExecSession, requireGuildSession } from './exec-auth';
import { createSession, readSession, SESSION_COOKIE } from './web-session';

process.env.EXEC_SESSION_SECRET = 'test-secret';

const ID = '123456789012345678';
const UUID = '11111111-1111-1111-1111-111111111111';
const account = { discord_id: ID, discord_username: 'fish', discord_avatar: 'https://example.test/a.png' };
const URL_ = 'https://example.test/api/auth/exec-session';

const withCookie = (cookie: string, method = 'GET') => new NextRequest(URL_, { method, headers: { cookie } });

function signedCookie(name: string, ttl: number, age = 0, secret = 'test-secret'): string {
  const exp = Math.floor(Date.now() / 1000) + ttl - age;
  const payload = Buffer.from(JSON.stringify({ ...account, exp })).toString('base64url');
  return `${name}=${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
const WEEK = 7 * 24 * 60 * 60;

describe('when the database is unreachable', () => {
  beforeEach(() => {
    mocks.pool = { query: async () => { throw new Error('timeout'); } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  const signedIn = () => withCookie(`${SESSION_COOKIE}=${'a'.repeat(43)}`);

  it('answers 503 and leaves the cookie alone', async () => {
    const response = await execSession(signedIn());
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('refuses protected routes by throwing, not by reporting signed out', async () => {
    await expect(requireExecSession(signedIn())).rejects.toThrow('timeout');
    await expect(requireGuildSession(signedIn())).rejects.toThrow('timeout');
  });

  it('does not claim to have logged out everywhere', async () => {
    const response = await logoutEverywhere(signedIn());
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});

describe('the login check rate limit', () => {
  it('still answers after the general budget is used up', () => {
    vi.stubEnv('RATE_LIMIT_DISABLED', '');
    const at = (path: string) => proxy(new NextRequest(`https://example.test${path}`, { headers: { 'x-forwarded-for': '203.0.113.9' } })).status;
    for (let i = 0; i < 120; i++) at('/api/members');
    expect(at('/api/members')).toBe(429);
    expect(at('/api/auth/exec-session')).toBe(200);
    for (let i = 0; i < 120; i++) at('/api/auth/exec-session');
    expect(at('/api/auth/exec-session')).toBe(429);
  });
});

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

describe.skipIf(!available)('sessions', () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool(config);
    await pool.query(`CREATE TEMP TABLE discord_links (LIKE public.discord_links INCLUDING DEFAULTS)`);
    await pool.query(`CREATE TEMP TABLE guild_roster (LIKE public.guild_roster INCLUDING DEFAULTS)`);
    await pool.query(readFileSync('sql/create_web_sessions.sql', 'utf8').replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE'));
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => {
    mocks.pool = pool;
    await pool.query('TRUNCATE pg_temp.discord_links, pg_temp.guild_roster, pg_temp.web_sessions');
    await pool.query(`INSERT INTO discord_links (discord_id, ign, uuid, rank) VALUES ($1, 'Fish', $2, 'Hammerhead')`, [ID, UUID]);
    await pool.query(`INSERT INTO guild_roster (uuid, ign, in_game_rank) VALUES ($1, 'Fish', 'chief')`, [UUID]);
  });

  async function signIn(from = new NextRequest(URL_)): Promise<string> {
    const response = NextResponse.next();
    await createSession(from, response, account);
    return `${SESSION_COOKIE}=${response.cookies.get(SESSION_COOKIE)!.value}`;
  }
  const authenticated = async (cookie: string) => (await (await execSession(withCookie(cookie))).json()).authenticated;
  const age = (interval: string) => pool.query(`UPDATE web_sessions SET last_used_at = NOW() - $1::interval, created_at = NOW() - $1::interval`, [interval]);

  it('stores only a hash of the cookie', async () => {
    const cookie = await signIn();
    const { rows } = await pool.query('SELECT * FROM web_sessions');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(cookie.split('=')[1]);
  });

  it('stays signed in for months and renews the cookie as it is used', async () => {
    const cookie = await signIn();
    await age('300 days');
    const response = await execSession(withCookie(cookie));
    expect((await response.json()).authenticated).toBe(true);
    expect(response.headers.get('set-cookie')).toContain(`Max-Age=${400 * 24 * 60 * 60}`);
    expect((await execSession(withCookie(cookie))).headers.get('set-cookie')).toBeNull();
  });

  it('drops access on a demotion or leaving, and restores it without a new login', async () => {
    const cookie = await signIn();
    expect(await requireExecSession(withCookie(cookie))).toMatchObject({ ign: 'Fish', rank: 'Hammerhead', role: 'exec' });
    await pool.query(`UPDATE discord_links SET rank = 'Piranha'`);
    expect(await requireExecSession(withCookie(cookie))).toBeNull();
    expect(await requireGuildSession(withCookie(cookie))).toMatchObject({ role: 'member' });
    await pool.query('DELETE FROM guild_roster');
    expect(await requireGuildSession(withCookie(cookie))).toBeNull();
    expect(await authenticated(cookie)).toBe(false);
    await pool.query(`INSERT INTO guild_roster (uuid, ign, in_game_rank) VALUES ($1, 'Fish', 'chief')`, [UUID]);
    expect(await authenticated(cookie)).toBe(true);
  });

  it('ends a copied cookie when its browser logs out, and no other browser', async () => {
    const [laptop, phone] = [await signIn(), await signIn()];
    await logout(withCookie(laptop, 'POST'));
    expect(await authenticated(laptop)).toBe(false);
    expect(await authenticated(phone)).toBe(true);
  });

  it('replaces the session when the same browser signs in again', async () => {
    const first = await signIn();
    await signIn(withCookie(first));
    expect(await authenticated(first)).toBe(false);
  });

  it('logs out everywhere, including signed cookies issued earlier, but allows new logins', async () => {
    const [laptop, phone] = [await signIn(), await signIn()];
    const legacy = signedCookie('exec_session', WEEK, 60);
    expect((await readSession(withCookie(legacy)))?.account.discord_id).toBe(ID);
    expect((await logoutEverywhere(withCookie(laptop, 'POST'))).status).toBe(200);
    for (const cookie of [laptop, phone, legacy]) expect(await authenticated(cookie)).toBe(false);
    expect(await authenticated(await signIn())).toBe(true);
    // A second time must work too: the marker row already exists.
    expect((await logoutEverywhere(withCookie(await signIn(), 'POST'))).status).toBe(200);
  });

  it('refuses a logout sent from another site', async () => {
    const cookie = await signIn();
    const request = new NextRequest(URL_, { method: 'POST', headers: { cookie, 'sec-fetch-site': 'cross-site' } });
    expect((await logoutEverywhere(request)).status).toBe(403);
    expect(await authenticated(cookie)).toBe(true);
  });

  it.each([['exec_session', WEEK], ['chronicler_session', 30 * 24 * 60 * 60]])('converts a signed %s cookie without a new login', async (name, ttl) => {
    const response = await execSession(withCookie(signedCookie(name, ttl)));
    expect((await response.json()).authenticated).toBe(true);
    expect(response.cookies.get(name)?.value).toBe('');
    expect(await authenticated(`${SESSION_COOKIE}=${response.cookies.get(SESSION_COOKIE)!.value}`)).toBe(true);
  });

  it('rejects expired, forged and unknown cookies', async () => {
    for (const cookie of [
      signedCookie('exec_session', WEEK, WEEK + 1),
      signedCookie('exec_session', WEEK, 0, 'other-secret'),
      `${SESSION_COOKIE}=${'b'.repeat(43)}`,
      `${SESSION_COOKIE}=reset:${ID}`,
    ]) expect(await readSession(withCookie(cookie)), cookie).toBeNull();
  });

  it('does not fall back to a signed cookie once a session has been revoked', async () => {
    const cookie = await signIn();
    await logout(withCookie(cookie, 'POST'));
    expect(await readSession(withCookie(`${cookie}; ${signedCookie('exec_session', WEEK)}`))).toBeNull();
  });
});
