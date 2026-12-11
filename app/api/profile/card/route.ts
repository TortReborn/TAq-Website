import { NextRequest, NextResponse } from 'next/server';
import { requireGuildSession } from '@/lib/exec-auth';
import { createRateLimitResponse } from '@/lib/rate-limit';
import { consumeSharedRateLimit } from '@/lib/shared-rate-limit';

export const dynamic = 'force-dynamic';

const WAKE_RETRY_DELAY_MS = 1000;
// Tort-API has two render slots shared by everyone; this keeps one member
// from filling its queue.
const CARDS_PER_MINUTE = 10;

export async function GET(request: NextRequest) {
  const session = await requireGuildSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const limit = await consumeSharedRateLimit('profile-card', `discord:${session.discord_id}`, CARDS_PER_MINUTE);
  if (!limit.allowed) {
    return createRateLimitResponse(limit.resetTime, CARDS_PER_MINUTE);
  }

  const serviceUrl = process.env.TORT_API_URL?.replace(/\/$/, '');
  const serviceToken = process.env.TORT_API_TOKEN;
  if (!serviceUrl || !serviceToken) {
    console.error('Tort-API is not configured');
    return NextResponse.json({ error: 'Profile card unavailable' }, { status: 503 });
  }

  const rawDays = Number.parseInt(request.nextUrl.searchParams.get('days') ?? '7', 10);
  const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(3650, rawDays)) : 7;

  try {
    const requestCard = () => fetch(`${serviceUrl}/v1/cards/profile`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceToken}`,
        'Content-Type': 'application/json',
        'X-Request-ID': request.headers.get('x-vercel-id') ?? crypto.randomUUID(),
      },
      body: JSON.stringify({ player: session.uuid, days }),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });

    let response = await requestCard();
    // Tort-API sleeps when idle, and the request that wakes it may get a 502.
    if (response.status === 502) {
      await new Promise((resolve) => setTimeout(resolve, WAKE_RETRY_DELAY_MS));
      response = await requestCard();
    }

    if (!response.ok) {
      console.error('Tort-API profile render failed:', response.status);
      return NextResponse.json(
        { error: response.status === 404 ? 'Player not found' : 'Profile card unavailable' },
        { status: response.status === 404 ? 404 : 503 },
      );
    }

    return new NextResponse(await response.arrayBuffer(), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `inline; filename="profile_${session.ign}.png"`,
      },
    });
  } catch (error) {
    console.error('Tort-API profile request failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ error: 'Profile card unavailable' }, { status: 503 });
  }
}
