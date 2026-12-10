import { parseWynnHtml, trimBlankLines, type TextLine, type TextSegment } from './wynn-text';

export type WynnRange = { min?: number; raw?: number; max?: number };
export type WynnStat = number | WynnRange;

export type WynnItem = {
  displayName?: string;
  internalName?: string;
  type?: string;
  subType?: string;
  tier?: string;
  rarity?: string;
  attackSpeed?: string;
  averageDps?: number;
  restriction?: string;
  requirements?: Record<string, string | number | string[]>;
  majorIds?: Record<string, string>;
  powderSlots?: number;
  lore?: string;
  identifications?: Record<string, WynnStat>;
  base?: Record<string, WynnStat>;
  icon?: { value?: { name?: string } | string };
};

export const GRAY = '#aaaaaa';
export const DARK_GRAY = '#555555';
const WHITE = '#ffffff';
const POSITIVE = '#55ff55';
const POSITIVE_DIM = '#00aa00';
const NEGATIVE = '#ff5555';
const NEGATIVE_DIM = '#aa0000';
const MAJOR_ID = '#55ffff';

export const TIER_COLORS: Record<string, string> = {
  mythic: '#aa00aa',
  fabled: '#ff5555',
  legendary: '#55ffff',
  rare: '#ff55ff',
  unique: '#ffff55',
  set: '#55ff55',
  common: '#ffffff',
};

const ELEMENTS: Record<string, { label: string; symbol: string; color: string }> = {
  neutral: { label: 'Neutral', symbol: '✣', color: '#ffaa00' },
  earth: { label: 'Earth', symbol: '✤', color: '#00aa00' },
  thunder: { label: 'Thunder', symbol: '✦', color: '#ffff55' },
  water: { label: 'Water', symbol: '❉', color: '#55ffff' },
  fire: { label: 'Fire', symbol: '✹', color: '#ff5555' },
  air: { label: 'Air', symbol: '❋', color: '#ffffff' },
};

const ELEMENT_ORDER = ['neutral', 'earth', 'thunder', 'water', 'fire', 'air'];

const CLASS_NAMES: Record<string, string> = {
  warrior: 'Warrior/Knight',
  mage: 'Mage/Dark Wizard',
  archer: 'Archer/Hunter',
  assassin: 'Assassin/Ninja',
  shaman: 'Shaman/Skyseer',
};

const SKILLS: Record<string, string> = {
  strength: 'Strength',
  dexterity: 'Dexterity',
  intelligence: 'Intelligence',
  defence: 'Defence',
  agility: 'Agility',
};

type StatFormat = { label: string; unit: string };

const MISC_STATS: Record<string, StatFormat> = {
  rawHealth: { label: 'Health', unit: '' },
  healthRegen: { label: 'Health Regen', unit: '%' },
  healthRegenRaw: { label: 'Health Regen', unit: '' },
  healingEfficiency: { label: 'Healing Efficiency', unit: '%' },
  lifeSteal: { label: 'Life Steal', unit: '/3s' },
  manaRegen: { label: 'Mana Regen', unit: '/5s' },
  manaSteal: { label: 'Mana Steal', unit: '/3s' },
  rawMaxMana: { label: 'Max Mana', unit: '' },
  walkSpeed: { label: 'Walk Speed', unit: '%' },
  sprint: { label: 'Sprint', unit: '%' },
  sprintRegen: { label: 'Sprint Regen', unit: '%' },
  jumpHeight: { label: 'Jump Height', unit: '' },
  rawAttackSpeed: { label: 'Attack Speed', unit: ' tier' },
  mainAttackRange: { label: 'Main Attack Range', unit: '%' },
  reflection: { label: 'Reflection', unit: '%' },
  thorns: { label: 'Thorns', unit: '%' },
  exploding: { label: 'Exploding', unit: '%' },
  poison: { label: 'Poison', unit: '/3s' },
  knockback: { label: 'Knockback', unit: '%' },
  slowEnemy: { label: 'Slow Enemies', unit: '%' },
  weakenEnemy: { label: 'Weaken Enemies', unit: '%' },
  stealing: { label: 'Stealing', unit: '%' },
  combatExperience: { label: 'Combat XP Bonus', unit: '%' },
  gatherXpBonus: { label: 'Gather XP Bonus', unit: '%' },
  gatherSpeed: { label: 'Gather Speed', unit: '%' },
  lootBonus: { label: 'Loot Bonus', unit: '%' },
  lootQuality: { label: 'Loot Quality', unit: '%' },
  criticalDamageBonus: { label: 'Critical Damage', unit: '%' },
  elementalDefence: { label: 'Elemental Defence', unit: '%' },
};

