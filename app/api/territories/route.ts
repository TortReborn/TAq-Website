import { NextRequest, NextResponse } from 'next/server';
import simpleDatabaseCache from '@/lib/db-cache-simple';

export const dynamic = 'force-dynamic';

function territoryETag(timestamp: Date | null) {
  return timestamp ? `"terr-${timestamp.getTime()}"` : null;
}

export async function GET(request: NextRequest) {
  try {
    // Get client IP for rate limiting
    const clientIP = request.headers.get('x-forwarded-for') ||
                    request.headers.get('x-real-ip') ||
                    'unknown';

    const cacheControl = { 'Cache-Control': 'public, max-age=30, s-maxage=30' };
    const ifNoneMatch = request.headers.get('if-none-match');
    if (ifNoneMatch) {
      const timestamp = await simpleDatabaseCache.getTerritoriesTimestamp();
      const etag = territoryETag(timestamp);
      if (etag && ifNoneMatch.split(',').some(value => {
        const tag = value.trim().replace(/^W\//, '');
        return tag === etag || tag === '*';
      })) {
        return new NextResponse(null, { status: 304, headers: { ...cacheControl, ETag: etag } });
      }
    }

    // Read the payload and its validator from the same row version.
    const row = await simpleDatabaseCache.getTerritories(clientIP);
    if (row?.data) {
      const etag = territoryETag(row.created_at);
      return NextResponse.json(row.data, {
        headers: {
          ...cacheControl,
          ...(etag ? { ETag: etag } : {}),
          'X-Cache': 'HIT',
          'X-Cache-Source': 'PostgreSQL-Bot-Managed',
          'X-Cache-Timestamp': Date.now().toString()
        },
      });
    }

    // If cache returns null, return error (data managed by external bot)
    return NextResponse.json(
      { error: 'Territory data not available. External bot may be updating data.' },
      { 
        status: 503,
        headers: {
          'X-Cache': 'MISS',
          'X-Cache-Source': 'PostgreSQL-Bot-Managed',
          'Retry-After': '30'
        }
      }
    );
  } catch (error) {
    console.error('Error in territories API:', error);
    return NextResponse.json(
      { error: 'Failed to fetch territory data from cache' },
      { status: 500 }
    );
  }
}
