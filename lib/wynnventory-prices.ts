export type MarketPrice = {
  lowest: number | null;
  average: number | null;
  unidLowest: number | null;
  unidAverage: number | null;
};

type PriceResponse = {
  lowest_price?: number | null;
  average_price?: number | null;
  average_mid_80_percent_price?: number | null;
  unidentified_lowest_price?: number | null;
  unidentified_average_price?: number | null;
  unidentified_average_mid_80_percent_price?: number | null;
};

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

export function marketPrice(response: unknown): MarketPrice | null {
  if (!response || typeof response !== 'object') return null;
  const price = response as PriceResponse;
  const lowest = finite(price.lowest_price);
  if (lowest === null) return null;
  return {
    lowest,
    average: finite(price.average_mid_80_percent_price) ?? finite(price.average_price),
    unidLowest: finite(price.unidentified_lowest_price),
    unidAverage: finite(price.unidentified_average_mid_80_percent_price) ?? finite(price.unidentified_average_price),
  };
}

const EMERALD = 1;
const EMERALD_BLOCK = 64 * EMERALD;
const LIQUID_EMERALD = 64 * EMERALD_BLOCK;
const STACK = 64 * LIQUID_EMERALD;

function trimmed(value: number, digits: number) {
  return value.toFixed(digits).replace(/\.?0+$/, '');
}

export function formatEmeralds(amount: number): string {
  if (amount >= STACK) return `${trimmed(amount / STACK, amount >= 10 * STACK ? 1 : 2)} stx`;
  if (amount >= LIQUID_EMERALD) return `${trimmed(amount / LIQUID_EMERALD, amount >= 10 * LIQUID_EMERALD ? 0 : 1)} le`;
  if (amount >= EMERALD_BLOCK) return `${Math.round(amount / EMERALD_BLOCK)} eb`;
  return `${amount} e`;
}

export const WARD_SET = [
  'Red Ward',
  'Orange Ward',
  'Yellow Ward',
  'Green Ward',
  'Blue Ward',
  'Purple Ward',
  'Pink Ward',
];

export type WardSetPrice = {
  wards: { name: string; lowest: number | null }[];
  total: number;
  priced: number;
};

export function wardSetPrice(prices: Record<string, MarketPrice | null>): WardSetPrice {
  const wards = WARD_SET.map((name) => ({ name, lowest: prices[name]?.lowest ?? null }));
  const priced = wards.filter((ward) => ward.lowest !== null);
  return { wards, total: priced.reduce((sum, ward) => sum + (ward.lowest ?? 0), 0), priced: priced.length };
}

export function priceKey(name: string, shiny = false) {
  return shiny ? `${name}|shiny` : name;
}
