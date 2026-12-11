import { describe, expect, it } from 'vitest';
import { buildAspectTooltip, buildWeeklyLoot, parseGambits, parseLegacyText, pricedNames } from './lootpool-weekly';
import { lineText } from './wynn-text';

const pools = [
  {
    name: 'Silent Expanse Expedition',
    type: 'CAMP',
    rewards: [
      { name: 'Guardian', type: 'ITEM', tier: 'MYTHIC', shiny: true },
      { name: 'Guardian', type: 'ITEM', tier: 'MYTHIC' },
      { name: 'Cataclysm', type: 'ITEM', tier: 'MYTHIC' },
      { name: 'Some Fabled', type: 'ITEM', tier: 'FABLED' },
      { name: 'CORKIAN INSULATOR', type: 'ITEM', tier: null },
      { name: 'Green Ward', type: 'WARD', tier: null, amount: 3 },
    ],
  },
  {
    name: 'The Nameless Anomaly',
    type: 'RAID',
    rewards: [
      { name: 'Aspect of the Megaphone', type: 'ASPECT', tier: 'LEGENDARY' },
      { name: "Ritualist's Embodiment of the Ancestral Avatar", type: 'ASPECT', tier: 'MYTHIC' },
      { name: 'Aspect of the Artisan', type: 'ASPECT', tier: 'FABLED' },
      { name: 'Seismic Tome of Combat Mastery III', type: 'TOME', tier: 'MYTHIC' },
      { name: 'Purple Ward', type: 'WARD', tier: null },
      { name: 'CORKIAN AMPLIFIER 3', type: 'ITEM', tier: null },
    ],
  },
];

describe('buildWeeklyLoot', () => {
  const payload = buildWeeklyLoot(pools, {
    items: [{ displayName: 'Cataclysm', type: 'weapon', subType: 'dagger', tier: 'mythic', icon: { value: { name: 'dagger.thunder3' } } }],
    aspects: [{ name: 'Aspect of the Artisan', rarity: 'fabled', requiredClass: 'shaman', tiers: {} }],
    trackers: { Guardian: 'Boss Altars Won' },
    gambitResetsAt: 1,
  });

  it('keeps mythics for camps with wards and corkians as extras', () => {
    const [camp] = payload.lootruns;
    expect(camp.entries.map((entry) => entry.name)).toEqual(['Guardian', 'Cataclysm']);
    expect(camp.entries[0].shiny).toEqual({ tracker: 'Boss Altars Won' });
    expect(camp.entries[1].icon).toBe('/images/mythics/dagger.thunder3.png');
    expect(camp.entries[1].tooltip.kind).toBe('item');
    expect(camp.entries[0].tooltip.kind).toBe('note');
    expect(camp.extras.map((entry) => [entry.name, entry.amount, entry.icon])).toEqual([
      ['Corkian Insulator', 1, '/images/mythics/insulator.png'],
      ['Green Ward', 3, '/images/wards/green_ward.png'],
    ]);
    expect(camp.emblem).toBeNull();
  });

  it('keeps aspects for raids, sorted by rarity, with wards as extras', () => {
    const [raid] = payload.raids;
    expect(raid.entries.map((entry) => entry.name)).toEqual([
      "Ritualist's Embodiment of the Ancestral Avatar",
      'Aspect of the Artisan',
      'Aspect of the Megaphone',
    ]);
    expect(raid.entries[1].icon).toBe('/images/raids/aspect_shaman.png');
    expect(raid.entries.every((entry) => !entry.priced)).toBe(true);
    expect(raid.emblem).toBe('/images/raids/TNA.png');
    expect(raid.extras.map((entry) => entry.name)).toEqual(['Purple Ward']);
  });

  it('lists every priced name once, with the shiny variant separate', () => {
    expect(pricedNames(payload)).toEqual([
      { name: 'Guardian', shiny: true },
      { name: 'Cataclysm', shiny: false },
      { name: 'Corkian Insulator', shiny: false },
      { name: 'Green Ward', shiny: false },
      { name: 'Purple Ward', shiny: false },
    ]);
  });
});

describe('buildAspectTooltip', () => {
  it('orders tiers and marks what changed from the previous tier', () => {
    const tooltip = buildAspectTooltip({
      name: 'Aspect of the Comet',
      rarity: 'legendary',
      requiredClass: 'mage',
      tiers: {
        2: { threshold: 5, description: ["<span style='color:#AAAAAA'>Deal </span><span style='color:#FFFFFF'>+20%</span>"] },
        1: { threshold: 1, description: ["<span style='color:#AAAAAA'>Deal </span><span style='color:#FFFFFF'>+10%</span>"] },
      },
    });
    expect(tooltip.tiers.map((tier) => tier.threshold)).toEqual([1, 5]);
    expect(tooltip.tiers[0].lines[0].segments.some((segment) => segment.changed)).toBe(false);
    expect(tooltip.tiers[1].lines[0].segments.find((segment) => segment.changed)?.text).toBe('+20%');
  });
});

describe('gambits', () => {
  it('reads Wynnventory gambits with legacy colour codes', () => {
    const [gambit] = parseGambits({ gambits: [{ name: "§cAnemic's Gambit", description: ['§7Your §cHealth§7 is halved.'] }] });
    expect(gambit.name).toBe("Anemic's Gambit");
    expect(lineText(gambit.lines[0])).toBe('Your Health is halved.');
    expect(gambit.lines[0].segments[1]).toEqual({ text: 'Health', color: '#ff5555' });
  });

  it('skips entries without a name and unexpected payloads', () => {
    expect(parseGambits({ gambits: [{ name: 'Farsighted Gambit' }, { description: ['x'] }, 4, null] })
      .map((gambit) => gambit.name)).toEqual(['Farsighted Gambit']);
    expect(parseGambits({ gambits: [] })).toEqual([]);
    expect(parseGambits(null)).toEqual([]);
  });

  it('parses bold and reset codes', () => {
    const [line] = parseLegacyText('§lBold§r plain');
    expect(line.segments).toEqual([{ text: 'Bold', color: '#aaaaaa', bold: true }, { text: ' plain', color: '#aaaaaa' }]);
  });
});
