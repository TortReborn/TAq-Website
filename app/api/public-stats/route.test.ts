import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: () => ({ query }) }));

const request = () => new NextRequest('http://localhost/api/public-stats');
const wynnProfile = { level: 105, wars: 120, raids: 80, territories: 5 };

function responseFor(url: string) {
  return Response.json(url.includes('/prefix/') ? wynnProfile : { 2: { prefix: 'TAq' } });
}

beforeEach(() => {
  vi.resetModules();
  query.mockReset().mockResolvedValue({ rows: [] });
});

afterEach(() => vi.unstubAllGlobals());

it('shares the four upstream requests between simultaneous cold visitors', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const fetch = vi.fn(async (url: string) => {
    await gate;
    return responseFor(url);
  });
  vi.stubGlobal('fetch', fetch);

  const { GET } = await import('./route');
  const pending = Array.from({ length: 8 }, () => GET(request()));
  release();
  const responses = await Promise.all(pending);
  expect(fetch).toHaveBeenCalledTimes(4);
  const expected = {
    guild: { ...wynnProfile, levelPlacement: 2, warsPlacement: 2, raidsPlacement: 2 },
    hqSnipes: { season: 1, count: 0 },
  };
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
  }
  expect(await (await GET(request())).json()).toEqual(expected);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('retries later when any upstream lookup failed', async () => {
  let failed = false;
  const fetch = vi.fn(async (url: string) => {
    if (!failed && url.endsWith('/guildWars')) {
      failed = true;
      return new Response(null, { status: 503 });
    }
    return responseFor(url);
  });
  vi.stubGlobal('fetch', fetch);

  const { GET } = await import('./route');
  expect((await (await GET(request())).json()).guild.warsPlacement).toBeNull();
  expect((await (await GET(request())).json()).guild.warsPlacement).toBe(2);
  expect(fetch).toHaveBeenCalledTimes(8);
});
