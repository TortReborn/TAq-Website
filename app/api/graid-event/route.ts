import { NextRequest, NextResponse } from 'next/server';
import { fetchCurrentOrLatestEvent } from '@/lib/graid';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse, addRateLimitHeaders } from '@/lib/rate-limit';
import { requireGuildSession } from '@/lib/exec-auth';
import type { Row } from '@/lib/graid';

function highestPayout(rows: Row[], isLegacy: boolean): number {
  if (rows.length === 0) return 0;
  return Math.max(...rows.map(r => (isLegacy ? r.payout : r.payoutLe)));
}

function totalPayout(rows: Row[], isLegacy: boolean): number {
  return rows
    .filter(r => r.meetsMin)
    .reduce((sum, r) => sum + (isLegacy ? r.payout : r.payoutLe), 0);
}

export async function GET(request: NextRequest) {
  // Check rate limit
  const rateLimitCheck = checkRateLimit(request, 'graid-event');

  if (!rateLimitCheck.allowed) {
    return createRateLimitResponse(rateLimitCheck.resetTime);
  }

  // Increment rate limit counter
  incrementRateLimit(request, 'graid-event');

  try {
    const summaryOnly = request.nextUrl.searchParams.get('summary') === '1';
    const [{ event, rows }, session] = await Promise.all([
      fetchCurrentOrLatestEvent(!summaryOnly),
      summaryOnly ? null : requireGuildSession(request),
    ]);
    const isFallback = event !== null && event.active !== true;
    const authorized = !!session;
    const jsonResponse = summaryOnly
      ? NextResponse.json({ event, isFallback })
      : NextResponse.json({
          event: event ?? undefined,
          rows: authorized ? rows : [],
          isFallback,
          authorized,
          highestPayout: authorized ? undefined : highestPayout(rows, event?.rewardMode === 'legacy'),
          totalPayout: authorized ? undefined : totalPayout(rows, event?.rewardMode === 'legacy'),
        });

    return addRateLimitHeaders(jsonResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  } catch (error) {
    console.error('Error fetching graid event data:', error);
    const errorResponse = NextResponse.json(
      { error: 'Failed to fetch event data' },
      { status: 500 }
    );
    return addRateLimitHeaders(errorResponse, rateLimitCheck.remainingRequests, rateLimitCheck.resetTime);
  }
}
