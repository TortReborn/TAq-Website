import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('home renders without a splash when app scripts fail to load', async ({ page }) => {
  await page.route('**/_next/static/chunks/*.js', route => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('.site-splash')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'The Aquarium', exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Join Discord' })).toBeVisible();
});

test('the members grid defers offscreen avatar requests until scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  const ranks = ['Hydra', 'Narwhal', 'Dolphin', 'Sailfish', 'Hammerhead', 'Swordfish', 'Angler', 'Piranha', 'Manatee', 'Starfish'];
  const members = Array.from({ length: 148 }, (_, index) => ({
    username: `Fixture${index}`, uuid: String(index), discordRank: ranks[Math.floor(index / 15)],
    online: false, wars: 0, raids: 0, shells: 0, playtime: 0,
  }));
  await page.route('**/api/**', route => {
    const json = new URL(route.request().url()).pathname === '/api/members'
      ? { members, guild: { totalMembers: members.length, onlineMembers: 0 } }
      : { authenticated: false };
    return route.fulfill({ json });
  });
  const requested = new Set<string>();
  const avatar = new URL('../public/images/guildimages/icontransparent.64.png', import.meta.url);
  await page.route('https://mc-heads.net/avatar/**', route => {
    requested.add(new URL(route.request().url()).pathname);
    return route.fulfill({ path: fileURLToPath(avatar), contentType: 'image/png' });
  });
  await page.goto('/members', { waitUntil: 'domcontentloaded' });

  const last = page.locator('img[src$="/Fixture147/40"]');
  await expect(last).toBeAttached();
  await expect.poll(() => requested.size).toBeGreaterThan(0);
  expect(requested.size).toBeLessThan(members.length);
  expect(requested.has('/avatar/Fixture147/40')).toBe(false);

  await last.scrollIntoViewIfNeeded();
  await expect.poll(() => last.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  const card = page.locator('.card-inner').filter({ hasText: 'Fixture147' });
  await expect(card.getByRole('img', { name: 'Wars', exact: true })).toHaveCount(1);
  const rotation = () => card.evaluate(element =>
    new DOMMatrixReadOnly(getComputedStyle(element).transform).m11);
  await card.hover();
  await expect.poll(rotation).toBeCloseTo(-1, 4);
  await page.mouse.move(0, 0);
  await expect.poll(rotation).toBeCloseTo(1, 4);
});