const DAMAGE_STAT = /^(raw)?(neutral|earth|thunder|water|fire|air|elemental)?(MainAttack|Spell)?Damage$/i;
const SPELL_COST = /^(raw)?(1st|2nd|3rd|4th)SpellCost$/;
const DEFENCE_STAT = /^(earth|thunder|water|fire|air)Defence$/;

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function humanize(key: string): string {
  return key
    .replace(/^raw(?=[A-Z])/, '')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/^./, (char) => char.toUpperCase());
}

export function statFormat(key: string): StatFormat {
  if (MISC_STATS[key]) return MISC_STATS[key];

  const skill = /^raw(Strength|Dexterity|Intelligence|Defence|Agility)$/.exec(key);
  if (skill) return { label: skill[1], unit: '' };

  const spell = SPELL_COST.exec(key);
  if (spell) return { label: `${spell[2]} Spell Cost`, unit: spell[1] ? '' : '%' };

  const damage = DAMAGE_STAT.exec(key);
  if (damage) {
    const [, raw, element, scope] = damage;
    const scopeLabel = scope ? (scope.toLowerCase() === 'mainattack' ? 'Main Attack' : 'Spell') : undefined;
    const parts = [element && capitalize(element.toLowerCase()), scopeLabel, 'Damage'].filter(Boolean);
    return { label: parts.join(' '), unit: raw ? '' : '%' };
  }

  const defence = DEFENCE_STAT.exec(key);
  if (defence) return { label: `${capitalize(defence[1])} Defence`, unit: '%' };

  return { label: humanize(key), unit: key.startsWith('raw') ? '' : '%' };
}

const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;

function statLine(key: string, stat: WynnStat): TextLine | null {
  const { label, unit } = statFormat(key);
  const range = typeof stat === 'number' ? { min: stat, max: stat } : { min: stat.min ?? stat.raw, max: stat.max ?? stat.raw };
  if (range.min === undefined || range.max === undefined) return null;

  const positive = (range.max ?? 0) >= 0;
  const bright = positive ? POSITIVE : NEGATIVE;
  const dim = positive ? POSITIVE_DIM : NEGATIVE_DIM;
  const unitBefore = unit === '%' ? '%' : '';
  const unitAfter = unit && unit !== '%' ? unit : '';

  const segments: TextSegment[] = range.min === range.max
    ? [{ text: `${signed(range.min)}${unitBefore}${unitAfter}`, color: bright }]
    : [
        { text: signed(range.min), color: bright },
        { text: ' to ', color: dim },
        { text: `${signed(range.max)}${unitBefore}${unitAfter}`, color: bright },
      ];
  segments.push({ text: ` ${label}`, color: GRAY });
  return { segments };
}

function compareLabels(a: string, b: string) {
  return a.localeCompare(b, 'en', { numeric: true });
}

export function identificationGroups(identifications: Record<string, WynnStat> = {}): TextLine[][] {
  const entries = Object.entries(identifications)
    .map(([key, stat]) => ({ key, label: statFormat(key).label, line: statLine(key, stat) }))
    .filter((entry): entry is { key: string; label: string; line: TextLine } => entry.line !== null);

  const isPrimary = (key: string) => key.startsWith('raw');
  return [entries.filter((entry) => isPrimary(entry.key)), entries.filter((entry) => !isPrimary(entry.key))]
    .map((group) => group.sort((a, b) => compareLabels(a.label, b.label)).map((entry) => entry.line))
    .filter((group) => group.length > 0);
}

function rangeText(stat: WynnStat): string {
  if (typeof stat === 'number') return String(stat);
  const min = stat.min ?? stat.raw;
  const max = stat.max ?? stat.raw;
  return min === max || max === undefined ? String(min) : `${min}-${max}`;
}

