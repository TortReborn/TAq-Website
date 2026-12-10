import useSWR from 'swr';
import type { LootChestsPayload } from '@/lib/lootpool-chests';
import type { WeeklyLootPayload } from '@/lib/lootpool-weekly';
import type { MarketPrice, WardSetPrice } from '@/lib/wynnventory-prices';

async function fetchLoot<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    throw new Error(body?.error || body?.message || `The loot request failed with HTTP ${response.status}.`);
  }
  return response.json();
}

function useLoot<T>(url: string) {
  const { data, error, isLoading, mutate } = useSWR<T>(url, fetchLoot, {
    revalidateOnFocus: false,
    dedupingInterval: 120000,
  });

  return {
    data: data ?? null,
    loading: isLoading,
    error: error instanceof Error ? error.message : null,
    retry: () => mutate(),
  };
}

export function useLootChests() {
  return useLoot<LootChestsPayload>('/api/lootpools/chests');
}

export function useWeeklyLoot() {
  return useLoot<WeeklyLootPayload>('/api/lootpools/weekly');
}

export type LootPricesPayload = {
  prices: Record<string, MarketPrice | null>;
  wardSet: WardSetPrice;
};

export function useLootPrices() {
  return useLoot<LootPricesPayload>('/api/lootpools/prices');
}
