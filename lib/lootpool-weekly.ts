import { buildLootChests, type LootChestItem, type WynnLootPool } from './lootpool-chests';
import { aspectSprite, mythicSprite, raidEmblem, wardSprite } from './lootpool-sprites';
import { buildItemTooltip, GRAY, TIER_COLORS, type ItemTooltip, type WynnItem } from './wynn-item-tooltip';
import { markChangedNumbers, parseWynnHtmlLines, trimBlankLines, type TextLine, type TextSegment } from './wynn-text';

export type AspectRarity = 'mythic' | 'fabled' | 'legendary';

export type WynnAspect = {
  name?: string;
  rarity?: string;
  requiredClass?: string;
  tiers?: Record<string, { threshold?: number; description?: string[] }>;
};

export type AspectTier = { tier: number; threshold: number; lines: TextLine[] };

export type AspectTooltip = {
  kind: 'aspect';
  name: string;
  color: string;
  rarity: AspectRarity;
  classReq?: string;
  tiers: AspectTier[];
};

export type NoteTooltip = {
  kind: 'note';
  name: string;
  color: string;
  blocks: TextLine[][];
};

export type LootTooltip = ItemTooltip | AspectTooltip | NoteTooltip;

export type WeeklyEntry = {
  name: string;
  icon: string | null;
  color: string;
  amount: number;
  priced: boolean;
  shiny?: { tracker?: string };
  tooltip: LootTooltip;
};

export type WeeklyPool = {
  name: string;
  emblem: string | null;
  entries: WeeklyEntry[];
  extras: WeeklyEntry[];
};

export type Gambit = { name: string; lines: TextLine[] };

export type WeeklyLootPayload = {
  lootruns: WeeklyPool[];
  raids: WeeklyPool[];
  gambits: { entries: Gambit[]; resetsAt: number };
};

const ASPECT_RARITIES: AspectRarity[] = ['mythic', 'fabled', 'legendary'];
const WARD_COLOR = '#ffffff';
const CLASS_REQ: Record<string, string> = {
  archer: 'Archer/Hunter',
  warrior: 'Warrior/Knight',
  mage: 'Mage/Dark Wizard',
  assassin: 'Assassin/Ninja',
  shaman: 'Shaman/Skyseer',
};
const CORKIAN = /^Corkian (Insulator|Simulator)$/;

function noteTooltip(name: string, color: string, lines: string[]): NoteTooltip {
  return { kind: 'note', name, color, blocks: [lines.map((text) => ({ segments: [{ text, color: GRAY }] }))] };
}

export function buildAspectTooltip(aspect: WynnAspect): AspectTooltip {
  const rarity = (ASPECT_RARITIES as string[]).includes(aspect.rarity ?? '') ? aspect.rarity as AspectRarity : 'legendary';
  let previous: TextLine[] | undefined;
  const tiers = Object.entries(aspect.tiers || {})
    .map(([tier, data]) => ({ tier: Number(tier), threshold: data.threshold ?? 0, description: data.description || [] }))
    .filter((tier) => Number.isFinite(tier.tier))
    .sort((a, b) => a.tier - b.tier)
    .map((tier) => {
      const lines = trimBlankLines(parseWynnHtmlLines(tier.description));
      const marked = markChangedNumbers(lines, previous);
      previous = lines;
      return { tier: tier.tier, threshold: tier.threshold, lines: marked };
    });

  const classReq = CLASS_REQ[aspect.requiredClass?.toLowerCase() ?? ''];
  return { kind: 'aspect', name: aspect.name || 'Unknown aspect', color: TIER_COLORS[rarity], rarity, ...(classReq ? { classReq } : {}), tiers };
}

function apiIconName(item: WynnItem | undefined): string | undefined {
  const value = item?.icon?.value;
  return typeof value === 'object' && value && typeof value.name === 'string' ? value.name : undefined;
}

function entryFromItem(item: LootChestItem, details: Map<string, WynnItem>): WeeklyEntry {
  const detail = details.get(item.name);
  const color = TIER_COLORS[item.tier ?? 'mythic'];
  return {
    name: item.name,
    icon: mythicSprite(item.name, apiIconName(detail)),
    color,
    amount: item.amount,
    priced: true,
    ...(item.shiny ? { shiny: item.shinyTracker ? { tracker: item.shinyTracker } : {} } : {}),
    tooltip: detail ? buildItemTooltip(detail) : noteTooltip(item.name, color, ['Mythic Item']),
  };
}

function entryFromAspect(item: LootChestItem, aspects: Map<string, WynnAspect>): WeeklyEntry {
  const aspect = aspects.get(item.name);
  const tooltip = buildAspectTooltip(aspect ?? { name: item.name, rarity: item.tier ?? undefined });
  return {
    name: item.name,
    icon: aspectSprite(item.name, aspect?.requiredClass),
    color: tooltip.color,
    amount: item.amount,
    priced: false,
    tooltip,
  };
}

