import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

const { query, getExchangeBounds, getExchangeGaps, getInitialOwners } = vi.hoisted(() => ({
  query: vi.fn(),
  getExchangeBounds: vi.fn(),
  getExchangeGaps: vi.fn(),
  getInitialOwners: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: () => ({ query }) }));
vi.mock('@/lib/exchange-data', () => ({ getExchangeBounds, getExchangeGaps, getInitialOwners }));

const recordedFrom = new Date('2018-01-03T00:00:00Z');
const latest = new Date('2026-09-10T12:15:00Z');
const gaps = [{ start: '2021-08-03T00:00:00Z', end: '2021-09-03T00:00:00Z' }];
const initialOwners = [{ territory: 'Detlas', guild: 'First Guild' }];

function request(search = '') {
  return new NextRequest(`http://localhost/api/map-history/bounds${search}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  getExchangeBounds.mockResolvedValue({ earliest: recordedFrom, latest });
  query.mockResolvedValue({ rows: [{ created_at: new Date(), data: { gaps, initialOwners } }] });
});

describe('history bounds', () => {
  it('serves the range without touching the metadata cache or scanning exchanges for gaps', async () => {
    const response = await GET(request('?part=range'));
    expect(await response.json()).toEqual({
      earliest: '2014-12-22T00:00:00.000Z',
      recordedFrom: recordedFrom.toISOString(),
      latest: latest.toISOString(),
    });
    expect(query).not.toHaveBeenCalled();
    expect(getExchangeGaps).not.toHaveBeenCalled();
    expect(getInitialOwners).not.toHaveBeenCalled();
  });

  it('serves metadata without querying the range again', async () => {
    const response = await GET(request('?part=metadata'));
    expect(await response.json()).toEqual({ gaps, initialOwners });
    expect(getExchangeBounds).not.toHaveBeenCalled();
  });

  it('preserves the combined response for existing callers', async () => {
    const response = await GET(request());
    expect(await response.json()).toEqual({
      earliest: '2014-12-22T00:00:00.000Z',
      recordedFrom: recordedFrom.toISOString(),
      latest: latest.toISOString(),
      gaps,
      initialOwners,
    });
  });
});
