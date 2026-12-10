import lootpoolIcons from './lootpool-icons.json';
import { lootIconLookupNames, lootRewardDisplayName } from './lootpool-names';

export const LOOT_TIERS = ['mythic', 'fabled', 'legendary', 'rare', 'unique', 'set'] as const;
export type LootTier = (typeof LOOT_TIERS)[number];

export type LootChestItem = {
  name: string;
  type: string;
  tier: LootTier | null;
  amount: number;
  shiny: boolean;
  shinyTracker?: string;
  icon: string | null;
};

export type LootChestPool = {
  name: string;
  items: LootChestItem[];
};

export type LootChestsPayload = {
  lootruns: LootChestPool[];
  raids: LootChestPool[];
};

export type WynnLootReward = {
  name?: string;
  type?: string;
  tier?: string | null;
  amount?: number;
  shiny?: boolean;
};

export type WynnLootPool = {
  name?: string;
  type?: string;
  rewards?: WynnLootReward[];
};

const RAID_ORDER = [
  'Nest of the Grootslangs',
  "Orphion's Nexus of Light",
  'The Canyon Colossus',
  'The Nameless Anomaly',
  'The Wartorn Palace',
];

const icons = lootpoolIcons as Record<string, string>;

export function lootIconKey(displayName: string): string | null {
  for (const name of lootIconLookupNames(displayName)) {
    if (icons[name]) {
      return icons[name];
    }
  }
  return null;
}

function normalizeTier(tier: string | null | undefined): LootTier | null {
  const value = tier?.toLowerCase();
  return (LOOT_TIERS as readonly string[]).includes(value ?? '') ? value as LootTier : null;
}

function tierRank(item: LootChestItem): number {
  if (item.shiny) return -1;
  return item.tier ? LOOT_TIERS.indexOf(item.tier) : LOOT_TIERS.length;
}

function toChestItem(reward: WynnLootReward, shinyTrackers: Record<string, string>): LootChestItem | null {
  if (!reward.name) return null;
  const name = lootRewardDisplayName(reward.name);
  const shiny = !!reward.shiny;
  return {
    name,
    type: (reward.type || 'ITEM').toLowerCase(),
    tier: normalizeTier(reward.tier),
    amount: reward.amount && reward.amount > 0 ? reward.amount : 1,
    shiny,
    ...(shiny && shinyTrackers[name] ? { shinyTracker: shinyTrackers[name] } : {}),
    icon: lootIconKey(name),
  };
}

function toChestPool(pool: WynnLootPool, shinyTrackers: Record<string, string>): LootChestPool {
  const items = (pool.rewards || [])
    .map((reward) => toChestItem(reward, shinyTrackers))
    .filter((item): item is LootChestItem => item !== null)
    .filter((item, index, all) => all.findIndex((other) => other.name === item.name) === index)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => tierRank(a.item) - tierRank(b.item) || a.index - b.index)
    .map(({ item }) => item);

  return { name: pool.name || 'Unknown', items };
}

export function buildLootChests(pools: WynnLootPool[], shinyTrackers: Record<string, string> = {}): LootChestsPayload {
  const lootruns = pools
    .filter((pool) => pool.type === 'CAMP' && pool.name)
    .map((pool) => toChestPool(pool, shinyTrackers));

  const raids = pools
    .filter((pool) => pool.type === 'RAID' && pool.name)
    .map((pool) => toChestPool(pool, shinyTrackers))
    .sort((a, b) => {
      const rank = (name: string) => {
        const index = RAID_ORDER.indexOf(name);
        return index === -1 ? RAID_ORDER.length : index;
      };
      return rank(a.name) - rank(b.name);
    });

  return { lootruns, raids };
}

type CachedShinyItem = {
  name?: string;
  shiny?: boolean;
  shinyStat?: { statType?: { displayName?: string } } | null;
};

type CachedLootPayload = {
  data?: Array<{ region_items?: Array<{ group?: string; loot_items?: CachedShinyItem[] }> }>;
  Loot?: Record<string, { Shiny?: { Item?: string; Tracker?: string } }>;
  Items?: Record<string, { Shiny?: { Item?: string; Tracker?: string } }>;
};

export function shinyTrackersByItem(cached: unknown): Record<string, string> {
  const trackers: Record<string, string> = {};
  if (!cached || typeof cached !== 'object') return trackers;
  const payload = cached as CachedLootPayload;

  for (const row of payload.data || []) {
    for (const group of row.region_items || []) {
      if (group.group !== 'Shiny') continue;
      for (const item of group.loot_items || []) {
        const tracker = item.shinyStat?.statType?.displayName;
        if (item.name && tracker) trackers[item.name] = tracker;
      }
    }
  }

  for (const region of Object.values(payload.Loot || payload.Items || {})) {
    if (region.Shiny?.Item && region.Shiny.Tracker) {
      trackers[region.Shiny.Item] = region.Shiny.Tracker;
    }
  }

  return trackers;
}
