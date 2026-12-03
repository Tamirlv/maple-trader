import { describe, it, expect } from 'vitest';
import { saleCost, lotLabel, marketTotal, saleTotal } from './lots';
import type { Lot } from './api';

const lot = (id: string, qty: number, unitCost: number, addedAt: string, extra: Partial<Lot> = {}): Lot => ({
  id, scrollId: 1, qty, unitCost, source: 'trade', addedAt, tradeId: 't', ...extra,
});
// already sorted oldest first, as the server sends them
const lots = [lot('a', 2, 2428, '2026-11-09T10:00:00Z'), lot('b', 3, 0, '2026-11-09T11:00:00Z', { source: 'found' })];

describe('saleCost', () => {
  it('oldest first', () => {
    expect(saleCost(lots, 3, {})).toBe(2 * 2428);
  });
  it('chosen purchases first, the rest oldest first', () => {
    expect(saleCost(lots, 1, { b: 2 })).toBe(2428); // 2 found (0) + 1 oldest (2,428)
    expect(saleCost(lots, 2, { b: 3 })).toBe(2 * 2428);
  });
});

describe('lotLabel', () => {
  it('shows how it came in', () => {
    expect(lotLabel(lots[0])).toMatch(/Trade$/);
    expect(lotLabel(lots[1])).toMatch(/Found$/);
    expect(lotLabel(lot('c', 1, 5, 'x', { source: 'paid', tradeId: null }))).toMatch(/Added \(paid\)$/);
  });
  it('uses the note when the date is unknown', () => {
    expect(lotLabel(lot('d', 1, 0, '2026-11-09T13:00:00Z', { source: 'found', note: 'Added before' }))).toBe('Added before · Found');
  });
});

describe('marketTotal', () => {
  it('is qty times the market price', () => {
    expect(marketTotal(3, { typical: 8499 })).toBe(25497);
  });
  it('is null without a market price', () => {
    expect(marketTotal(2, null)).toBeNull();
    expect(marketTotal(2, undefined)).toBeNull();
  });
});

describe('saleTotal', () => {
  it('multiplies by the quantity when the price is per scroll', () => {
    expect(saleTotal(34999, 3, 'each')).toBe(104997);
  });
  it('keeps the price as is when it is for all of them', () => {
    expect(saleTotal(99999, 3, 'total')).toBe(99999);
  });
  it('is null without a price', () => {
    expect(saleTotal(null, 3, 'each')).toBeNull();
  });
});
