import { describe, expect, it } from 'vitest';
import { formatEmeralds, marketPrice, wardSetPrice } from './wynnventory-prices';

describe('marketPrice', () => {
  it('reads current listings, preferring the trimmed average', () => {
    expect(marketPrice({
      lowest_price: 185400,
      average_price: 1042890.68,
      average_mid_80_percent_price: 860340.4,
      unidentified_lowest_price: 810024,
      unidentified_average_price: 987821.4,
      unidentified_average_mid_80_percent_price: 971706.44,
    })).toEqual({ lowest: 185400, average: 860340, unidLowest: 810024, unidAverage: 971706 });
  });

  it('returns null when there are no listings', () => {
    expect(marketPrice({})).toBeNull();
    expect(marketPrice(null)).toBeNull();
  });
});

describe('formatEmeralds', () => {
  it.each([
    [40, '40 e'],
    [4096, '1 le'],
    [21502, '5.2 le'],
    [560700, '2.14 stx'],
    [262144 * 12.34, '12.3 stx'],
    [64 * 20, '20 eb'],
  ])('%d', (amount, text) => {
    expect(formatEmeralds(amount)).toBe(text);
  });
});

describe('wardSetPrice', () => {
  it('adds up the wards that have listings and counts the rest', () => {
    const set = wardSetPrice({ 'Red Ward': { lowest: 100, average: null, unidLowest: null, unidAverage: null } });
    expect(set.total).toBe(100);
    expect(set.priced).toBe(1);
    expect(set.wards.find((ward) => ward.name === 'Blue Ward')?.lowest).toBeNull();
  });
});