function extraEntry(item: LootChestItem): WeeklyEntry {
  const isWard = item.type === 'ward';
  return {
    name: item.name,
    icon: isWard ? wardSprite(item.name) : mythicSprite(item.name),
    color: WARD_COLOR,
    amount: item.amount,
    priced: true,
    tooltip: { kind: 'note', name: item.name, color: WARD_COLOR, blocks: [] },
  };
}

const rarityRank = (entry: WeeklyEntry) =>
  entry.tooltip.kind === 'aspect' ? ASPECT_RARITIES.indexOf(entry.tooltip.rarity) : 0;

export function buildWeeklyLoot(
  pools: WynnLootPool[],
  options: {
    items?: WynnItem[];
    aspects?: WynnAspect[];
    trackers?: Record<string, string>;
    gambits?: Gambit[];
    gambitResetsAt: number;
  },
): WeeklyLootPayload {
  const chests = buildLootChests(pools, options.trackers);

  const items = new Map<string, WynnItem>();
  for (const item of options.items || []) {
    for (const name of [item.internalName, item.displayName]) {
      if (name && !items.has(name)) items.set(name, item);
    }
  }
  const aspects = new Map((options.aspects || []).filter((aspect) => aspect.name).map((aspect) => [aspect.name!, aspect]));

  const lootruns = chests.lootruns.map((pool) => ({
    name: pool.name,
    emblem: raidEmblem(pool.name),
    entries: pool.items
      .filter((item) => item.type === 'item' && item.tier === 'mythic')
      .map((item) => entryFromItem(item, items)),
    extras: pool.items
      .filter((item) => item.type === 'ward' || CORKIAN.test(item.name))
      .map(extraEntry),
  }));

  const raids = chests.raids.map((pool) => ({
    name: pool.name,
    emblem: raidEmblem(pool.name),
    entries: pool.items
      .filter((item) => item.type === 'aspect')
      .map((item) => entryFromAspect(item, aspects))
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => rarityRank(a.entry) - rarityRank(b.entry) || a.index - b.index)
      .map(({ entry }) => entry),
    extras: pool.items.filter((item) => item.type === 'ward').map(extraEntry),
  }));

  return {
    lootruns,
    raids,
    gambits: { entries: options.gambits || [], resetsAt: options.gambitResetsAt },
  };
}

export function pricedNames(payload: Pick<WeeklyLootPayload, 'lootruns' | 'raids'>): { name: string; shiny: boolean }[] {
  const seen = new Set<string>();
  const names: { name: string; shiny: boolean }[] = [];
  for (const pool of [...payload.lootruns, ...payload.raids]) {
    for (const entry of [...pool.entries, ...pool.extras]) {
      if (!entry.priced) continue;
      const key = `${entry.name}|${!!entry.shiny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      names.push({ name: entry.name, shiny: !!entry.shiny });
    }
  }
  return names;
}

const LEGACY_COLORS: Record<string, string> = {
  0: '#000000', 1: '#0000aa', 2: '#00aa00', 3: '#00aaaa', 4: '#aa0000', 5: '#aa00aa', 6: '#ffaa00', 7: '#aaaaaa',
  8: '#555555', 9: '#5555ff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff',
};

export function parseLegacyText(text: string, defaultColor = GRAY): TextLine[] {
  return text.split(/\r?\n/).map((raw) => {
    const segments: TextSegment[] = [];
    let style: Omit<TextSegment, 'text'> = { color: defaultColor };
    for (const part of raw.split(/(§[0-9a-fk-or])/i)) {
      const code = /^§([0-9a-fk-or])$/i.exec(part)?.[1].toLowerCase();
      if (code) {
        if (LEGACY_COLORS[code]) style = { color: LEGACY_COLORS[code] };
        else if (code === 'l') style = { ...style, bold: true };
        else if (code === 'n') style = { ...style, underline: true };
        else if (code === 'r') style = { color: defaultColor };
        continue;
      }
      if (part) segments.push({ text: part, ...style });
    }
    return { segments };
  });
}

const stripLegacy = (text: string) => text.replace(/§[0-9a-fk-or]/gi, '').trim();

function descriptionLines(value: unknown): TextLine[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const lines = raw
    .filter((line): line is string => typeof line === 'string')
    .flatMap((line) => parseLegacyText(line));
  return trimBlankLines(lines);
}

export function parseGambits(payload: unknown): Gambit[] {
  const list = (payload as { gambits?: unknown } | null)?.gambits;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry): Gambit[] => {
    const value = entry as { name?: unknown; description?: unknown } | null;
    const name = typeof value?.name === 'string' ? stripLegacy(value.name) : '';
    return name ? [{ name, lines: descriptionLines(value?.description) }] : [];
  });
}
