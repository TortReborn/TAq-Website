import useSWR from 'swr';
import { fetcher } from './fetcher';
import type { ActiveEvent, Row } from '@/lib/graid';

export const GRAID_EVENT_URL = '/api/graid-event';
export const GRAID_EVENT_SUMMARY_URL = '/api/graid-event?summary=1';

interface EventSummary {
  event?: ActiveEvent | null;
  isFallback: boolean;
}

interface EventData extends EventSummary {
  rows: Row[];
  authorized: boolean;
  highestPayout?: number;
  totalPayout?: number;
}

const options = { revalidateOnFocus: false, dedupingInterval: 60000 };

export function useGraidEvent() {
  const { data, error, isLoading, mutate } = useSWR<EventData>(GRAID_EVENT_URL, fetcher, options);

  return {
    eventData: data ?? null,
    loading: isLoading,
    error: error?.message ?? null,
    refresh: async () => { await mutate(); },
  };
}

export function useGraidEventSummary(enabled: boolean) {
  return useSWR<EventSummary>(enabled ? GRAID_EVENT_SUMMARY_URL : null, fetcher, options);
}
