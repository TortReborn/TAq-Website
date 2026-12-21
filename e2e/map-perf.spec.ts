import { test, expect, type Page } from '@playwright/test';
import { captureConsole, waitForLiveTerritories } from './helpers';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { coordToPixel } from '../lib/utils';

const MAP_IMAGE_PATH = '/images/map/fruma_map.v3.webp';

const geometry: Record<string, { Location: { start: number[]; end: number[] } }> =
  JSON.parse(readFileSync(new URL('../public/territories_verbose.json', import.meta.url), 'utf8'));

const territories = Object.fromEntries(Object.entries(geometry).map(([name, territory]) => [
  name,
  {
    location: territory.Location,
    guild: { name: 'The Aquarium', prefix: 'TAq', uuid: '' },
    acquired: '2025-01-01T00:00:00.000Z',
  },
]));

async function stubMapData(page: Page) {
  await page.route(/\/api\/(territories|guild-colors\/cached|auth\/exec-session|wiki\/session)$/, route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/territories' ? territories :
      path === '/api/guild-colors/cached' ? { guildColors: { TAq: '#38a9cf' } } :
        { authenticated: false };
    return route.fulfill({ json });
  });
  await page.route('**/_vercel/insights/script.js', route =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.addInitScript(() => localStorage.setItem('map_history_tour_complete', 'true'));
}

async function skipWithoutWebGL2(page: Page) {
  const supported = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    const result = !!gl && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 6644;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return result;
  });
  test.skip(!supported, 'Requires hardware WebGL2 and a texture large enough for the native map.');
}

async function centerOnDetlas(page: Page) {
  const [left, top] = coordToPixel(territories.Detlas.location.start as [number, number]);
  const [right, bottom] = coordToPixel(territories.Detlas.location.end as [number, number]);
  const zoom = 0.6;
  const center = { x: 700, y: 380 };
  await page.addInitScript(({ zoom, position }) => {
    localStorage.setItem('map-scale', String(zoom));
    localStorage.setItem('map-position', JSON.stringify(position));
  }, { zoom, position: { x: center.x - (left + right) * zoom / 2, y: center.y - (top + bottom) * zoom / 2 } });
  return { center, zoom };
}

async function stubHistory(page: Page, names: string[], earliest: string, latest: string) {
  const bounds = { earliest, latest, gaps: [] };
  const snapshot = Object.fromEntries(names.map(name => [name, { g: 'Old', n: 'Recorded Guild' }]));
  await page.route('**/api/map-history/bounds?*', route => route.fulfill({ json: bounds }));
  await page.route('**/api/map-history/snapshot?**', route =>
    route.fulfill({ json: { timestamp: new URL(route.request().url()).searchParams.get('timestamp'), territories: snapshot } }),
  );
  await page.route('**/api/map-history/events?**', route => route.fulfill({
    json: {
      ...bounds,
      territories: names,
      guilds: ['Recorded Guild'],
      prefixes: ['Old'],
      initialState: names.map((_, index) => [index, 0]),
      events: [[Date.parse(latest) / 1000, 0, 0]],
    },
  }));
  await page.route('**/api/seasons', route => route.fulfill({ json: { seasons: [] } }));
}

