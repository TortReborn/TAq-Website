import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookies, isCrossSite, readSession, revokeAllSessions } from '@/lib/web-session';

/** Sign the account out of every browser, this one included. */
export async function POST(request: NextRequest) {
  if (isCrossSite(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const session = await readSession(request);
    if (!session) return NextResponse.json({ error: 'You are not signed in.' }, { status: 401 });
    await revokeAllSessions(session.account.discord_id);
  } catch (error) {
    console.error('[logout-everywhere] failed:', error);
    return NextResponse.json({ error: 'Could not log you out everywhere. Try again.' }, { status: 503 });
  }

  const response = NextResponse.json({ success: true });
  clearSessionCookies(response);
  return response;
}
