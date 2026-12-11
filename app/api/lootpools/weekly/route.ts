import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse, addRateLimitHeaders } from '@/lib/rate-limit';
import { shinyTrackersByItem, type WynnLootPool } from '@/lib/lootpool-chests';
import { buildWeeklyLoot, parseGambits, type Gambit, type WynnAspect } from '@/lib/lootpool-weekly';
import { GAMBIT_RESET_HOUR_UTC, nextDailyReset } from '@/lib/lootpool-reset';
import type { WynnItem } from '@/lib/wynn-item-tooltip';

export const dynamic = 'force-dynamic';

const WYNN_API = 'https://api.wynncraft.com/v3';
const WYNNVENTORY_API = 'https://wynnventory.com/api';
const CLASSES = ['archer', 'assassin', 'mage', 'shaman', 'warrior'];
const MYTHIC_TTL_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

let mythicCache: { items: WynnItem[]; expires: number } | null = null;

async function fetchJson(url: string, init: RequestInit & { next?: { revalidate: number } } = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { accept: 'application/json', ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} returned HTTP ${response.status}`);
  return response.json();
}

function asList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  return value && typeof value === 'object' ? Object.values(value) as T[] : [];
}

async function fetchMythics(): Promise<WynnItem[]> {
  if (mythicCache && mythicCache.expires > Date.now()) return mythicCache.items;
  const items = asList<WynnItem>(await fetchJson(`${WYNN_API}/item/search?fullResult`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tier: ['mythic'] }),
    cache: 'no-store',
  }));
  mythicCache = { items, expires: Date.now() + MYTHIC_TTL_MS };
  return items;
}

async function fetchAspects(): Promise<WynnAspect[]> {
  const lists = await Promise.all(CLASSES.map((className) =>
    fetchJson(`${WYNN_API}/aspects/${className}`, { next: { revalidate: 3600 } })
      .then((value) => asList<WynnAspect>(value))
      .catch(() => [] as WynnAspect[]),
  ));
  return lists.flat();
}

function fetchWynnventory(path: string): Promise<unknown> {
  return fetchJson(`${WYNNVENTORY_API}${path}`, {
    headers: { Authorization: `Api-Key ${process.env.WYNNVENTORY_API_KEY ?? ''}` },
    next: { revalidate: 300 },
  });
}

export async function GET(request: NextRequest) {
  const rateLimitCheck = checkRateLimit(request, 'lootruns');
  if (!rateLimitCheck.allowed) {
    return createRateLimitResponse(rateLimitCheck.resetTime);
  }
  incrementRateLimit(request, 'lootruns');

  const [pools, items, aspects, trackers, gambits] = await Promise.all([
    fetchJson(`${WYNN_API}/map/loot-pools?level=106`, { next: { revalidate: 120 } })
      .then((value) => {
        if (!Array.isArray(value)) throw new Error('Wynncraft loot pools returned an unexpected shape');
        return value as WynnLootPool[];
      })
      .catch((error: unknown) => error instanceof Error ? error : new Error(String(error))),
    fetchMythics().catch((error: unknown) => {
      console.warn('Failed to fetch mythic item details:', error);
      return [] as WynnItem[];
    }),
    fetchAspects(),
    fetchWynnventory('/lootpool/items')
      .then((rows) => shinyTrackersByItem({ data: rows }))
      .catch(() => ({})),
    fetchWynnventory('/raidpool/gambits/current')
      .then(parseGambits)
      .catch(() => [] as Gambit[]),
  ]);

  if (pools instanceof Error) {
    console.warn('Failed to fetch Wynncraft loot pools:', pools);
    const errorResponse = NextResponse.json(
      { error: "Couldn't reach the Wynncraft API for this week's loot. Try again in a minute." },
      { status: 503, headers: { 'Retry-After': '30' } },
    );
    return addRateLimitHeaders(errorResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  }

  const payload = buildWeeklyLoot(pools, {
    items,
    aspects,
    trackers,
    gambits,
    gambitResetsAt: nextDailyReset(GAMBIT_RESET_HOUR_UTC).getTime(),
  });

  const response = NextResponse.json(payload, {
    headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' },
  });
  return addRateLimitHeaders(response, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
}
