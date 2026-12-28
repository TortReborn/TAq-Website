/**
 * Sign-in sessions (TAQ-276).
 *
 * A session says one thing: this browser belongs to this Discord account. Guild
 * membership and rank are looked up on every request, so a session has no time
 * limit of its own. It ends when the member logs out or it is revoked here.
 *
 * Database errors are thrown, never reported as "signed out".
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getPool } from '@/lib/db';

export const SESSION_COOKIE = 'taq_session';

// Browsers cap cookies at 400 days, so an active session renews its cookie daily.
const COOKIE_DAYS = 400;

// Signed cookies from before web_sessions. Nothing issues them any more, so the
// last one expires 30 days after TAQ-276 is deployed and this can be removed.
const LEGACY_COOKIES = [
  { name: 'exec_session', ttl: 7 * 24 * 60 * 60 },
  { name: 'chronicler_session', ttl: 30 * 24 * 60 * 60 },
];

export interface SessionAccount {
  discord_id: string;
  discord_username: string;
  discord_avatar: string;
}

export type LinkedMemberLookup =
  | { linked: false }
  | { linked: true; uuid: string; ign: string; rank: string | null; inGuild: boolean };

export interface CurrentSession {
  account: SessionAccount;
  member: LinkedMemberLookup;
  /** What keepSessionAlive has to do for this session, if anything. */
  upkeep: 'renew' | 'convert' | null;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const resetMarker = (discordId: string) => `reset:${discordId}`;

const MEMBER_COLUMNS = `dl.uuid, dl.ign, dl.rank,
  EXISTS (SELECT 1 FROM guild_roster gr WHERE gr.uuid = dl.uuid) AS in_guild`;

interface MemberRow { uuid: string | null; ign: string; rank: string | null; in_guild: boolean }

function toMember(row: MemberRow | undefined): LinkedMemberLookup {
  if (!row?.uuid) return { linked: false };
  return { linked: true, uuid: row.uuid, ign: row.ign, rank: row.rank ?? null, inGuild: row.in_guild === true };
}

/** The account's discord_links row, and whether that player is on guild_roster. */
export async function lookupLinkedMember(discordId: string): Promise<LinkedMemberLookup> {
  const { rows } = await getPool().query<MemberRow>(
    `SELECT ${MEMBER_COLUMNS} FROM discord_links dl WHERE dl.discord_id = $1`,
    [discordId],
  );
  return toMember(rows[0]);
}

function readToken(request: NextRequest): string | null {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  return token && /^[\w-]{43}$/.test(token) ? token : null;
}

function readLegacyCookie(request: NextRequest): { account: SessionAccount; issuedAt: number } | null {
  const secret = process.env.EXEC_SESSION_SECRET;
  if (!secret) return null;
  for (const { name, ttl } of LEGACY_COOKIES) {
    const [payload, signature, ...rest] = request.cookies.get(name)?.value.split('.') ?? [];
    if (!payload || !signature || rest.length > 0) continue;
    const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('base64url'));
    const provided = Buffer.from(signature);
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) continue;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!(data.exp > Date.now() / 1000)) continue;
      const { discord_id, discord_username, discord_avatar } = data;
      return { account: { discord_id, discord_username, discord_avatar }, issuedAt: data.exp - ttl };
    } catch {
      continue;
    }
  }
  return null;
}

