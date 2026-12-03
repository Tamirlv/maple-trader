import { describe, it, expect } from 'vitest';
import { addLots, sellFromLots, groupLots, OversellError } from '../src/money.js';
import type { Lot } from '../src/types.js';

const HAT = 2040002;
const DEX = 2040510;

function lot(id: string, scrollId: number, qty: number, unitCost: number, addedAt: string, source: Lot['source'] = 'trade'): Lot {
  return { id, scrollId, qty, unitCost, source, addedAt, tradeId: null };
}

const lots: Lot[] = [
  lot('b', HAT, 3, 0, '2026-11-09T11:00:00Z', 'found'),
  lot('a', HAT, 2, 2428, '2026-11-09T10:00:00Z'),
  lot('c', DEX, 1, 13000, '2026-11-09T12:00:00Z'),
];

describe('addLots', () => {
  it('adds one purchase per scroll, without touching existing ones', () => {
    const out = addLots([...lots], [{ scrollId: HAT, qty: 2, unitCost: 100 }], { source: 'paid', addedAt: 't', tradeId: null }, () => 'new');
    expect(out).toHaveLength(4);
    expect(out[3]).toEqual({ id: 'new', scrollId: HAT, qty: 2, unitCost: 100, source: 'paid', addedAt: 't', tradeId: null });
    expect(lots).toHaveLength(3);
  });
});

describe('sellFromLots', () => {
  it('sells the oldest purchase first', () => {
    const r = sellFromLots(lots, [{ scrollId: HAT, qty: 3 }], 15000);
    // 2 from lot a (oldest, 2,428 each) then 1 from lot b (found, 0)
    expect(r.saleLines).toEqual([
      { scrollId: HAT, qty: 2, unitCost: 2428, lotId: 'a' },
      { scrollId: HAT, qty: 1, unitCost: 0, lotId: 'b' },
    ]);
    expect(r.totalCost).toBe(4856);
    expect(r.profit).toBe(10144);
    expect(r.lots.find((l) => l.id === 'a')).toBeUndefined(); // used up, removed
    expect(r.lots.find((l) => l.id === 'b')!.qty).toBe(2);
  });

  it('sells from a chosen purchase', () => {
    const r = sellFromLots(lots, [{ scrollId: HAT, qty: 2, lotId: 'b' }], 10000);
    expect(r.saleLines).toEqual([{ scrollId: HAT, qty: 2, unitCost: 0, lotId: 'b' }]);
    expect(r.profit).toBe(10000);
    expect(r.lots.find((l) => l.id === 'a')!.qty).toBe(2);
  });

  it('chosen purchases are taken before oldest-first fills the rest', () => {
    const r = sellFromLots(lots, [{ scrollId: HAT, qty: 2 }, { scrollId: HAT, qty: 3, lotId: 'b' }], 1);
    // lot b is used up by the chosen line, so oldest-first takes from lot a
    expect(r.saleLines.map((l) => [l.lotId, l.qty])).toEqual([['b', 3], ['a', 2]]);
    expect(r.lots.filter((l) => l.scrollId === HAT)).toEqual([]);
  });

  it('does not change the input', () => {
    sellFromLots(lots, [{ scrollId: HAT, qty: 5 }], 1);
    expect(lots.find((l) => l.id === 'a')!.qty).toBe(2);
  });

  it('rejects selling more than held, or more than a chosen purchase has', () => {
    expect(() => sellFromLots(lots, [{ scrollId: HAT, qty: 6 }], 1)).toThrow(OversellError);
    expect(() => sellFromLots(lots, [{ scrollId: HAT, qty: 3, lotId: 'a' }], 1)).toThrow(OversellError);
    expect(() => sellFromLots(lots, [{ scrollId: HAT, qty: 1, lotId: 'c' }], 1)).toThrow(OversellError); // lot of another scroll
    expect(() => sellFromLots(lots, [{ scrollId: 999, qty: 1 }], 1)).toThrow(OversellError);
  });
});

describe('groupLots', () => {
  it('one row per scroll with total qty, average cost and purchases oldest first', () => {
    const g = groupLots(lots);
    const hat = g.find((h) => h.scrollId === HAT)!;
    expect(hat.qty).toBe(5);
    expect(hat.avgCost).toBeCloseTo((2 * 2428) / 5, 6);
    expect(hat.lots.map((l) => l.id)).toEqual(['a', 'b']);
    expect(g).toHaveLength(2);
  });
});
