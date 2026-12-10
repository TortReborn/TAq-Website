import useSWR from 'swr';
import { fetcher } from './fetcher';

type Rarity = 'Mythic' | 'Fabled' | 'Legendary' | 'Rare' | 'Unique';

interface LootRegion {
  Mythic?: string[];
  Fabled?: string[];
  Legendary?: string[];
  Rare?: string[];
  Unique?: string[];
  Shiny?: {
    Item: string;
    Tracker: string;
  };
  Amounts?: { [itemName: string]: number };
}

interface LootData {
  Timestamp: number;
  Icon?: { [itemName: string]: string };
  Loot?: { [region: string]: LootRegion };
  Aspects?: { [raid: string]: LootRegion };
  Items?: { [region: string]: LootRegion };
}

interface RawLootItem {
  name?: string;
  rarity?: string;
  type?: string;
  itemType?: string;
  shiny?: boolean;
  amount?: number;
  shinyStat?: {
    statType?: {
      displayName?: string;
      key?: string;
    };
  } | null;
}

interface RawLootGroup {
  group?: string;
  loot_items?: RawLootItem[];
}

interface RawLootRow {
  region?: string;
  timestamp?: string;
  region_items?: RawLootGroup[];
  group_items?: RawLootGroup[];
}

interface RawLootPayload {
  data?: RawLootRow[];
}

const RARITIES = new Set<Rarity>(['Mythic', 'Fabled', 'Legendary', 'Rare', 'Unique']);
const WARD_PATTERN = /\sWard$/;

const LOOTRUN_REGION_KEYS: Record<string, string> = {
  'Silent Expanse': 'SE',
  'Sky Islands': 'Sky',
  'Canyon of the Lost South': 'Canyon',
  'Canyon of the Lost': 'Canyon',
  'Canyon of the Lost North': 'CanyonNorth',
  Corkus: 'Corkus',
  'Molten Heights': 'Molten',
  'Fruma Foray (East)': 'FrumaEast',
  'Fruma Foray (West)': 'FrumaWest',
};

// Wynncraft's own camp order, pinned here so a change on their side can't reshuffle the page.
// Camps not listed here go last.
const LOOTRUN_REGION_ORDER = ['Canyon', 'CanyonNorth', 'Corkus', 'Molten', 'Sky', 'SE', 'FrumaWest', 'FrumaEast'];

const RAID_KEYS: Record<string, string> = {
  'Nest of the Grootslangs': 'NOG',
  'The Canyon Colossus': 'TCC',
  'The Nameless Anomaly': 'TNA',
  "Orphion's Nexus of Light": 'NOL',
  'The Wartorn Palace': 'TWP',
  NOTG: 'NOG',
  NOG: 'NOG',
  TCC: 'TCC',
  TNA: 'TNA',
  NOL: 'NOL',
  TWP: 'TWP',
};

function isRawLootPayload(data: unknown): data is RawLootPayload {
  return !!data && typeof data === 'object' && Array.isArray((data as RawLootPayload).data);
}

function latestTimestamp(rows: RawLootRow[]): number {
  const timestamps = rows
    .map((row) => row.timestamp ? Date.parse(row.timestamp) : NaN)
    .filter(Number.isFinite);

  if (timestamps.length === 0) {
    return Math.floor(Date.now() / 1000);
  }

  return Math.floor(Math.max(...timestamps) / 1000);
}

function addItem(region: LootRegion, rarity: string | undefined, itemName: string | undefined) {
  if (!itemName || !RARITIES.has(rarity as Rarity)) {
    return;
  }

  const key = rarity as Rarity;
  region[key] = region[key] || [];
  if (!region[key]!.includes(itemName)) {
    region[key]!.push(itemName);
  }
}

function isWardItem(item: RawLootItem): boolean {
  return item.type === 'WARD' || item.itemType === 'WardItem' || (!!item.name && WARD_PATTERN.test(item.name));
}

function isWardName(itemName: string): boolean {
  return WARD_PATTERN.test(itemName.trim());
}