/** Who is signed in on this browser, or null. Throws if the database can't say. */
export async function readSession(request: NextRequest): Promise<CurrentSession | null> {
  if (request.cookies.has(SESSION_COOKIE)) {
    const token = readToken(request);
    if (!token) return null;
    const { rows } = await getPool().query<MemberRow & SessionAccount & { due: boolean }>(
      `SELECT ws.discord_id::text, ws.discord_username, ws.discord_avatar,
              ws.last_used_at < NOW() - INTERVAL '1 day' AS due, ${MEMBER_COLUMNS}
         FROM web_sessions ws
         LEFT JOIN discord_links dl ON dl.discord_id = ws.discord_id
        WHERE ws.token_hash = $1 AND ws.last_used_at > NOW() - make_interval(days => $2)`,
      [hashToken(token), COOKIE_DAYS],
    );
    const row = rows[0];
    if (!row) return null;
    const { discord_id, discord_username, discord_avatar } = row;
    return {
      account: { discord_id, discord_username, discord_avatar },
      member: toMember(row),
      upkeep: row.due ? 'renew' : null,
    };
  }

  const legacy = readLegacyCookie(request);
  if (!legacy) return null;
  const { rows } = await getPool().query(
    `SELECT 1 FROM web_sessions WHERE token_hash = $1 AND created_at >= to_timestamp($2)`,
    [resetMarker(legacy.account.discord_id), legacy.issuedAt],
  );
  if (rows.length > 0) return null;
  return {
    account: legacy.account,
    member: await lookupLinkedMember(legacy.account.discord_id),
    upkeep: 'convert',
  };
}

function setCookie(response: NextResponse, name: string, value: string, maxAge: number): void {
  response.cookies.set(name, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

const setSessionCookie = (response: NextResponse, token: string) =>
  setCookie(response, SESSION_COOKIE, token, COOKIE_DAYS * 24 * 60 * 60);

export function clearSessionCookies(response: NextResponse): void {
  for (const name of [SESSION_COOKIE, ...LEGACY_COOKIES.map(c => c.name)]) setCookie(response, name, '', 0);
}

/** Sign this browser in, replacing any session it already had. */
export async function createSession(request: NextRequest, response: NextResponse, account: SessionAccount): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await getPool().query(
    `INSERT INTO web_sessions (token_hash, discord_id, discord_username, discord_avatar) VALUES ($1, $2, $3, $4)`,
    [hashToken(token), account.discord_id, account.discord_username, account.discord_avatar],
  );
  const previous = readToken(request);
  await getPool().query(
    `DELETE FROM web_sessions WHERE token_hash = $1 OR last_used_at < NOW() - make_interval(days => $2)`,
    [previous ? hashToken(previous) : '', COOKIE_DAYS],
  );
  clearSessionCookies(response);
  setSessionCookie(response, token);
}

/** Renew the cookie, or convert a signed one. A failure leaves the sign-in as it was. */
export async function keepSessionAlive(request: NextRequest, response: NextResponse, session: CurrentSession): Promise<void> {
  try {
    if (session.upkeep === 'convert') {
      await createSession(request, response, session.account);
    } else if (session.upkeep === 'renew') {
      const token = readToken(request)!;
      const { rowCount } = await getPool().query(
        `UPDATE web_sessions SET last_used_at = NOW() WHERE token_hash = $1`, [hashToken(token)]);
      if (rowCount) setSessionCookie(response, token);
    }
  } catch (error) {
    console.error('[web-session] could not renew:', error);
  }
}

/** End this browser's session on the server, so a copy of its cookie stops working. */
export async function revokeSession(request: NextRequest): Promise<void> {
  const token = readToken(request);
  if (token) await getPool().query(`DELETE FROM web_sessions WHERE token_hash = $1`, [hashToken(token)]);
}

/**
 * End every session of this account. The marker row also refuses signed cookies
 * issued before now, which have no row of their own to delete.
 */
export async function revokeAllSessions(discordId: string): Promise<void> {
  await getPool().query(
    `WITH ended AS (DELETE FROM web_sessions WHERE discord_id = $2 AND token_hash <> $1)
     INSERT INTO web_sessions (token_hash, discord_id, discord_username, discord_avatar) VALUES ($1, $2, '', '')
     ON CONFLICT (token_hash) DO UPDATE SET created_at = NOW(), last_used_at = NOW()`,
    [resetMarker(discordId), discordId],
  );
}

/** Signing out changes state, so a request from another site is refused. */
export function isCrossSite(request: NextRequest): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite) return fetchSite !== 'same-origin' && fetchSite !== 'none';
  const origin = request.headers.get('origin');
  return origin !== null && origin !== request.nextUrl.origin;
}
