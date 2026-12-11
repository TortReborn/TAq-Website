import screens from '@/lib/lootpool-screens.json';
import type { LootChestItem, LootTier } from '@/lib/lootpool-chests';

export type ChestKind = 'lootrun' | 'raid';

export type ChestScreen = {
  src: string;
  width: number;
  height: number;
  slotX: number;
  slotY: number;
  bannerTop: number;
  columns: number;
  rows: number;
};

export type Texture = { src: string; width: number; height: number };
export type BannerTexture = Texture & { offsetY: number };

export const CHEST_SCREENS = screens.chests as Record<ChestKind, ChestScreen>;
export const BANNERS = screens.banners as Record<string, BannerTexture>;
export const GUI = screens.gui as Record<string, Texture>;
export const TIER_TABS = screens.tiers as Record<LootTier, { tab: string; color: string }>;

export const PAGER_HEIGHT = 16;
export const PAGER_GAP = 5;
export const SLOT_PITCH = 18;

export const TIER_TEXT_COLORS: Record<LootTier, string> = {
  mythic: '#aa00aa',
  fabled: '#ff5555',
  legendary: '#55ffff',
  rare: '#ff55ff',
  unique: '#ffff55',
  set: '#55ff55',
};

const TIER_LABELS: Record<LootTier, string> = {
  mythic: 'Mythic',
  fabled: 'Fabled',
  legendary: 'Legendary',
  rare: 'Rare',
  unique: 'Unique',
  set: 'Set',
};

const TYPE_LABELS: Record<string, string> = {
  item: 'Item',
  aspect: 'Aspect',
  tome: 'Tome',
  ward: 'Ward',
  currency: 'Currency',
  ingredient: 'Ingredients',
};

const POOL_SHORT_NAMES: Record<string, string> = {
  'Canyon of the Lost Excursion (South)': 'Canyon South',
  'Canyon of the Lost Excursion (North)': 'Canyon North',
  'The Corkus Traversal': 'Corkus',
  'Molten Heights Hike': 'Molten Heights',
  'Sky Islands Exploration': 'Sky Islands',
  'Silent Expanse Expedition': 'Silent Expanse',
  'The Fruma Foray (East)': 'Fruma East',
  'The Fruma Foray (West)': 'Fruma West',
  'The Nameless Anomaly': 'TNA',
  'The Canyon Colossus': 'TCC',
  "Orphion's Nexus of Light": 'NOL',
  'Nest of the Grootslangs': 'NOTG',
  'The Wartorn Palace': 'TWP',
};

export function shortPoolName(name: string): string {
  return POOL_SHORT_NAMES[name] ?? name;
}

export function itemKindLabel(item: LootChestItem): string {
  const type = TYPE_LABELS[item.type] ?? 'Item';
  return item.tier ? `${TIER_LABELS[item.tier]} ${type}` : type;
}

export function itemTextColor(item: LootChestItem): string {
  return item.tier ? TIER_TEXT_COLORS[item.tier] : '#ffffff';
}

export function iconSrc(icon: string, scale: number): string {
  return `/images/lootpool/items/${scale}x/${icon}.png`;
}

export function cardHeight(kind: ChestKind): number {
  return CHEST_SCREENS[kind].height + PAGER_GAP + PAGER_HEIGHT;
}
