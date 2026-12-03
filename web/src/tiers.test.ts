import { describe, it, expect } from 'vitest';
import { pctForTotal, offerUpTo } from './tiers';

const TIERS = [
  { from: 0, pct: 70 },
  { from: 50_000, pct: 75 },
  { from: 200_000, pct: 80 },
  { from: 500_000, pct: 85 },
  { from: 1_000_000, pct: 90 },
];

describe('price levels by trade total', () => {
  it('picks the level the whole trade falls in', () => {
    expect(pctForTotal(20_000, TIERS)).toBe(70);
    expect(pctForTotal(49_999, TIERS)).toBe(70);
    expect(pctForTotal(50_000, TIERS)).toBe(75);
    expect(pctForTotal(300_000, TIERS)).toBe(80);
    expect(pctForTotal(999_999, TIERS)).toBe(85);
    expect(pctForTotal(1_000_000, TIERS)).toBe(90);
    expect(pctForTotal(5_000_000, TIERS)).toBe(90);
  });

  it('works out the most to offer from the total', () => {
    expect(offerUpTo(20_000, TIERS)).toBe(14_000);
    expect(offerUpTo(1_000_000, TIERS)).toBe(900_000);
    expect(offerUpTo(0, TIERS)).toBe(0);
  });

  it('does not care about the order the levels are stored in', () => {
    expect(pctForTotal(60_000, [...TIERS].reverse())).toBe(75);
  });
});
