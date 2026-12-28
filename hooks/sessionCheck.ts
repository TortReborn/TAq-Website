import type { SWRConfiguration } from 'swr';

/** Shared by the login checks. A failed check is retried, never read as signed out. */
export const SESSION_CHECK_OPTIONS: SWRConfiguration = {
  revalidateOnFocus: false,
  refreshInterval: 5 * 60 * 1000,
  dedupingInterval: 30000,
  onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) => {
    setTimeout(() => revalidate({ retryCount }), Math.min(2000 * 2 ** retryCount, 30000));
  },
};
