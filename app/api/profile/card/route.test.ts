import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { requireGuildSession, consumeSharedRateLimit } = vi.hoisted(() => ({
  requireGuildSession: vi.fn(),
  consumeSharedRateLimit: vi.fn(),
}));

vi.mock('@/lib/exec-auth', () => ({ requireGuildSession }));
vi.mock('@/lib/shared-rate-limit', () => ({ consumeSharedRateLimit }));

import { GET } from './route';

const session = {
  discord_id: '1',
  discord_username: 'Tort',
  discord_avatar: '',
  uuid: '00000000-0000-0000-0000-000000000000',
  ign: 'Tort',
  rank: 'Starfish',
  role: 'member' as const,
  exp: 9999999999,
};

describe('profile card proxy', () => {
  beforeEach(() => {
    consumeSharedRateLimit.mockResolvedValue({ allowed: true, count: 1, limit: 10, resetTime: Date.now() + 60_000 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('requires a guild session', async () => {
    requireGuildSession.mockResolvedValue(null);
    const response = await GET(new NextRequest('http://localhost/api/profile/card'));
    expect(response.status).toBe(401);
  });

  it('returns the PNG from Tort-API', async () => {
    requireGuildSession.mockResolvedValue(session);
    vi.stubEnv('TORT_API_URL', 'https://tort-api.example');
    vi.stubEnv('TORT_API_TOKEN', 'secret');
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/profile/card?days=14'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(fetchMock).toHaveBeenCalledWith('https://tort-api.example/v1/cards/profile', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ player: session.uuid, days: 14 }),
      headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
    }));
  });

  it('retries once when the request that wakes Tort-API gets a 502', async () => {
    requireGuildSession.mockResolvedValue(session);
    vi.stubEnv('TORT_API_URL', 'https://tort-api.example');
    vi.stubEnv('TORT_API_TOKEN', 'secret');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/profile/card'));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after one retry', async () => {
    requireGuildSession.mockResolvedValue(session);
    vi.stubEnv('TORT_API_URL', 'https://tort-api.example');
    vi.stubEnv('TORT_API_TOKEN', 'secret');
    const fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/profile/card'));

    expect(response.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry other failures', async () => {
    requireGuildSession.mockResolvedValue(session);
    vi.stubEnv('TORT_API_URL', 'https://tort-api.example');
    vi.stubEnv('TORT_API_TOKEN', 'secret');
    const fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/profile/card'));

    expect(response.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('limits each member to a few cards a minute, before calling Tort-API', async () => {
    requireGuildSession.mockResolvedValue(session);
    consumeSharedRateLimit.mockResolvedValue({ allowed: false, count: 11, limit: 10, resetTime: Date.now() + 30_000 });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/profile/card'));

    expect(response.status).toBe(429);
    expect(consumeSharedRateLimit).toHaveBeenCalledWith('profile-card', 'discord:1', 10);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caps the requested period', async () => {
    requireGuildSession.mockResolvedValue(session);
    vi.stubEnv('TORT_API_URL', 'https://tort-api.example');
    vi.stubEnv('TORT_API_TOKEN', 'secret');
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await GET(new NextRequest('http://localhost/api/profile/card?days=99999'));

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ player: session.uuid, days: 3650 });
  });
});
