import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, incrementRateLimit, createRateLimitResponse } from './lib/rate-limit';

// Login checks have their own budget, so a busy page can't use it up.
const SESSION_PATHS = ['/api/auth/exec-session', '/api/wiki/session'];

export function proxy(request: NextRequest) {
  // Only apply rate limiting to API routes
  if (request.nextUrl.pathname.startsWith('/api/')) {
    // Analytics flushes every 15s from every open tab, so it stays out of the
    // global budget; the route enforces its own per-client bucket instead.
    if (request.nextUrl.pathname === '/api/analytics/track') {
      return NextResponse.next();
    }
    // Global rate limiting check (this runs before the specific endpoint rate limiting)
    const bucket = SESSION_PATHS.includes(request.nextUrl.pathname) ? 'session:' : '';
    const rateLimitCheck = checkRateLimit(request, undefined, bucket);
    
    if (!rateLimitCheck.allowed) {
      return createRateLimitResponse(rateLimitCheck.resetTime);
    }
    
    // Increment global rate limit counter
    incrementRateLimit(request, undefined, bucket);
    
    // Add rate limit headers to the response
    const response = NextResponse.next();
    response.headers.set('X-RateLimit-Limit', '120');
    response.headers.set('X-RateLimit-Remaining', rateLimitCheck.remainingRequests.toString());
    response.headers.set('X-RateLimit-Reset', Math.ceil(rateLimitCheck.resetTime / 1000).toString());
    
    return response;
  }
  
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/api/:path*'
  ]
};
