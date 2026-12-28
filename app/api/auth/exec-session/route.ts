import { NextRequest, NextResponse } from 'next/server';
import { memberCheckFromLookup } from '@/lib/exec-auth';
import { keepSessionAlive, readSession } from '@/lib/web-session';

export const dynamic = 'force-dynamic';

/**
 * Every page asks this on load. Signed out is a 200 with authenticated: false,
 * so anonymous views don't log console errors. "Couldn't check" is a 503, which
 * the client retries and never treats as signed out.
 */
export async function GET(request: NextRequest) {
  let session;
  try {
    session = await readSession(request);
  } catch (error) {
    console.error('[exec-session] could not check the session:', error);
    return NextResponse.json({ error: 'Could not check your login.' }, { status: 503 });
  }
  if (!session) return NextResponse.json({ authenticated: false });

  // Someone outside the guild keeps their session: the Chronicle is open to
  // them, and rejoining restores the rest.
  const check = memberCheckFromLookup(session.account.discord_id, session.member);
  const response = check.ok
    ? NextResponse.json({
        authenticated: true,
        user: { ...session.account, uuid: check.uuid, ign: check.ign, rank: check.rank, role: check.role },
      })
    : NextResponse.json({ authenticated: false, reason: check.reason });
  await keepSessionAlive(request, response, session);
  return response;
}
