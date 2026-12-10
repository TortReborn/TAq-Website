import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

const cache = vi.hoisted(() => ({
  getTerritories: vi.fn(),
  getTerritoriesTimestamp: vi.fn(),
}));

vi.mock('@/lib/db-cache-simple', () => ({ default: cache }));

const updatedAt = new Date('2026-12-01T10:00:00.000Z');
const etag = `"terr-${updatedAt.getTime()}"`;
const data = { Detlas: { guild: { name: 'The Aquarium' } } };

function request(ifNoneMatch?: string) {
  return new NextRequest('http://localhost/api/territories', {
    headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : undefined,
  });
}

describe('territories cache validators', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cache.getTerritories.mockResolvedValue({ data, created_at: updatedAt });
    cache.getTerritoriesTimestamp.mockResolvedValue(updatedAt);
  });

  it('gets cold payload and validator together without a separate timestamp read', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe(etag);
    expect(await response.json()).toEqual(data);
    expect(cache.getTerritoriesTimestamp).not.toHaveBeenCalled();
  });

  it('returns an empty 304 for the weak validator sent by the CDN', async () => {
    const response = await GET(request(`"unrelated", W/${etag}`));
    expect(response.status).toBe(304);
    expect(await response.text()).toBe('');
    expect(cache.getTerritories).not.toHaveBeenCalled();
  });

  it('uses the payload timestamp if a write lands during revalidation', async () => {
    cache.getTerritoriesTimestamp.mockResolvedValue(new Date(updatedAt.getTime() - 1000));
    const response = await GET(request('"stale"'));
    expect(await response.json()).toEqual(data);
    expect(response.headers.get('etag')).toBe(etag);
  });
});