function baseLines(item: WynnItem): TextLine[] {
  const base = item.base || {};
  const lines: TextLine[] = [];
  const order = ['Health', 'Damage', ...ELEMENT_ORDER.slice(1).map((element) => `${capitalize(element)}Damage`), ...ELEMENT_ORDER.slice(1).map((element) => `${capitalize(element)}Defence`)];

  for (const suffix of order) {
    const stat = base[`base${suffix}`];
    if (stat === undefined) continue;

    if (suffix === 'Health') {
      lines.push({ segments: [{ text: '❤ Health: ', color: '#aa0000' }, { text: signed(Number(rangeText(stat))), color: GRAY }] });
      continue;
    }

    const elementName = suffix === 'Damage' ? 'neutral' : suffix.replace(/(Damage|Defence)$/, '').toLowerCase();
    const element = ELEMENTS[elementName];
    const kind = suffix.endsWith('Defence') ? 'Defence' : 'Damage';
    const value = kind === 'Defence' ? signed(Number(rangeText(stat))) : rangeText(stat);
    lines.push({
      segments: [
        { text: `${element.symbol} ${element.label}`, color: element.color },
        { text: ` ${kind}: ${value}`, color: GRAY },
      ],
    });
  }

  if (item.averageDps) {
    lines.push({ segments: [{ text: `Average DPS: ${item.averageDps}`, color: DARK_GRAY }], indent: 1 });
  }
  return lines;
}

function requirementLines(item: WynnItem): TextLine[] {
  const requirements = item.requirements || {};
  const lines: TextLine[] = [];
  const classRequirement = requirements.classRequirement;
  if (typeof classRequirement === 'string') {
    lines.push({ segments: [{ text: `Class Req: ${CLASS_NAMES[classRequirement] ?? capitalize(classRequirement)}`, color: GRAY }] });
  }
  if (typeof requirements.quest === 'string') {
    lines.push({ segments: [{ text: `Quest Req: ${requirements.quest}`, color: GRAY }] });
  }
  if (typeof requirements.level === 'number') {
    lines.push({ segments: [{ text: `Combat Lv. Min: ${requirements.level}`, color: GRAY }] });
  }
  for (const [key, label] of Object.entries(SKILLS)) {
    const value = requirements[key];
    if (typeof value === 'number' && value !== 0) {
      lines.push({ segments: [{ text: `${label} Min: ${value}`, color: GRAY }] });
    }
  }
  return lines;
}

function majorIdLines(majorIds: Record<string, string> = {}): TextLine[] {
  return Object.entries(majorIds).flatMap(([name, html]) => {
    const [first, ...rest] = parseWynnHtml(html).filter((line) => line.segments.length > 0);
    const heading: TextLine = { segments: [{ text: `+${name}: `, color: MAJOR_ID }, ...(first?.segments ?? [])] };
    return [heading, ...rest];
  });
}

const ATTACK_SPEEDS: Record<string, string> = {
  super_slow: 'Super Slow',
  very_slow: 'Very Slow',
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
  very_fast: 'Very Fast',
  super_fast: 'Super Fast',
};

export type ItemTooltip = {
  kind: 'item';
  name: string;
  color: string;
  blocks: TextLine[][];
};

export function buildItemTooltip(item: WynnItem): ItemTooltip {
  const tier = (item.tier || item.rarity || 'common').toLowerCase();
  const color = TIER_COLORS[tier] ?? WHITE;
  const blocks: TextLine[][] = [];

  const combat: TextLine[] = [];
  if (item.attackSpeed) {
    const speed = ATTACK_SPEEDS[item.attackSpeed] ?? humanize(item.attackSpeed);
    combat.push({ segments: [{ text: `${speed} Attack Speed`, color: GRAY }] });
  }
  combat.push(...baseLines(item));
  blocks.push(combat);
  blocks.push(requirementLines(item));
  blocks.push(...identificationGroups(item.identifications));
  blocks.push(majorIdLines(item.majorIds));

  const footer: TextLine[] = [];
  if (item.powderSlots) {
    footer.push({ segments: [{ text: `[0/${item.powderSlots}] Powder Slots`, color: GRAY }] });
  }
  footer.push({ segments: [{ text: `${capitalize(tier)} Item`, color }] });
  if (item.restriction === 'untradable') {
    footer.push({ segments: [{ text: 'Untradable Item', color: NEGATIVE }] });
  }
  blocks.push(footer);

  if (item.lore) {
    blocks.push(trimBlankLines(parseWynnHtml(item.lore)));
  }

  return {
    kind: 'item',
    name: item.displayName || item.internalName || 'Unknown',
    color,
    blocks: blocks.filter((block) => block.length > 0),
  };
}
