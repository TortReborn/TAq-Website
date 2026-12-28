import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Who may do what in the Chronicle.
 *
 * The rule this pins down is the one that is easy to regress by tightening a
 * guard somewhere else: reading and suggesting need only a Discord account,
 * while publishing and reviewing need exec or chronicler. A change that makes
 * an unlinked signer-in resolve to null would take the wiki back to being
 * guild-only, and nothing else in the suite would notice.
 */

const chroniclers = new Set<string>();
const links = new Map<string, { uuid: string; ign: string; rank: string }>();
const roster = new Set<string>();
let signedInAs: string | null = null;

vi.mock('@/lib/db', () => ({ getPool: () => ({}) }));
vi.mock('@/lib/wiki-db', () => ({
  isChronicler: async (_pool: unknown, id: string) => chroniclers.has(id),
}));
vi.mock('@/lib/web-session', () => ({
  readSession: async () => {
    if (!signedInAs) return null;
    const link = links.get(signedInAs);
    return {
      account: { discord_id: signedInAs, discord_username: 'outsider', discord_avatar: '' },
      member: link ? { linked: true, ...link, inGuild: roster.has(link.uuid) } : { linked: false },
      upkeep: null,
    };
  },
}));

const { resolveWikiPrincipal } = await import('@/lib/wiki-auth');

const principalFor = (discordId: string | null) => {
  signedInAs = discordId;
  return resolveWikiPrincipal(new NextRequest('https://example.test/chronicle'));
};

beforeEach(() => {
  chroniclers.clear();
  links.clear();
  roster.clear();
});

describe('resolveWikiPrincipal', () => {
  it('returns null for an anonymous visitor', async () => {
    expect(await principalFor(null)).toBeNull();
  });

  it('admits a signed-in Discord account that is in neither discord_links nor the roster', async () => {
    const p = await principalFor('900');
    expect(p).not.toBeNull();
    expect(p!.discordId).toBe('900');
    expect(p!.isGuildMember).toBe(false);
  });

  it('gives that account no rights beyond suggesting', async () => {
    const p = await principalFor('900');
    expect(p!.canPublish).toBe(false);
    expect(p!.canReview).toBe(false);
    expect(p!.canManageChroniclers).toBe(false);
    expect(p!.isExec).toBe(false);
    expect(p!.isChronicler).toBe(false);
  });

  it('lets a chronicler outside the guild publish and review', async () => {
    chroniclers.add('900');
    const p = await principalFor('900');
    expect(p!.isChronicler).toBe(true);
    expect(p!.canPublish).toBe(true);
    expect(p!.canReview).toBe(true);
    // Widening the trusted set stays with the guild.
    expect(p!.canManageChroniclers).toBe(false);
  });

  it('gives an exec the full set, and attributes them by in-game name', async () => {
    links.set('100', { uuid: 'uuid-1', ign: 'Thundderr', rank: 'Hydra' });
    roster.add('uuid-1');
    const p = await principalFor('100');
    expect(p!.name).toBe('Thundderr');
    expect(p!.isExec).toBe(true);
    expect(p!.isGuildMember).toBe(true);
    expect(p!.canPublish).toBe(true);
    expect(p!.canManageChroniclers).toBe(true);
  });

  it('lets a rank-and-file guild member suggest but not publish', async () => {
    links.set('200', { uuid: 'uuid-2', ign: 'Minnow', rank: 'Starfish' });
    roster.add('uuid-2');
    const p = await principalFor('200');
    expect(p!.isGuildMember).toBe(true);
    expect(p!.canPublish).toBe(false);
    expect(p!.canReview).toBe(false);
  });

  it('keeps someone who has left the guild able to suggest, without their old rank', async () => {
    links.set('100', { uuid: 'uuid-1', ign: 'Thundderr', rank: 'Hydra' });
    const p = await principalFor('100');
    expect(p).not.toBeNull();
    expect(p!.isExec).toBe(false);
    expect(p!.isGuildMember).toBe(false);
    expect(p!.canPublish).toBe(false);
  });

  it('keeps a departed member their chronicler rights, which guild rank never granted', async () => {
    chroniclers.add('100');
    const p = await principalFor('100');
    expect(p!.isChronicler).toBe(true);
    expect(p!.canPublish).toBe(true);
    expect(p!.isExec).toBe(false);
  });
});
