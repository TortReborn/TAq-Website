import { describe, expect, it } from 'vitest';
import { discordAvatarUrl } from './discord-avatar';

describe('discordAvatarUrl', () => {
  it('keeps the full URL a site sign-in stores', () => {
    const url = 'https://cdn.discordapp.com/avatars/1/abc.png';
    expect(discordAvatarUrl({ discord_id: '1', discord_avatar: url })).toBe(url);
  });

  it('builds the URL from the hash in a bot link', () => {
    expect(discordAvatarUrl({ discord_id: '1', discord_avatar: 'abc' })).toBe('https://cdn.discordapp.com/avatars/1/abc.png?size=64');
  });

  it('falls back to the default avatar', () => {
    expect(discordAvatarUrl({ discord_id: '1', discord_avatar: '' })).toBe('https://cdn.discordapp.com/embed/avatars/0.png');
    expect(discordAvatarUrl(null)).toBe('https://cdn.discordapp.com/embed/avatars/0.png');
  });
});
