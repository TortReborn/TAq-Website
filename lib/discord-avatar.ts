/**
 * A Discord avatar's image URL. Signing in on the site stores the full URL,
 * while the bot's application links carry only the avatar hash.
 */
export function discordAvatarUrl(user: { discord_id: string; discord_avatar: string } | null): string {
  if (!user?.discord_avatar) return 'https://cdn.discordapp.com/embed/avatars/0.png';
  if (user.discord_avatar.startsWith('http')) return user.discord_avatar;
  return `https://cdn.discordapp.com/avatars/${user.discord_id}/${user.discord_avatar}.png?size=64`;
}
