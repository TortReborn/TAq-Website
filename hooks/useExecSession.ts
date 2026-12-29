import useSWR from 'swr';
import { fetcher } from './fetcher';
import { SESSION_CHECK_OPTIONS } from './sessionCheck';

interface ExecUser {
  discord_id: string;
  discord_username: string;
  discord_avatar: string;
  uuid: string;
  ign: string;
  rank: string;
  role: 'exec' | 'member';
}

interface ExecSessionResponse {
  authenticated: boolean;
  user?: ExecUser;
}

export function useExecSession() {
  const { data, error, mutate } = useSWR<ExecSessionResponse>(
    '/api/auth/exec-session',
    fetcher,
    SESSION_CHECK_OPTIONS,
  );

  return {
    user: data?.user ?? null,
    authenticated: data?.authenticated ?? false,
    role: (data?.user?.role as 'exec' | 'member') ?? null,
    isExec: data?.user?.role === 'exec',
    // Loading until there is an answer, so a failed check never sends anyone to log in.
    loading: data === undefined,
    checkFailed: data === undefined && error !== undefined,
    error: error?.message ?? null,
    refresh: () => mutate(),
  };
}
