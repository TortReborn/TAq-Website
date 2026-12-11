import { describe, expect, it } from 'vitest';
import { calculateEffectiveHP, calculateTotalDamage, calculateTotalHP, calculateTowerDPS, getDefenseDisplay, TOWER_STATS } from './tower-stats';

describe('tower stats', () => {
  it('uses the corrected base HP for levels 7–11', () => {
    expect(TOWER_STATS.health.slice(7)).toEqual([1860000, 2220000, 2580000, 2940000, 3300000]);
  });

  it('uses the displayed damage range for DPS', () => {
    expect(calculateTotalDamage(4, 0, false, 0)).toEqual({ min: 2600, max: 3900 });
    expect(calculateTowerDPS(4, 4, 0, false, 0)).toEqual({ min: 4186, max: 6279 });
  });

  it('includes direct connections in both HQ bonuses and floors effective health', () => {
    expect(calculateTotalHP(11, 2, true, 1)).toBe(11880000);
    expect(calculateEffectiveHP(0, 0, 0, false, 0)).toBe(333333);
    expect(getDefenseDisplay(3)).toBe('62.5%');
  });
});
