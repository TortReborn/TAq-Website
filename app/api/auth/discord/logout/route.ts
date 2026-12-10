import { NextRequest, NextResponse } from 'next/server';
import { clearExecSessionCookie } from '@/lib/exec-auth';
import { clearWikiSessionCookie } from '@/lib/wiki-auth';

/**
 * Signing out clears both cookies. Anyone signed in with Discord now holds a
 * wiki session, so clearing only the exec one would leave someone still able
 * to edit the Chronicle after pressing Log out.
 *
 * POST only: a GET handler would let any third-party page sign a member out
 * (an <img src>, a redirect). Callers use lib/logout-client.ts. A cross-site
 * form can still POST, so the request must also come from this site.
 */
export async function POST(request: NextRequest) {
  const fetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const crossSite = fetchSite
    ? fetchSite !== 'same-origin' && fetchSite !== 'none'
    : origin !== null && origin !== request.nextUrl.origin;
  if (crossSite) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const response = NextResponse.json({ success: true });
  clearExecSessionCookie(response);
  clearWikiSessionCookie(response);
  return response;
}
