import { describe, expect, it } from 'vitest';
import type { TerritoryVerboseData } from './connection-calculator';
import { headquartersIconWidth, productionIcons, productionIconLayout } from './territory-visuals';

const data = (resources: Partial<TerritoryVerboseData['resources']>): TerritoryVerboseData => ({
  resources: { emeralds: '9000', ore: '0', wood: '0', crops: '0', fish: '0', ...resources },
  'Trading Routes': [],
  Location: { start: [0, 0], end: [1, 1] },
  Guild: { uuid: '', name: '', prefix: '' },
  Acquired: '',
});

describe('map icons', () => {
  it('uses base production, doubled material icons and the Verge special cases', () => {
    expect(productionIcons('Detlas', data({ emeralds: '18000', crops: '3600' }))).toEqual(['emerald']);
    expect(productionIcons('Maltic Coast', data({ crops: '3600', fish: '3600' }))).toEqual(['maltic']);
    expect(productionIcons('Mixed', data({ ore: '3600', wood: '3600', crops: '3600', fish: '3600' }))).toEqual(['rainbow']);
    expect(productionIcons('Mine', data({ ore: '7200' }))).toEqual(['ore', 'ore']);
  });

  it('fits icons into the tile with consistent screen size', () => {
    expect(productionIconLayout(12, 12, 1, 2).visible).toBe(0);
    expect(productionIconLayout(800, 800, 0.2, 2).visible).toBe(0);
    expect(productionIconLayout(80, 80, 0.5, 2)).toMatchObject({ size: 29, visible: 2 });
    expect(productionIconLayout(80, 80, 2, 2).size * 2).toBe(27);
    expect(headquartersIconWidth(64, 64, 2)).toBe(16);
    expect(headquartersIconWidth(7, 10, 1)).toBe(5);
  });
});
