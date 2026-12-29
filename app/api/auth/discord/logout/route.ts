import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookies, isCrossSite, revokeSession } from '@/lib/web-session';

/**
 * POST only: a GET handler would let any third-party page sign a member out
 * (an <img src>, a redirect). Callers use lib/logout-client.ts. A cross-site
 * form can still POST, so the request must also come from this site.
 */
export async function POST(request: NextRequest) {
  if (isCrossSite(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  // This browser is signed out even if the database can't be reached.
  await revokeSession(request).catch(error => console.error('[logout] session not revoked:', error));
  const response = NextResponse.json({ success: true });
  clearSessionCookies(response);
  return response;
}
