import { describe, it, expect } from 'vitest';
import { defaultDb } from '../src/store.js';
import { scrollHistory } from '../src/scrollHistory.js';
import type { Db } from '../src/types.js';

const A = 1;
const B = 2;

function db(): Db {
  const d = defaultDb();
  d.trades.push(
    // A alone, paid 1000 for 2
    { id: 't1', createdAt: '2026-11-09T10:00:00Z', status: 'done', lines: [{ scrollId: A, qty: 2, unitValue: 800 }], totalValue: 1600, askingPrice: 1000, doneAt: '2026-11-09T10:00:00Z' },
    // A with B, paid 3000; A worth 1000, B worth 3000 -> A costs 750
    { id: 't2', createdAt: '2026-11-09T11:00:00Z', status: 'done', lines: [{ scrollId: A, qty: 1, unitValue: 1000 }, { scrollId: B, qty: 1, unitValue: 3000 }], totalValue: 4000, askingPrice: 3000, doneAt: '2026-11-09T11:00:00Z' },
    // only B
    { id: 't3', createdAt: '2026-11-09T12:00:00Z', status: 'done', lines: [{ scrollId: B, qty: 1, unitValue: 3000 }], totalValue: 3000, askingPrice: 2000, doneAt: '2026-11-09T12:00:00Z' },
    // a draft with A is not history
    { id: 't4', createdAt: '2026-11-09T13:00:00Z', status: 'draft', lines: [{ scrollId: A, qty: 5, unitValue: 800 }], totalValue: 4000, askingPrice: null, doneAt: null },
  );
  d.lots.push({ id: 'l9', scrollId: A, qty: 1, unitCost: 0, source: 'found', addedAt: '2026-11-09T09:00:00Z', tradeId: null });
  d.sales.push(
    { id: 's1', createdAt: '2026-11-09T14:00:00Z', lines: [{ scrollId: A, qty: 1, unitCost: 500, lotId: 'x' }, { scrollId: A, qty: 1, unitCost: 500, lotId: 'y' }], salePrice: 1800, totalCost: 1000, profit: 800 },
    { id: 's2', createdAt: '2026-11-09T15:00:00Z', lines: [{ scrollId: A, qty: 1, unitCost: 750 }, { scrollId: B, qty: 1, unitCost: 2250 }], salePrice: 5000, totalCost: 3000, profit: 2000 },
    { id: 's3', createdAt: '2026-11-09T16:00:00Z', lines: [{ scrollId: B, qty: 1, unitCost: 2000 }], salePrice: 3500, totalCost: 2000, profit: 1500 },
  );
  return d;
}

describe('scrollHistory', () => {
  it('lists buys, added items and sales of one scroll, newest first', () => {
    const h = scrollHistory(db(), A);
    expect(h.events.map((e) => `${e.kind}@${e.at.slice(11, 13)}`)).toEqual(['sold@15', 'sold@14', 'bought@11', 'bought@10', 'added@09']);
  });

  it('gives each buy its share of the price', () => {
    const [, , withB, alone] = scrollHistory(db(), A).events;
    expect(alone).toMatchObject({ kind: 'bought', qty: 2, unitCost: 500, paid: 1000, withOthers: false });
    expect(withB).toMatchObject({ kind: 'bought', qty: 1, unitCost: 750, paid: 3000, withOthers: true });
  });

  it('adds up a sale from several purchases, and shows price and profit only when the scroll was sold alone', () => {
    const [mixed, alone] = scrollHistory(db(), A).events;
    expect(alone).toMatchObject({ kind: 'sold', qty: 2, cost: 1000, salePrice: 1800, withOthers: false, profit: 800 });
    expect(mixed).toMatchObject({ kind: 'sold', qty: 1, cost: 750, salePrice: 5000, withOthers: true, profit: null });
  });

  it('includes scrolls added with "Add items"', () => {
    const added = scrollHistory(db(), A).events.at(-1);
    expect(added).toMatchObject({ kind: 'added', qty: 1, unitCost: 0, source: 'found' });
  });

  it('sums how many were bought and sold', () => {
    expect(scrollHistory(db(), A).summary).toEqual({ bought: 4, sold: 3 });
  });

  it('shows scrolls added with "Add items" and already sold as one "added earlier" row, so the counts add up', () => {
    const d = db();
    // 3 bought + 1 found = 4, plus 3 sold... now hold 0 more after selling 2 extra that came from a used-up found purchase
    d.sales.push({ id: 's4', createdAt: '2026-11-09T17:00:00Z', lines: [{ scrollId: A, qty: 2, unitCost: 0, lotId: 'gone' }], salePrice: 900, totalCost: 0, profit: 900 });
    // held now: lot l9 (1). bought 3 + held-added 1 = 4; sold 5; held 1 -> had 6, so 2 came from somewhere else
    const h = scrollHistory(d, A);
    expect(h.events.at(-1)).toMatchObject({ kind: 'added', qty: 2, unitCost: null, source: 'found' });
    expect(h.summary).toEqual({ bought: 6, sold: 5 });
  });

  it('is empty for a scroll never traded', () => {
    expect(scrollHistory(db(), 999)).toEqual({ events: [], summary: { bought: 0, sold: 0 } });
  });
});
