import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('raid race export bounds the pending frames and saves a WebM', async ({ page }) => {
  const avatar = fileURLToPath(new URL('../public/images/guildimages/icontransparent.64.png', import.meta.url));
  const players = Array.from({ length: 12 }, (_, index) => ({ ign: `Fixture${index}`, uuid: null }));
  const raids = Array.from({ length: 12 }, (_, index) => ({
    id: index,
    raidType: 'TNA',
    completedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    participants: players.slice(index % 8, index % 8 + 4),
  }));

  await page.addInitScript(() => {
    localStorage.setItem('guild_raids_active_tab', 'Dashboard');
    localStorage.setItem('disableAnalytics', 'true');
    if (!window.VideoEncoder) return;
    const queueSizes: number[] = [];
    Object.assign(window, { queueSizes });
    const encode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (frame, options) {
      encode.call(this, frame, options);
      queueSizes.push(this.encodeQueueSize);
    };
  });

  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case '/api/auth/exec-session':
        return route.fulfill({
          json: {
            authenticated: true,
            user: { ign: 'Fixture', role: 'exec', rank: 'Hydra', discord_avatar: '/images/guildimages/icontransparent.64.png' },
          },
        });
      case '/api/exec/guild-raids/dashboard':
        return route.fulfill({
          json: { data: { totalRaids: raids.length, uniqueParticipants: players.length, mostActivePlayer: null,
            raidTypeDistribution: [], raidsOverTime: [], topPlayers: [], events: [] } },
        });
      case '/api/exec/guild-raids/race-data':
        return route.fulfill({ json: { raids } });
      default:
        return route.fulfill({ json: {} });
    }
  });
  await page.route('https://mc-heads.net/**', route => route.fulfill({
    path: avatar,
    contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*' },
  }));
  await page.route('**/_vercel/insights/script.js', route =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );

  await page.goto('/exec/guild-raids');
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  const downloadReady = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save as .webm' }).click();
  const download = await downloadReady;

  expect(download.suggestedFilename()).toMatch(/\.webm$/);
  expect((await stat((await download.path())!)).size).toBeGreaterThan(1024);
  const queueSizes = await page.evaluate(() => (window as Window & { queueSizes?: number[] }).queueSizes ?? []);
  if (queueSizes.length > 0) {
    expect(queueSizes.length).toBeGreaterThan(100);
    expect(Math.max(...queueSizes)).toBeLessThanOrEqual(8);
  }
});
