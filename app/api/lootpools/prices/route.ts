import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse, addRateLimitHeaders } from '@/lib/rate-limit';
import type { WynnLootPool } from '@/lib/lootpool-chests';
import { buildWeeklyLoot, pricedNames } from '@/lib/lootpool-weekly';
import { marketPrice, priceKey, WARD_SET, wardSetPrice, type MarketPrice } from '@/lib/wynnventory-prices';

export const dynamic = 'force-dynamic';

const POOLS_URL = 'https://api.wynncraft.com/v3/map/loot-pools?level=106';
const PRICE_URL = 'https://wynnventory.com/api/trademarket/item';
const CACHE_MS = 15 * 60 * 1000;
const FAILURE_CACHE_MS = 5 * 60 * 1000;
const CONCURRENCY = 6;
const TIMEOUT_MS = 8000;

const cache = new Map<string, { expires: number; value: Promise<MarketPrice | null> }>();

function loadPrice(name: string, shiny: boolean): Promise<MarketPrice | null> {
  const key = priceKey(name, shiny);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const value = fetch(`${PRICE_URL}/${encodeURIComponent(name)}/price${shiny ? '?shiny=true' : ''}`, {
    headers: { accept: 'application/json', Authorization: `Api-Key ${process.env.WYNNVENTORY_API_KEY ?? ''}` },
    next: { revalidate: 900 },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then(marketPrice)
    .catch(() => null);

  cache.set(key, { expires: Date.now() + CACHE_MS, value });
  value.then((price) => {
    if (!price) cache.set(key, { expires: Date.now() + FAILURE_CACHE_MS, value });
  });
  return value;
}

async function loadAll(requests: { name: string; shiny: boolean }[]) {
  const results: Record<string, MarketPrice | null> = {};
  let next = 0;
  const worker = async () => {
    while (next < requests.length) {
      const request = requests[next++];
      results[priceKey(request.name, request.shiny)] = await loadPrice(request.name, request.shiny);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

export async function GET(request: NextRequest) {
  const rateLimitCheck = checkRateLimit(request, 'lootruns');
  if (!rateLimitCheck.allowed) {
    return createRateLimitResponse(rateLimitCheck.resetTime);
  }
  incrementRateLimit(request, 'lootruns');

  const pools = await fetch(POOLS_URL, { next: { revalidate: 120 }, headers: { accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : []))
    .catch(() => []) as WynnLootPool[];

  const names = Array.isArray(pools) ? pricedNames(buildWeeklyLoot(pools, { gambitResetsAt: 0 })) : [];
  for (const ward of WARD_SET) {
    if (!names.some((entry) => entry.name === ward && !entry.shiny)) names.push({ name: ward, shiny: false });
  }

  const prices = await loadAll(names);
  const response = NextResponse.json(
    { prices, wardSet: wardSetPrice(prices) },
    { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600' } },
  );
  return addRateLimitHeaders(response, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
}
