/**
 * Authorisation for the Chronicle wiki.
 *
 * The wiki has a different membership problem from the rest of the site. Every
 * other authenticated surface answers "is this person in the guild, and what
 * rank?" — `requireGuildSession` checks `discord_links` *and* the live roster.
 * The people who actually remember this history frequently play elsewhere,
 * left years ago, or were never in The Aquarium at all. Gating the wiki on
 * guild membership would exclude exactly the contributors it needs.
 *
 * So the Chronicle asks a smaller question than the rest of the site: is there
 * a Discord account behind this request? Anyone who signs in with Discord gets
 * a principal here and may suggest an edit, whether or not they appear in
 * `discord_links` and whether or not they are in the guild. Suggestions land in
 * the review queue and nothing goes live without a reviewer, so the open door
 * grants an unknown contributor no more than the right to be read.
 *
 * A chronicler is the narrower, trusted role on top of that: held in
 * `wiki_chroniclers` by Discord id alone, it is what lets someone publish
 * without review and work the queue. Guild membership remains irrelevant to it
 * in both directions — leaving the guild does not revoke a chronicler, and
 * being in the guild does not make one.
 *
 * Execs keep everything they already had. Chroniclers may write, publish and
 * review, but may not manage the chronicler list or delete pages — those stay
 * with exec, so the trusted set can only be widened by the guild.
 */

import { NextRequest } from 'next/server';
import { EXEC_RANKS } from '@/lib/exec-auth';
import { readSession } from '@/lib/web-session';

export interface WikiPrincipal {
  discordId: string;
  /** In-game name for a guild member, Discord username for anyone else. */
  name: string;
  isExec: boolean;
  isChronicler: boolean;
  /** A linked account currently on the roster. Affects attribution, not rights. */
  isGuildMember: boolean;
  /** Edits go live without review. */
  canPublish: boolean;
  /** Can work the submission queue and vouch for pages. */
  canReview: boolean;
  /** Adding and removing chroniclers stays with the guild. */
  canManageChroniclers: boolean;
}

/**
 * Work out who is asking.
 *
 * Any signed-in Discord account resolves to a principal — that is the whole
 * point of this function being separate from `requireGuildSession`. Holding a
 * principal means "may suggest an edit" and nothing more; publishing and
 * reviewing are the `canPublish` / `canReview` flags, which only exec and
 * chronicler ever set. Returns null only for anonymous visitors.
 *
 */
export async function resolveWikiPrincipal(request: NextRequest): Promise<WikiPrincipal | null> {
  const { getPool } = await import('@/lib/db');
  const { isChronicler } = await import('@/lib/wiki-db');

  const session = await readSession(request);
  if (!session) return null;

  const { account, member } = session;
  const chronicler = await isChronicler(getPool(), account.discord_id);
  // Outside the guild a rank grants nothing. What remains is a signed-in Discord
  // account, which is enough to suggest, plus the chronicler role if they hold it.
  const isGuildMember = member.linked && member.inGuild;
  const isExec = isGuildMember && EXEC_RANKS.includes(member.rank ?? '');
  return {
    discordId: account.discord_id,
    name: (member.linked && member.ign) || account.discord_username,
    isExec,
    isChronicler: chronicler,
    isGuildMember,
    canPublish: isExec || chronicler,
    canReview: isExec || chronicler,
    canManageChroniclers: isExec,
  };
}

/**
 * The same question, asked from a server component.
 *
 * Route handlers get a `NextRequest`; pages under `app/` do not, they get the
 * `cookies()` store. The session reader touches the request only through
 * `request.cookies.get` and `.has`, and the store exposes both, so a small
 * shim spares us a second copy of the cookie-verifying logic — which
 * is the part that must not drift between the two paths.
 *
 * Used for read-gating pages (see lib/wiki-redaction.ts). Anything that writes
 * still goes through a route handler and `requireWikiEditor`.
 */
export async function resolveWikiPrincipalFromCookies(): Promise<WikiPrincipal | null> {
  const { cookies } = await import('next/headers');
  const store = await cookies();
  const shim = { cookies: { get: (name: string) => store.get(name), has: (name: string) => store.has(name) } } as unknown as NextRequest;
  return resolveWikiPrincipal(shim);
}

/** Guard for routes that publish or review. */
export async function requireWikiEditor(request: NextRequest): Promise<WikiPrincipal | null> {
  const p = await resolveWikiPrincipal(request);
  return p && p.canPublish ? p : null;
}

/** Guard for routes that manage the chronicler list. */
export async function requireWikiAdmin(request: NextRequest): Promise<WikiPrincipal | null> {
  const p = await resolveWikiPrincipal(request);
  return p && p.canManageChroniclers ? p : null;
}
