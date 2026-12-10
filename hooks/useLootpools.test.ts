import { describe, expect, it } from 'vitest';
import { normalizeLootruns } from './useLootpools';

function payload(items: Array<{ name: string; amount?: number; type?: string }>, shiny?: string) {
  return {
    data: [{
      region: 'Corkus',
      timestamp: 'Wed, 10 Dec 2026 18:00:00 GMT',
      region_items: [
        ...(shiny ? [{ group: 'Shiny', loot_items: [{ name: shiny, shiny: true }] }] : []),
        { group: 'Mythic', loot_items: items },
      ],
    }],
  };
}

describe('normalizeLootruns amounts', () => {
  it('keeps an amount above 1 so the page can show a stack count', () => {
    const corkus = normalizeLootruns(payload([
      { name: 'Corkian Simulator', amount: 2, type: 'Simulator' },
      { name: 'Pink Ward', amount: 3, type: 'WARD' },
      { name: 'Grandmother', amount: 1 },
    ]))!.Loot!.Corkus;

    expect(corkus.Mythic).toEqual(['Corkian Simulator', 'Pink Ward', 'Grandmother']);
    expect(corkus.Amounts).toEqual({ 'Corkian Simulator': 2, 'Pink Ward': 3 });
  });

  it('adds up an item listed more than once', () => {
    const corkus = normalizeLootruns(payload([
      { name: 'Pink Ward', type: 'WARD' },
      { name: 'Pink Ward', type: 'WARD' },
    ]))!.Loot!.Corkus;

    expect(corkus.Mythic).toEqual(['Pink Ward']);
    expect(corkus.Amounts).toEqual({ 'Pink Ward': 2 });
  });

  it('leaves Amounts off when every item is a single slot, and never counts the shiny', () => {
    const corkus = normalizeLootruns(payload([{ name: 'Guardian' }], 'Guardian'))!.Loot!.Corkus;

    expect(corkus.Shiny?.Item).toBe('Guardian');
    expect(corkus.Amounts).toBeUndefined();
  });
});
