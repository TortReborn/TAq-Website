import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { DOLPHIN_PLUS_RANKS } from '@/lib/rank-constants';
import { lookupLinkedMember, readSession, type LinkedMemberLookup, type SessionAccount } from '@/lib/web-session';

export { safeRedirectPath } from '@/lib/safe-redirect';

export interface ExecSessionData extends SessionAccount {
  uuid: string;
  ign: string;
  rank: string;
  role: 'exec' | 'member';
}

/**
 * The signing secret for short-lived tokens (uniform skin
 * links, TAQ-89). Callers must namespace what they sign so a token minted
 * for one purpose can never verify as another.
 */
export function getSessionSecret(): string {
  const secret = process.env.EXEC_SESSION_SECRET;
  if (!secret) throw new Error('EXEC_SESSION_SECRET is not set');
  return secret;
}

/**
 * Helper for protected exec API routes. The session, membership (guild_roster),
 * rank and ign all come from the database on every request, so a demotion or an
 * in-game leave takes effect immediately.
 * Returns the session data or null. If null, the caller should return a 401
 * response. Throws when the database can't be reached.
 */
export async function requireExecSession(request: NextRequest): Promise<ExecSessionData | null> {
  const session = await readSession(request);
  if (!session) return null;
  const check = rankCheckFromLookup(session.account.discord_id, session.member);
  if (!check.ok) return null;
  return { ...session.account, uuid: check.uuid, ign: check.ign, rank: check.rank, role: 'exec' };
}

/**
 * Generate a random state parameter for OAuth2 CSRF protection.
 */
export function generateOAuthState(): string {
  return randomBytes(32).toString('hex');
}

export function getBaseUrl(): string {
  return process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
}

// --- Discord OAuth2 configuration ---

const DISCORD_API_BASE = 'https://discord.com/api/v10';

// Ranks that are allowed to access the exec dashboard (Hammerhead or higher)
export const EXEC_RANKS = ['Hammerhead', 'Sailfish', 'Dolphin', 'Narwhal', 'Hydra', '✫✪✫ Hydra - Leader'];
export const NARWHAL_RANKS = ['Narwhal', 'Hydra', '✫✪✫ Hydra - Leader'];
export const DOLPHIN_RANKS = DOLPHIN_PLUS_RANKS;
const ALLOWED_RANKS = EXEC_RANKS;

export function isNarwhalRank(rank?: string | null): boolean {
  return !!rank && NARWHAL_RANKS.includes(rank);
}

export function isDolphinRank(rank?: string | null): boolean {
  return !!rank && DOLPHIN_RANKS.includes(rank);
}

export async function requireNarwhalSession(request: NextRequest): Promise<ExecSessionData | null> {
  const session = await requireExecSession(request);
  return session && isNarwhalRank(session.rank) ? session : null;
}

export async function requireDolphinSession(request: NextRequest): Promise<ExecSessionData | null> {
  const session = await requireExecSession(request);
  return session && isDolphinRank(session.rank) ? session : null;
}

export function getDiscordOAuthUrl(state: string): string {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const redirectUri = process.env.DISCORD_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    throw new Error('DISCORD_CLIENT_ID or DISCORD_REDIRECT_URI not set');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'identify',
    state,
  });

  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export async function exchangeCodeForToken(code: string): Promise<string> {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const redirectUri = process.env.DISCORD_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('Discord OAuth2 env vars not set');
  }

  const response = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Discord token exchange failed: ${response.status} ${text}`);
  }

  const data = await response.json();
  return data.access_token;
}

export async function getDiscordUser(accessToken: string): Promise<{
  id: string;
  username: string;
  avatar: string | null;
}> {
  const response = await fetch(`${DISCORD_API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch Discord user: ${response.status}`);
  }

  return response.json();
}

export type RankCheckResult =
  | { ok: true; uuid: string; ign: string; rank: string }
  | { ok: false; reason: 'not_linked'; discord_id: string }
  | { ok: false; reason: 'not_in_guild'; discord_id: string; ign: string }
  | { ok: false; reason: 'rank_not_allowed'; discord_id: string; ign: string; rank: string; allowed: string[] };

export type GuildMemberCheckResult =
  | { ok: true; uuid: string; ign: string; rank: string; role: 'exec' | 'member' }
  | { ok: false; reason: 'not_linked'; discord_id: string }
  | { ok: false; reason: 'not_in_guild'; discord_id: string; ign: string };

/**
 * Whether a Discord user is a current guild member with a qualifying rank
 * (Hammerhead or higher). Membership comes from guild_roster, so a former
 * exec keeps nothing once their uuid leaves the in-game guild -- rank alone
 * was the whole check before TAQ-76.
 */
export function rankCheckFromLookup(discordId: string, link: LinkedMemberLookup): RankCheckResult {
  if (!link.linked) {
    return { ok: false, reason: 'not_linked', discord_id: discordId };
  }
  if (!link.inGuild) {
    return { ok: false, reason: 'not_in_guild', discord_id: discordId, ign: link.ign };
  }
  if (!link.rank || !ALLOWED_RANKS.includes(link.rank)) {
    return { ok: false, reason: 'rank_not_allowed', discord_id: discordId, ign: link.ign, rank: link.rank ?? '', allowed: ALLOWED_RANKS };
  }
  return { ok: true, uuid: link.uuid, ign: link.ign, rank: link.rank };
}

/** Whether a Discord user is a current guild member of any rank. */
export function memberCheckFromLookup(discordId: string, link: LinkedMemberLookup): GuildMemberCheckResult {
  if (!link.linked) {
    return { ok: false, reason: 'not_linked', discord_id: discordId };
  }
  if (!link.inGuild) {
    return { ok: false, reason: 'not_in_guild', discord_id: discordId, ign: link.ign };
  }
  const rank = link.rank ?? '';
  const role = EXEC_RANKS.includes(rank) ? 'exec' : 'member';
  return { ok: true, uuid: link.uuid, ign: link.ign, rank, role };
}

/**
 * Check if a Discord user is a current guild member (any rank).
 * Returns user data with role derived from rank.
 */
export async function checkDiscordLink(discordId: string): Promise<GuildMemberCheckResult> {
  return memberCheckFromLookup(discordId, await lookupLinkedMember(discordId));
}

/** Guard for any guild member (exec or regular). Same contract as requireExecSession. */
export async function requireGuildSession(request: NextRequest): Promise<ExecSessionData | null> {
  const session = await readSession(request);
  if (!session) return null;
  const check = memberCheckFromLookup(session.account.discord_id, session.member);
  if (!check.ok) return null;
  return { ...session.account, uuid: check.uuid, ign: check.ign, rank: check.rank, role: check.role };
}
