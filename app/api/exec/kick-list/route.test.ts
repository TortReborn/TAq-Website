import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn() }));
vi.mock('@/lib/exec-auth', () => ({ requireExecSession: mocks.session }));
vi.mock('@/lib/db', () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock('@/lib/pending-joins', () => ({ countPendingJoins: async () => 2 }));

import { GET } from './route';

const UUID = '11111111-1111-1111-1111-111111111111';
const request = () => new NextRequest('https://example.test/api/exec/kick-list');
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ ign: 'Manager' });
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT uuid::text FROM guild_roster')) return { rows: [{ uuid: UUID }] };
    if (sql.includes('COUNT(*)::int AS count FROM guild_roster')) return { rows: [{ count: 150 }] };
    if (sql.includes('SELECT uuid, ign, tier')) return { rows: [{ uuid: UUID, ign: 'Member', tier: 1, added_by: 'Manager', created_at: new Date() }] };
    return { rows: [] };
  });
});

describe('active kick list membership', () => {
  it('uses the reconciled roster for cleanup and counts open slots from everyone on it', async () => {
    const response = await GET(request());
    const data = await response.json();
    expect(data.openSlots).toBe(-2);
    expect(data.pendingJoins).toBe(2);
    expect(data.entries[0]).toMatchObject({ uuid: UUID, tier: 1 });
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('DELETE FROM kick_list k') && sql.includes('guild_roster'))).toBe(true);
    expect(mocks.query.mock.calls.every(([sql]) => !sql.includes('cache_entries'))).toBe(true);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('does not erase the list when there is no roster available', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await GET(request());
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('DELETE FROM kick_list k'))).toBe(false);
  });

  it('does not expose the list without an executive session', async () => {
    mocks.session.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