test.describe('map page — performance budgets', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

  test('full-resolution map stays within its size budget', async ({ request }) => {
    const full = await request.get(MAP_IMAGE_PATH);
    expect(full.ok()).toBe(true);
    expect((await full.body()).length).toBeLessThan(6 * 1024 * 1024);
  });

  test('recent snipes load on demand and a drysnipe jumps to the exact capture', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2026-10-30T00:00:00.000Z', '2026-11-18T00:00:00.000Z');
    const capturedAt = '2026-11-18T00:01:23.456Z';
    let feedRequests = 0;
    await page.route('**/api/map-history/snipes', route => {
      feedRequests++;
      return route.fulfill({ json: { snipes: [
        { territory: 'Detlas', attacker: 'Recorded Guild', defender: 'Previous Guild', attackerPrefix: 'TAq', defenderPrefix: 'ESI', capturedAt, connectionsHeld: 5, connectionsTotal: 5 },
        { territory: 'Selchar', attacker: 'Other Guild', defender: 'Previous Guild', capturedAt: '2026-11-17T23:00:00.000Z', connectionsHeld: 2, connectionsTotal: 4 },
        { territory: 'Toxic Drip', attacker: 'Other Guild', defender: 'Previous Guild', capturedAt, connectionsHeld: 3, connectionsTotal: 3 },
      ] } });
    });
    await page.goto('/map?renderer=svg');
    await waitForLiveTerritories(page);
    const leaders = page.getByRole('tab', { name: 'Territory Leaders' });
    await expect(leaders).toHaveAttribute('aria-selected', 'true');
    expect(feedRequests).toBe(0);

    await page.getByRole('tab', { name: 'Recent Snipes' }).click();
    const snipes = page.getByRole('tabpanel', { name: 'Recent Snipes' });
    const drysnipe = snipes.getByRole('button', { name: /Detlas.*5\/5 conns.*Drysnipe/ });
    await expect(drysnipe).toBeVisible();
    await expect(drysnipe.getByText('Attacker: TAq', { exact: true })).toBeVisible();
    await expect(drysnipe.getByText('Defender: ESI', { exact: true })).toBeVisible();
    const otherSnipe = snipes.getByRole('button', { name: /Selchar.*2\/4 conns/ });
    const ignoredSnipe = snipes.getByRole('button', { name: /Toxic Drip/ });
    await expect(otherSnipe).toBeVisible();
    await expect(ignoredSnipe).toHaveCount(0);
    await snipes.getByRole('checkbox', { name: 'Drysnipe only' }).check();
    await expect(otherSnipe).toHaveCount(0);
    await expect(ignoredSnipe).toHaveCount(0);
    await drysnipe.click();

    await expect(page.getByTestId('history-controls-panel')).toBeVisible();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('history-slider-position'))).toBe(capturedAt);
    await expect(page.locator('[data-territory-name="Detlas"]')).toHaveAttribute('data-highlight', 'selected');
  });

  test('overview and zoom use the same full-resolution image and cull territory overlays', async ({ page }) => {
    await stubMapData(page);
    const console = captureConsole(page);
    const requests: string[] = [];
    page.on('request', req => requests.push(new URL(req.url()).pathname));

    await page.goto('/map?renderer=svg', { waitUntil: 'domcontentloaded' });
    const image = page.getByAltText('Wynncraft Map');
    await expect(image).toBeVisible();
    expect(await image.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    })).toEqual([4262, 6644]);
    await waitForLiveTerritories(page);
    await expect(page.getByRole('heading', { name: 'The Aquarium', exact: true })).toHaveCount(0);
    await expect(page.locator('svg[data-territory-layer]')).toHaveCount(1);
    expect(requests.filter(path => path === '/api/territories')).toHaveLength(1);
    const mapImages = () => requests.filter(path => path.startsWith('/images/map/') && !path.startsWith('/images/map/icons/'));
    expect(mapImages()).toEqual([MAP_IMAGE_PATH]);
    expect(requests).not.toContain('/api/guilds/list');
    expect(requests).not.toContain('/api/seasons');
    expect(requests).not.toContain('/api/map-history/bounds');

    const overlays = page.locator('[data-territory-name]');
    const overviewCount = await overlays.count();
    const zoomIn = page.getByTitle('Zoom In', { exact: true });
    for (let i = 0; i < 10; i++) await zoomIn.click();
    expect(mapImages()).toEqual([MAP_IMAGE_PATH]);
    await expect.poll(() => overlays.count()).toBeLessThan(overviewCount);
    await expect.poll(() => overlays.count()).toBeGreaterThan(0);

    const waitForTransform = () => page.evaluate(() => ({
      scale: localStorage.getItem('map-scale'),
      position: localStorage.getItem('map-position'),
    }));
    await expect.poll(async () => Number((await waitForTransform()).scale)).toBeGreaterThan(0.6);
    const saved = await waitForTransform();
    await page.reload();
    await expect(overlays.first()).toBeAttached();
    await expect(page.getByRole('heading', { name: 'The Aquarium', exact: true })).toHaveCount(0);
    await expect.poll(waitForTransform).toEqual(saved);
    const requestsAfterReload = mapImages();
    await page.mouse.move(350, 400);
    await page.mouse.down();
    await page.mouse.move(710, 440, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await waitForTransform()).position).not.toBe(saved.position);
    await page.getByTitle('Reset View', { exact: true }).click();
    await expect(overlays).toHaveCount(overviewCount);
    await expect(image).toHaveAttribute('src', MAP_IMAGE_PATH);
    expect(mapImages()).toEqual(requestsAfterReload);
    expect(console.errors).toEqual([]);
  });

  test('wheel zoom responds to delta size and eases around the pointer', async ({ page }) => {
    await stubMapData(page);
    await page.goto('/map?renderer=svg');
    await waitForLiveTerritories(page);
    const measureWheel = (deltaY: number, deltaMode = 0) => page.getByAltText('Wynncraft Map').evaluate(async (image, input) => {
      const camera = image.parentElement!;
      const container = camera.closest('.map-container')!;
      const rect = container.getBoundingClientRect();
      const before = new DOMMatrixReadOnly(camera.style.transform);
      const event = new WheelEvent('wheel', {
        ...input, clientX: rect.left + rect.width * 0.45, clientY: rect.top + rect.height * 0.4,
        bubbles: true, cancelable: true,
      });
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      container.dispatchEvent(event);
      const frames = new Set<number>();
      let after = before;
      const start = performance.now();
      do {
        await new Promise<number>(resolve => requestAnimationFrame(resolve));
        after = new DOMMatrixReadOnly(camera.style.transform);
        if (after.a !== before.a) frames.add(after.a);
      } while (performance.now() - start < 240);
      return {
        frameCount: frames.size,
        ratio: after.a / before.a,
        x: after.e + (x - before.e) * after.a / before.a,
        y: after.f + (y - before.f) * after.a / before.a,
        anchorX: x,
        anchorY: y,
      };
    }, { deltaY, deltaMode });

    const fine = await measureWheel(-2);
    expect(fine.ratio).toBeGreaterThan(1);
    expect(fine.ratio).toBeLessThan(1.01);
    const notch = await measureWheel(-100);
    expect(notch.ratio).toBeGreaterThan(1.1);
    expect(notch.frameCount).toBeGreaterThan(2);
    expect(notch.x).toBeCloseTo(notch.anchorX, 2);
    expect(notch.y).toBeCloseTo(notch.anchorY, 2);
    const reversed = await measureWheel(100);
    expect(reversed.ratio * notch.ratio).toBeCloseTo(1, 4);
    const lines = await measureWheel(-3, 1);
    const pixels = await measureWheel(-48);
    expect(lines.ratio).toBeCloseTo(pixels.ratio, 4);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reduced = await measureWheel(-100);
    expect(reduced.ratio).toBeCloseTo(notch.ratio, 4);
    expect(reduced.frameCount).toBe(1);
  });

  test('the Pixi map falls back when WebGL2 is unavailable', async ({ page }) => {
    await stubMapData(page);
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        return type === 'webgl2' ? null : Reflect.apply(getContext, this, [type, ...args]);
      };
    });
    await page.goto('/map');
    await expect(page.locator('[data-map-renderer="svg-fallback"]')).toBeAttached();
    await waitForLiveTerritories(page);
    await expect(page.getByAltText('Wynncraft Map')).toBeVisible();
  });

  test('the Pixi map retains its camera when falling back after context loss', async ({ page }) => {
    await skipWithoutWebGL2(page);
    await stubMapData(page);
    const { center, zoom } = await centerOnDetlas(page);
    await page.goto('/map');
    const canvas = page.locator('[data-map-renderer="pixi"] canvas');
    await expect(canvas).toBeVisible();
    await expect(page.locator('svg[data-territory-layer]')).toHaveCount(0);
    await canvas.hover({ position: center });
    await expect(page.getByText('Detlas', { exact: true }).first()).toBeVisible();
    await canvas.click({ position: center });
    const close = page.getByRole('button', { name: 'Close territory inspection' });
    await expect(close).toBeVisible();
    await close.click();

    await canvas.hover({ position: center });
    await page.mouse.wheel(0, -180);
    const scale = () => page.evaluate(() => Number(localStorage.getItem('map-scale')));
    await expect.poll(scale).toBeGreaterThan(zoom);
    const saved = await scale();
    await canvas.evaluate((el: HTMLCanvasElement) => {
      const gl = el.getContext('webgl2');
      const lose = gl?.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      else el.dispatchEvent(new Event('webglcontextlost'));
    });

    await expect(page.locator('[data-map-renderer="svg-fallback"]')).toBeAttached();
    await expect(page.locator('svg[data-territory-layer]')).toBeVisible();
    await expect.poll(() => page.getByAltText('Wynncraft Map').evaluate(img =>
      new DOMMatrixReadOnly(img.parentElement!.style.transform).a,
    )).toBeCloseTo(saved, 5);
  });

  test('Resources, Land View and History share the default Pixi canvas', async ({ page }) => {
    await skipWithoutWebGL2(page);
    await stubMapData(page);
    await page.route('**/api/territories', route => route.fulfill({ json: { Detlas: territories.Detlas } }));
    await stubHistory(page, ['Detlas'], '2026-10-30T00:00:00.000Z', '2026-11-18T00:00:00.000Z');
    const { center } = await centerOnDetlas(page);
    await page.goto('/map');
    const canvas = page.locator('[data-map-renderer="pixi"] canvas');
    await expect(canvas).toBeVisible();
    await canvas.hover({ position: center });
    await expect(page.getByText('Detlas', { exact: true }).first()).toBeVisible();
    const bounds = (await canvas.boundingBox())!;
    const clip = { x: Math.floor(bounds.x + center.x - 26), y: Math.floor(bounds.y + center.y - 20), width: 4, height: 4 };
    await canvas.evaluate(el => { (el as HTMLCanvasElement).dataset.initialCanvas = 'true'; });
    await page.getByTitle('Map Settings').click();
    const before = await page.screenshot({ clip });
    await page.getByText('Resources', { exact: true }).locator('..').getByRole('button').click();
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
    await expect(canvas).toHaveAttribute('data-initial-canvas', 'true');

    await page.getByText('Land View', { exact: true }).locator('..').getByRole('button').click();
    await canvas.hover({ position: center });
    await expect(page.getByText(/^Land:/)).toBeVisible();
    await expect(canvas).toHaveAttribute('data-initial-canvas', 'true');
    await expect(page.locator('.land-polygon')).toHaveCount(0);

    await page.getByTestId('map-mode-history').click();
    await expect(page.getByTestId('history-controls-panel')).toBeVisible();
    await canvas.hover({ position: center });
    await expect(page.getByText('Recorded Guild [Old]', { exact: true }).first()).toBeVisible();
    await expect(canvas).toHaveAttribute('data-initial-canvas', 'true');
    await expect(page.locator('svg[data-territory-layer]')).toHaveCount(0);
  });

  test('direct history renders recorded owners without fetching live ownership', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, Object.keys(territories), '2026-10-30T00:00:00.000Z', '2026-11-18T00:00:00.000Z');

    const requests: string[] = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.goto('/map/history?renderer=svg', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('history-controls-panel')).toBeVisible();
    await expect(page.locator('[data-territory-name]').first()).toBeAttached();
    await expect(page.getByRole('heading', { name: 'The Aquarium', exact: true })).toHaveCount(0);
    expect(requests).toContain('/api/map-history/bounds');
    expect(requests).not.toContain('/api/territories');
  });

  for (const renderer of ['pixi', 'svg']) {
    test(`territory inspection, production and highlights work with ${renderer}`, async ({ page }) => {
      if (renderer === 'pixi') await skipWithoutWebGL2(page);
      await stubMapData(page);
      await page.clock.setFixedTime(new Date('2026-11-18T00:00:00Z'));
      await page.addInitScript(theme => localStorage.setItem('theme', theme), renderer === 'pixi' ? 'dark' : 'light');
      await page.route('**/api/territories', route => route.fulfill({ json: {
        Detlas: {
          ...territories.Detlas, acquired: '2026-11-17T23:15:28Z', hq: true, treasury: 'HIGH', defences: 'VERY_HIGH',
          resources: [
            { type: 'EMERALD', baseGeneration: 18000, generation: 21600, stored: 0, limit: 5000 },
            { type: 'ORE', baseGeneration: 3600, generation: 0, stored: 0, limit: 5000 },
          ],
        },
      } }));
      await stubHistory(page, ['Detlas'], '2026-10-30T00:00:00.000Z', '2026-11-18T00:00:00.000Z');
      const { center } = await centerOnDetlas(page);
      await page.goto(`/map?renderer=${renderer}`);

      const map = page.locator('.map-container');
      const tile = page.locator('[data-territory-name="Detlas"]');
      if (renderer === 'pixi') {
        await expect(page.locator('[data-map-renderer="pixi"] canvas')).toBeVisible();
        await expect(map.getByText(/^The Aquarium \[/)).toBeVisible();
      } else {
        await expect(tile.locator('[data-hq-icon]')).toBeVisible();
        const timer = tile.getByText('44m32s', { exact: true });
        await expect(timer).toBeVisible();
        await expect(timer).toHaveAttribute('fill', '#e57373');
        await expect(tile.locator('[data-production-icon="emerald"]')).toBeVisible();
      }
      const box = (await map.boundingBox())!;
      const position = { x: box.x + center.x, y: box.y + center.y };
      if (renderer === 'pixi') {
        const timerClip = { x: position.x - 35, y: position.y, width: 70, height: 35 };
        await expect.poll(async () => {
          const pixels = await sharp(await page.screenshot({ clip: timerClip })).removeAlpha().raw().toBuffer();
          let timerPixels = 0;
          for (let i = 0; i < pixels.length; i += 3) {
            if (Math.abs(pixels[i] - 229) < 30 && Math.abs(pixels[i + 1] - 115) < 20 &&
                Math.abs(pixels[i + 2] - 115) < 20) timerPixels++;
          }
          return timerPixels;
        }).toBeGreaterThan(10);
      }
      const clip = { x: position.x - 18, y: position.y + 12, width: 4, height: 4 };
      const withoutHighlight = await page.screenshot({ clip });
      await page.mouse.move(position.x, position.y);
      const tooltip = page.getByRole('tooltip');
      await expect(tooltip).toContainText('Detlas');
      await expect(tooltip.getByRole('row', { name: /emeralds.*18,000.*21,600/i })).toBeVisible();
      await expect(tooltip.getByRole('rowheader', { name: 'emeralds' })).toHaveCSS('color', 'rgb(85, 255, 85)');
      await expect(tooltip.getByRole('rowheader', { name: 'ore' })).toHaveCount(0);
      await expect(tooltip).toContainText('Treasury High');
      await expect(tooltip.getByText('High', { exact: true })).toHaveCSS('color', 'rgb(255, 85, 85)');
      await expect(tooltip).toContainText('Defense Very High');
      await expect(tooltip.getByText('Very High', { exact: true })).toHaveCSS('color', 'rgb(170, 0, 0)');
      if (renderer === 'svg') await expect(tile).toHaveAttribute('data-highlight', 'hover');
      await expect.poll(async () => (await page.screenshot({ clip })).equals(withoutHighlight)).toBe(false);

      await page.getByTestId('map-mode-history').click();
      await expect(page.getByTestId('history-controls-panel')).toBeVisible();
      await page.mouse.move(position.x, position.y);
      await expect(tooltip).toContainText('Recorded Guild');
      await expect(tooltip).toContainText('Map base /hr');
      await expect(tooltip).toContainText('Treasury Unavailable');
      await expect(tooltip).toContainText('Defense Unavailable');
      const hoverHighlight = await page.screenshot({ clip });
      await page.mouse.click(position.x, position.y);
      const inspection = page.getByRole('region', { name: 'Territory inspection' });
      await expect(inspection).toContainText('Recorded Guild');
      await expect(tooltip).toContainText('Recorded Guild');
      await expect(inspection).toContainText('18,000');
      await expect(inspection).not.toContainText('21,600');
      if (renderer === 'svg') await expect(tile).toHaveAttribute('data-highlight', 'selected');
      await expect.poll(async () => (await page.screenshot({ clip })).equals(hoverHighlight)).toBe(false);
      await inspection.getByRole('button', { name: 'Close territory inspection' }).click();
      await expect(inspection).toHaveCount(0);
    });
  }

  test('territory search centers and selects only territories in the displayed frame', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Ragni'], '2026-10-30T00:00:00.000Z', '2026-11-18T00:00:00.000Z');
    await page.goto('/map?renderer=svg');
    const search = page.getByRole('combobox', { name: 'Find territory' });
    await waitForLiveTerritories(page);
    await search.fill('detlas');
    await expect(page.getByRole('option', { name: 'Detlas', exact: true })).toBeVisible();
    await page.mouse.click(100, 400);
    await expect(search).not.toBeFocused();
    await expect(search).toHaveAttribute('aria-expanded', 'false');
    await search.focus();
    await search.press('Enter');
    const inspection = page.getByRole('region', { name: 'Territory inspection' });
    await expect(inspection).toContainText('Detlas');
    await expect(page.locator('[data-territory-name="Detlas"]')).toHaveAttribute('data-highlight', 'selected');

    await page.getByTestId('map-mode-history').click();
    await expect(page.getByText(/^Recorded Guild \[/)).toBeVisible();
    await search.fill('detlas');
    await expect(page.getByText('No matching territories')).toBeVisible();
    await search.fill('ragni');
    await page.getByRole('option', { name: 'Ragni', exact: true }).click();
    await expect(inspection).toContainText('Ragni');
    await expect(inspection).toContainText('Recorded Guild');
  });

  test('History defaults to the last 24 hours and offers wider ranges', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2024-01-01T00:00:00.000Z', '2026-11-18T12:15:00.000Z');
    await page.goto('/map/history?renderer=svg');
    const range = page.getByRole('combobox', { name: 'History range' });
    const track = page.locator('[data-timeline-track]');
    await expect(range).toHaveValue('24h');
    await expect(track).toHaveAttribute('data-range-start', '2026-11-17T12:15:00.000Z');
    await expect(track).toHaveAttribute('data-range-end', '2026-11-18T12:15:00.000Z');
    await range.selectOption('7d');
    await expect(track).toHaveAttribute('data-range-start', '2026-11-11T12:15:00.000Z');
    await range.selectOption('all');
    await expect(track).toHaveAttribute('data-range-start', '2024-01-01T00:00:00.000Z');
  });

  test('choosing a date or time updates History immediately in both orientations', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2024-01-01T00:00:00.000Z', '2026-11-18T12:15:00.000Z');
    await page.goto('/map/history?renderer=svg');
    const date = page.getByLabel('History date', { exact: true });
    const time = page.getByLabel('History time', { exact: true });
    const track = page.locator('[data-timeline-track]');
    const cursor = () => page.evaluate(() => sessionStorage.getItem('history-slider-position'));
    const localDate = (input: string) => page.evaluate(value => {
      const current = new Date(sessionStorage.getItem('history-slider-position')!);
      const hours = String(current.getHours()).padStart(2, '0');
      const minutes = String(current.getMinutes()).padStart(2, '0');
      return new Date(`${value}T${hours}:${minutes}`).toISOString();
    }, input);

    await expect(date).toBeVisible();
    const first = await localDate('2026-07-14');
    await date.fill('2026-07-14');
    await expect.poll(cursor).toBe(first);
    const start = Date.parse((await track.getAttribute('data-range-start'))!);
    const end = Date.parse((await track.getAttribute('data-range-end'))!);
    expect(Date.parse(first)).toBeGreaterThanOrEqual(start);
    expect(Date.parse(first)).toBeLessThanOrEqual(end);

    await page.getByTitle('Switch to vertical slider').click();
    await expect(date).toHaveValue('2026-07-14');
    const second = await localDate('2025-03-20');
    await date.fill('2025-03-20');
    await expect.poll(cursor).toBe(second);
    await time.fill('08:30');
    const changedTime = await page.evaluate(() => new Date('2025-03-20T08:30').toISOString());
    await expect.poll(cursor).toBe(changedTime);
    await page.getByTitle('Switch to horizontal slider').click();
    await expect(date).toHaveValue('2025-03-20');
    await expect(time).toHaveValue('08:30');
  });

  test('History warms the range on focus and shows owners while metadata is pending', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2023-01-01T00:00:00.000Z', '2026-09-10T12:15:00.000Z');
    let releaseMetadata!: () => void;
    const metadata = new Promise<void>(resolve => { releaseMetadata = resolve; });
    await page.route('**/api/map-history/bounds?part=metadata', async route => {
      await metadata;
      await route.fulfill({ json: { gaps: [], initialOwners: [] } });
    });
    const rangeRequests: string[] = [];
    const cellRequests: string[] = [];
    page.on('request', request => {
      if (request.url().includes('part=range')) rangeRequests.push(request.url());
      if (request.url().includes('/api/map-history/events?')) cellRequests.push(request.url());
    });
    try {
      await page.goto('/map?renderer=svg');
      const history = page.getByTestId('map-mode-history');
      await history.focus();
      await expect.poll(() => rangeRequests.length).toBe(1);
      expect(cellRequests).toHaveLength(0);
      await history.press('Enter');
      await expect(page.getByTestId('history-controls-panel')).toBeVisible();
      await expect(page.getByText(/^Recorded Guild \[/)).toBeVisible();
      await expect.poll(() => cellRequests.length).toBe(1);
    } finally {
      releaseMetadata();
    }
    await page.waitForTimeout(350);
    expect(rangeRequests).toHaveLength(1);
    expect(cellRequests).toHaveLength(1);
  });

  test('an out-of-range history link starts its snapshot alongside bounds and shows only the valid fallback', async ({ page }) => {
    await stubMapData(page);
    const earliest = '2024-01-01T00:00:00.000Z';
    const latest = '2026-09-10T12:15:00.000Z';
    const rejected = '2026-09-11T12:00:00.000Z';
    await stubHistory(page, ['Detlas'], earliest, latest);
    let releaseRange!: () => void;
    const range = new Promise<void>(resolve => { releaseRange = resolve; });
    await page.route('**/api/map-history/bounds?part=range', async route => {
      await range;
      await route.fulfill({ json: { earliest, latest } });
    });
    await page.route('**/api/map-history/snapshot?**', route => {
      const timestamp = new URL(route.request().url()).searchParams.get('timestamp');
      const n = timestamp === rejected ? 'Rejected Owner' : 'Fallback Owner';
      return route.fulfill({ json: { timestamp, territories: { Detlas: { g: 'Old', n } } } });
    });
    try {
      const started = page.waitForResponse(response => response.url().includes('/snapshot?') &&
        new URL(response.url()).searchParams.get('timestamp') === rejected);
      await page.goto('/map/history?renderer=svg&t=2026-09-11', { waitUntil: 'domcontentloaded' });
      await started;
      await expect(page.getByText(/^Rejected Owner \[/)).toHaveCount(0);
      await expect(page.getByTestId('history-controls-panel')).toHaveCount(0);
    } finally {
      releaseRange();
    }
    await expect(page.getByText(/^Fallback Owner \[/)).toBeVisible();
    await expect(page.getByText(/^Rejected Owner \[/)).toHaveCount(0);
  });

  test('seeks to an unloaded cell share one request and never show the prior owner as current', async ({ page }) => {
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2025-01-01T00:00:00.000Z', '2026-09-10T12:15:00.000Z');
    let releaseCell!: () => void;
    const blocked = new Promise<void>(resolve => { releaseCell = resolve; });
    let oldCellRequests = 0;
    await page.route('**/api/map-history/events?**', async route => {
      const params = new URL(route.request().url()).searchParams;
      if (Date.parse(params.get('start')!) < Date.UTC(2026, 0, 1)) {
        oldCellRequests++;
        await blocked;
        await route.fulfill({ json: {
          earliest: params.get('start'), latest: params.get('end'), territories: ['Detlas'],
          guilds: ['Earlier Guild'], prefixes: ['Ear'], initialState: [[0, 0]], events: [],
        } });
      } else {
        await route.fallback();
      }
    });
    try {
      await page.goto('/map/history?renderer=svg');
      await expect(page.getByText(/^Recorded Guild \[/)).toBeVisible();
      await page.getByRole('combobox', { name: 'History range' }).selectOption('all');
      const track = page.locator('[data-timeline-track]');
      const box = (await track.boundingBox())!;
      for (const fraction of [0.26, 0.27, 0.28]) {
        await track.click({ position: { x: 12 + fraction * (box.width - 24), y: box.height / 2 } });
      }
      await expect.poll(() => oldCellRequests).toBe(1);
      await expect(page.getByText(/^Recorded Guild \[/)).toHaveCount(0);
    } finally {
      releaseCell();
    }
    await expect(page.getByText(/^Earlier Guild \[/)).toBeVisible();
    expect(oldCellRequests).toBe(1);
  });

  test('playback waits at a canonical boundary until the next cell is ready', async ({ page }) => {
    await stubMapData(page);
    const before = '2025-05-23T23:59:00.000Z';
    const boundary = '2025-05-24T00:00:00.000Z';
    await stubHistory(page, ['Detlas'], '2025-05-01T00:00:00.000Z', '2025-07-01T00:00:00.000Z');
    await page.addInitScript(value => sessionStorage.setItem('history-slider-position', value), before);
    let releaseCell!: () => void;
    const pending = new Promise<void>(resolve => { releaseCell = resolve; });
    await page.route('**/api/map-history/events?**', async route => {
      const params = new URL(route.request().url()).searchParams;
      const next = params.get('start') === boundary;
      if (next) await pending;
      await route.fulfill({ json: {
        earliest: params.get('start'), latest: params.get('end'), territories: ['Detlas'],
        guilds: [next ? 'Next Guild' : 'Recorded Guild'], prefixes: ['Old'],
        initialState: [[0, 0]], events: [],
      } });
    });
    try {
      const nextRequest = page.waitForRequest(request => new URL(request.url()).searchParams.get('start') === boundary);
      await page.goto('/map/history?renderer=svg');
      await expect(page.getByText(/^Recorded Guild \[/)).toBeVisible();
      await page.getByTestId('playback-play').click();
      await nextRequest;
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => sessionStorage.getItem('history-slider-position'))).toBe(before);
      await expect(page.getByText(/^Recorded Guild \[/)).toBeVisible();
    } finally {
      releaseCell();
    }
    await expect(page.getByText(/^Next Guild \[/)).toBeVisible();
  });

  test('the Pixi history canvas draws archived terrain and switches to the correct route era', async ({ page }) => {
    await skipWithoutWebGL2(page);
    await stubMapData(page);
    await stubHistory(page, ['Detlas'], '2021-01-19T00:00:00.000Z', '2021-01-22T00:00:00.000Z');
    const [x, y] = coordToPixel([-695, -6306]);
    await page.addInitScript(position => {
      localStorage.setItem('map-scale', '0.5');
      localStorage.setItem('map-position', JSON.stringify(position));
    }, { x: 700 - x / 2, y: 380 - y / 2 });
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/images/map/old-realm-of-light.v1.webp', async route => {
      await blocked;
      await route.continue();
    });
    const requested: string[] = [];
    page.on('request', request => requested.push(new URL(request.url()).pathname));

    let clip: { x: number; y: number; width: number; height: number };
    let before: Buffer;
    const canvas = page.locator('[data-map-renderer="pixi"] canvas');
    try {
      await page.goto('/map/history?t=2021-01-19', { waitUntil: 'domcontentloaded' });
      await expect(canvas).toBeVisible();
      await expect(page.getByTestId('history-controls-panel')).toBeVisible();
      await expect.poll(() => requested).toContain('/images/map/old-realm-of-light.v1.webp');
      const bounds = (await canvas.boundingBox())!;
      clip = { x: Math.floor(bounds.x + 684), y: Math.floor(bounds.y + 364), width: 32, height: 32 };
      before = await page.screenshot({ clip });
    } finally {
      release();
    }
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
    expect(requested.some(path => path.startsWith('/trade-routes/'))).toBe(false);
    await page.getByRole('button', { name: /^Jump to end/ }).click();
    await expect.poll(() => requested).toContain('/trade-routes/2021-01.json');
    await expect(canvas).toBeVisible();
  });

  test('slow territory data does not hold the branded loading screen', async ({ page }) => {
    await stubMapData(page);
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/territories', async route => {
      await blocked;
      await route.fallback();
    });

    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/map?renderer=svg', { waitUntil: 'domcontentloaded' });
      await expect(page.getByAltText('Wynncraft Map')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'The Aquarium', exact: true })).toHaveCount(0);
      await expect(page.getByTitle('Reset View')).toBeEnabled();
      await expect(page.locator('[data-territory-name]')).toHaveCount(0);
    } finally {
      release();
    }
    await waitForLiveTerritories(page);
  });
});
