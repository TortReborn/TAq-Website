import { describe, expect, it } from 'vitest';
import { calculateEffectiveHP, calculateTotalDamage, calculateTotalHP, calculateTowerDPS, getDefenseDisplay } from './tower-stats';

describe('tower stats', () => {
  it('uses the displayed damage range for DPS', () => {
    expect(calculateTotalDamage(4, 0, false, 0)).toEqual({ min: 2600, max: 3900 });
    expect(calculateTowerDPS(4, 4, 0, false, 0)).toEqual({ min: 4186, max: 6279 });
  });

  it('includes direct connections in both HQ bonuses and floors effective health', () => {
    expect(calculateTotalHP(11, 2, true, 1)).toBe(10152000);
    expect(calculateEffectiveHP(0, 0, 0, false, 0)).toBe(333333);
    expect(getDefenseDisplay(3)).toBe('62.5%');
  });
});