function getLootrunItemRarity(group: RawLootGroup, item: RawLootItem): string | undefined {
  if (isWardItem(item)) {
    return 'Mythic';
  }

  return group.group || item.rarity;
}

function removeWards(region: LootRegion): LootRegion {
  const filtered: LootRegion = { ...region };

  for (const rarity of RARITIES) {
    if (filtered[rarity]) {
      filtered[rarity] = filtered[rarity]!.filter((item) => !isWardName(item));
    }
  }

  return filtered;
}

function normalizeLegacyRaidKeys(data: LootData): LootData {
  const source = data.Aspects || data.Loot;
  if (!source) {
    return data;
  }

  const normalized: Record<string, LootRegion> = {};
  for (const [key, value] of Object.entries(source)) {
    normalized[RAID_KEYS[key] || key] = removeWards(value);
  }

  return {
    ...data,
    ...(data.Aspects ? { Aspects: normalized } : { Loot: normalized }),
  };
}

export function normalizeLootruns(data: unknown): LootData | null {
  if (!isRawLootPayload(data)) {
    return data ? data as LootData : null;
  }

  const Loot: Record<string, LootRegion> = {};
  const regionKey = (row: RawLootRow) => (row.region ? LOOTRUN_REGION_KEYS[row.region] || row.region : 'Unknown');
  const rank = (row: RawLootRow) => {
    const index = LOOTRUN_REGION_ORDER.indexOf(regionKey(row));
    return index === -1 ? LOOTRUN_REGION_ORDER.length : index;
  };
  const rows = [...(data.data || [])].sort((a, b) => rank(a) - rank(b));

  for (const row of rows) {
    const key = regionKey(row);
    const region: LootRegion = {};
    const amounts: Record<string, number> = {};

    for (const group of row.region_items || []) {
      if (group.group === 'Shiny') {
        const shiny = group.loot_items?.find((item) => item.shiny) || group.loot_items?.[0];
        if (shiny?.name) {
          region.Shiny = {
            Item: shiny.name,
            Tracker: shiny.shinyStat?.statType?.displayName || '',
          };
        }
        continue;
      }

      for (const item of group.loot_items || []) {
        addItem(region, getLootrunItemRarity(group, item), item.name);
        // An amount above 1 means that many separate slots in the in-game pool, e.g. two Corkian Simulators.
        if (item.name) {
          amounts[item.name] = (amounts[item.name] || 0) + Math.max(item.amount || 1, 1);
        }
      }
    }

    const stacked = Object.entries(amounts).filter(([, amount]) => amount > 1);
    if (stacked.length > 0) {
      region.Amounts = Object.fromEntries(stacked);
    }

    Loot[key] = region;
  }

  return {
    Timestamp: latestTimestamp(data.data || []),
    Loot,
  };
}

function normalizeAspects(data: unknown): LootData | null {
  if (!isRawLootPayload(data)) {
    return data ? normalizeLegacyRaidKeys(data as LootData) : null;
  }

  const Aspects: Record<string, LootRegion> = {};

  for (const row of data.data || []) {
    const raidKey = row.region ? RAID_KEYS[row.region] || row.region : 'Unknown';
    const raid: LootRegion = {};

    for (const group of row.group_items || []) {
      if (group.group !== 'Aspects') {
        continue;
      }

      for (const item of group.loot_items || []) {
        if (isWardItem(item)) {
          continue;
        }
        addItem(raid, item.rarity, item.name);
      }
    }

    Aspects[raidKey] = raid;
  }

  return {
    Timestamp: latestTimestamp(data.data || []),
    Aspects,
  };
}

export function useLootruns() {
  const { data, error, isLoading } = useSWR('/api/lootpools/lootruns', fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 120000,
  });

  return {
    data: normalizeLootruns(data),
    loading: isLoading,
    error: error?.message ?? null,
  };
}

export function useAspects() {
  const { data, error, isLoading } = useSWR('/api/lootpools/aspects', fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 120000,
  });

  return {
    data: normalizeAspects(data),
    loading: isLoading,
    error: error?.message ?? null,
  };
}
