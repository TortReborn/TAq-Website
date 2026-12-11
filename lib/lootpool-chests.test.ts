import { describe, expect, it } from 'vitest';
import { buildLootChests, lootIconKey, shinyTrackersByItem } from './lootpool-chests';
import { lootRewardDisplayName } from './lootpool-names';

describe('lootRewardDisplayName', () => {
  it.each([
    ['AIR 4', 'Air Powder IV'],
    ['THUNDER 6', 'Thunder Powder VI'],
    ['CORKIAN AMPLIFIER 3', 'Corkian Amplifier III'],
    ['CORKIAN INSULATOR', 'Corkian Insulator'],
    ['MOUNT_FOOD heartyKibble2', 'Hearty Kibble II'],
    ['MOUNT_FOOD nosweatNuggets', 'Nosweat Nuggets'],
    ['GROOT IngredientBag2', 'Ingredient Bag II'],
    ['FRUMA RiftModeTrinket', 'Rift Mode Trinket'],
    ["§4Broken Galleon's Graveyard Key", "Broken Galleon's Graveyard Key"],
    ['Olympic', 'Olympic'],
    ['Aspect of the Amphibian', 'Aspect of the Amphibian'],
  ])('%s -> %s', (raw, expected) => {
    expect(lootRewardDisplayName(raw)).toBe(expected);
  });
});

describe('lootIconKey', () => {
  it('finds gear, tiered extras and broken keys', () => {
    expect(lootIconKey('Olympic')).toBeTruthy();
    expect(lootIconKey('Corkian Amplifier III')).toBe(lootIconKey('Corkian Amplifier'));
    expect(lootIconKey('Hearty Kibble II')).toBe(lootIconKey('Hearty Kibble'));
    expect(lootIconKey('Broken Ice Barrows Key')).toBe(lootIconKey('Broken Dungeon Key'));
    expect(lootIconKey('Air Powder IV')).not.toBe(lootIconKey('Air Powder I'));
    expect(lootIconKey('Not A Real Item')).toBeNull();
  });
});

describe('buildLootChests', () => {
  const pools = [
    {
      type: 'CAMP',
      name: 'The Corkus Traversal',
      rewards: [
        { name: 'Emerald Block', type: 'CURRENCY', tier: null, amount: 28 },
        { name: 'Some Unique', type: 'ITEM', tier: 'UNIQUE', amount: 1 },
        { name: 'Olympic', type: 'ITEM', tier: 'MYTHIC', amount: 1 },
        { name: 'Fatal', type: 'ITEM', tier: 'MYTHIC', amount: 1, shiny: true },
        { name: 'Fatal', type: 'ITEM', tier: 'MYTHIC', amount: 1 },
      ],
    },
    { type: 'RAID', name: 'The Wartorn Palace', rewards: [] },
    { type: 'RAID', name: 'The Nameless Anomaly', rewards: [] },
    { type: 'DUNGEON', name: 'Ignored', rewards: [] },
  ];

  it('orders camp rewards shiny first, then by tier, without stacking shiny variants', () => {
    const { lootruns } = buildLootChests(pools, { Fatal: 'Raids Won' });
    expect(lootruns).toHaveLength(1);
    expect(lootruns[0].items.map((item) => item.name)).toEqual(['Fatal', 'Olympic', 'Some Unique', 'Emerald Block']);
    expect(lootruns[0].items[0]).toMatchObject({ shiny: true, shinyTracker: 'Raids Won', tier: 'mythic', amount: 1 });
    expect(lootruns[0].items[3]).toMatchObject({ tier: null, amount: 28, type: 'currency' });
  });

  it('preserves explicit amounts and combines repeat slots', () => {
    const { lootruns: [camp] } = buildLootChests([{
      type: 'CAMP',
      name: 'The Corkus Traversal',
      rewards: [
        { name: 'Corkian Simulator', amount: 2 },
        { name: 'Pink Ward', type: 'WARD' },
        { name: 'Pink Ward', type: 'WARD' },
        { name: 'Grandmother', tier: 'MYTHIC' },
      ],
    }]);

    expect(camp.items.map(({ name, amount }) => [name, amount])).toEqual([
      ['Grandmother', 1], ['Corkian Simulator', 2], ['Pink Ward', 2],
    ]);
  });

  it('keeps the two Canyon camps distinct and in Wynncraft order', () => {
    const { lootruns } = buildLootChests([
      { type: 'CAMP', name: 'Unknown camp' },
      { type: 'CAMP', name: 'The Corkus Traversal' },
      { type: 'CAMP', name: 'Canyon of the Lost Excursion (North)' },
      { type: 'CAMP', name: 'Canyon of the Lost Excursion (South)' },
    ]);
    expect(lootruns.map(({ name }) => name)).toEqual([
      'Canyon of the Lost Excursion (South)',
      'Canyon of the Lost Excursion (North)',
      'The Corkus Traversal',
      'Unknown camp',
    ]);
  });

  it('keeps raids in the guild order', () => {
    const { raids } = buildLootChests(pools);
    expect(raids.map((raid) => raid.name)).toEqual(['The Nameless Anomaly', 'The Wartorn Palace']);
  });
});

describe('shinyTrackersByItem', () => {
  it('reads both cached nori shapes', () => {
    expect(shinyTrackersByItem({
      data: [{ region_items: [{ group: 'Shiny', loot_items: [{ name: 'Olympic', shinyStat: { statType: { displayName: 'Mobs Killed' } } }] }] }],
    })).toEqual({ Olympic: 'Mobs Killed' });
    expect(shinyTrackersByItem({ Loot: { SE: { Shiny: { Item: 'Hero', Tracker: 'Chests Opened' } } } })).toEqual({ Hero: 'Chests Opened' });
    expect(shinyTrackersByItem(null)).toEqual({});
  });
});
