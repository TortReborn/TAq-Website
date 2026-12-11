import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse, addRateLimitHeaders } from '@/lib/rate-limit';
import simpleDatabaseCache from '@/lib/db-cache-simple';
import { buildLootChests, shinyTrackersByItem, type WynnLootPool } from '@/lib/lootpool-chests';

export const dynamic = 'force-dynamic';

const WYNNCRAFT_LOOT_POOLS_URL = 'https://api.wynncraft.com/v3/map/loot-pools?level=106';

async function fetchWynncraftLootPools(): Promise<WynnLootPool[]> {
  const response = await fetch(WYNNCRAFT_LOOT_POOLS_URL, {
    next: { revalidate: 120 },
    headers: { accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Wynncraft loot pools returned HTTP ${response.status}`);
  }

  const pools: unknown = await response.json();
  if (!Array.isArray(pools)) {
    throw new Error('Wynncraft loot pools returned an unexpected shape');
  }
  return pools as WynnLootPool[];
}

export async function GET(request: NextRequest) {
  const rateLimitCheck = checkRateLimit(request, 'lootruns');
  if (!rateLimitCheck.allowed) {
    return createRateLimitResponse(rateLimitCheck.resetTime);
  }
  incrementRateLimit(request, 'lootruns');

  const clientIP = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';

  const [pools, cachedLootruns] = await Promise.all([
    fetchWynncraftLootPools().catch((error: unknown) => error instanceof Error ? error : new Error(String(error))),
    simpleDatabaseCache.getLootpoolData(clientIP).catch(() => null),
  ]);

  if (pools instanceof Error) {
    console.warn('Failed to fetch Wynncraft loot pools:', pools);
    const errorResponse = NextResponse.json(
      { error: "Couldn't reach the Wynncraft API for this week's loot. Try again in a minute." },
      { status: 503, headers: { 'Retry-After': '30' } },
    );
    return addRateLimitHeaders(errorResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  }

  const response = NextResponse.json(buildLootChests(pools, shinyTrackersByItem(cachedLootruns)), {
    headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' },
  });
  return addRateLimitHeaders(response, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
}
