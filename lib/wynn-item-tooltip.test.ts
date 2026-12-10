import { describe, expect, it } from 'vitest';
import { buildItemTooltip, identificationGroups, statFormat } from './wynn-item-tooltip';
import { lineText } from './wynn-text';

const olympic = {
  displayName: 'Olympic',
  type: 'weapon',
  subType: 'relik',
  tier: 'mythic',
  attackSpeed: 'fast',
  averageDps: 850,
  requirements: { level: 93, classRequirement: 'shaman', agility: 105 },
  majorIds: { Lightweight: "<span style='color:#AAAAAA'>You no longer take fall damage.</span>" },
  powderSlots: 3,
  identifications: {
    airDamage: { min: 6, raw: 20, max: 26 },
    walkSpeed: { min: 11, raw: 35, max: 46 },
    airDefence: { min: 9, raw: 30, max: 39 },
    jumpHeight: { min: 2, raw: 6, max: 8 },
    rawAgility: 25,
    raw1stSpellCost: { min: -3, raw: -10, max: -13 },
    raw2ndSpellCost: { min: -3, raw: -10, max: -13 },
  },
  base: { baseAirDamage: { min: 325, raw: 325, max: 355 } },
};

describe('statFormat', () => {
  it.each([
    ['rawAgility', 'Agility', ''],
    ['raw1stSpellCost', '1st Spell Cost', ''],
    ['3rdSpellCost', '3rd Spell Cost', '%'],
    ['spellDamage', 'Spell Damage', '%'],
    ['rawElementalMainAttackDamage', 'Elemental Main Attack Damage', ''],
    ['thunderSpellDamage', 'Thunder Spell Damage', '%'],
    ['fireDefence', 'Fire Defence', '%'],
    ['lifeSteal', 'Life Steal', '/3s'],
    ['rawAttackSpeed', 'Attack Speed', ' tier'],
  ])('%s', (key, label, unit) => {
    expect(statFormat(key)).toEqual({ label, unit });
  });
});

describe('buildItemTooltip', () => {
  it('lays out an item the way the game tooltip does', () => {
    const tooltip = buildItemTooltip(olympic);
    expect(tooltip.color).toBe('#aa00aa');
    expect(tooltip.blocks.map((block) => block.map(lineText))).toEqual([
      ['Fast Attack Speed', '❋ Air Damage: 325-355', 'Average DPS: 850'],
      ['Class Req: Shaman/Skyseer', 'Combat Lv. Min: 93', 'Agility Min: 105'],
      ['-3 to -13 1st Spell Cost', '-3 to -13 2nd Spell Cost', '+25 Agility'],
      ['+6 to +26% Air Damage', '+9 to +39% Air Defence', '+2 to +8 Jump Height', '+11 to +46% Walk Speed'],
      ['+Lightweight: You no longer take fall damage.'],
      ['[0/3] Powder Slots', 'Mythic Item'],
    ]);
  });

  it('colours ranges by sign with a darker "to"', () => {
    const [spells] = identificationGroups({ raw1stSpellCost: { min: -3, max: -13 } });
    expect(spells[0].segments.slice(0, 3).map((segment) => segment.color)).toEqual(['#ff5555', '#aa0000', '#ff5555']);
  });
});
