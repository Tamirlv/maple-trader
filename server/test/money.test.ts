import { describe, it, expect } from 'vitest';
import { verdict, splitCost } from '../src/money.js';

const DEX = 2040510;
const LUK = 2040518;
// Spec worked example: DEX 10% @ 20,000 x2 + LUK 10% @ 28,999 x1 = 68,999
const bundle = [
  { scrollId: DEX, qty: 2, unitValue: 20000 },
  { scrollId: LUK, qty: 1, unitValue: 28999 },
];

describe('verdict', () => {
  it('good deal at 45,000 with a 70% target', () => {
    expect(verdict(68999, 45000, 70)).toEqual({ maxPay: 48299, profit: 23999, profitPct: 53, good: true });
  });
  it('too expensive at 55,000', () => {
    expect(verdict(68999, 55000, 70).good).toBe(false);
  });
  it('exactly maxPay is still a good deal', () => {
    expect(verdict(68999, 48299, 70).good).toBe(true);
  });
});

describe('splitCost', () => {
  it('splits the asking price by market value', () => {
    const out = splitCost(bundle, 45000);
    expect(out.find((l) => l.scrollId === DEX)!.unitCost).toBeCloseTo(13043.67, 1);
    expect(out.find((l) => l.scrollId === LUK)!.unitCost).toBeCloseTo(18912.67, 1);
    expect(out.reduce((s, l) => s + l.qty * l.unitCost, 0)).toBeCloseTo(45000, 6);
  });
  it('splits evenly per scroll when nothing has a price', () => {
    const out = splitCost(
      [
        { scrollId: 1, qty: 2, unitValue: 0 },
        { scrollId: 2, qty: 1, unitValue: 0 },
      ],
      300,
    );
    expect(out.map((l) => l.unitCost)).toEqual([100, 100]);
  });
});
