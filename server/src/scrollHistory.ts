import { splitCost } from './money.js';
import type { Db, Lot } from './types.js';

export type ScrollEvent =
  | { kind: 'bought'; at: string; qty: number; unitCost: number; paid: number; withOthers: boolean }
  | { kind: 'added'; at: string; qty: number; unitCost: number | null; source: Lot['source']; note?: string }
  | { kind: 'sold'; at: string; qty: number; cost: number; salePrice: number; withOthers: boolean; profit: number | null };

export interface ScrollHistory {
  events: ScrollEvent[];
  summary: { bought: number; sold: number };
}

/**
 * Every buy and sale of one scroll, newest first.
 * A buy's cost is its share of the trade price (same split as when it was bought).
 * A sale's profit is shown only when the scroll was sold on its own; mixed sales don't say what each scroll went for.
 * "Added" covers scrolls from Add items that you still hold (used-up ones aren't kept).
 */
export function scrollHistory(db: Db, scrollId: number): ScrollHistory {
  const events: ScrollEvent[] = [];

  for (const t of db.trades) {
    if (t.status !== 'done' || !t.doneAt || t.askingPrice === null) continue;
    const mine = splitCost(t.lines, t.askingPrice).filter((c) => c.scrollId === scrollId);
    if (mine.length === 0) continue;
    const qty = mine.reduce((s, c) => s + c.qty, 0);
    const cost = mine.reduce((s, c) => s + c.qty * c.unitCost, 0);
    events.push({ kind: 'bought', at: t.doneAt, qty, unitCost: cost / qty, paid: t.askingPrice, withOthers: t.lines.some((l) => l.scrollId !== scrollId) });
  }

  for (const l of db.lots) {
    if (l.scrollId !== scrollId || l.source === 'trade') continue;
    events.push({ kind: 'added', at: l.addedAt, qty: l.qty, unitCost: l.unitCost, source: l.source, ...(l.note ? { note: l.note } : {}) });
  }

  for (const s of db.sales) {
    const mine = s.lines.filter((l) => l.scrollId === scrollId);
    if (mine.length === 0) continue;
    const qty = mine.reduce((n, l) => n + l.qty, 0);
    const cost = mine.reduce((n, l) => n + l.qty * l.unitCost, 0);
    const withOthers = s.lines.some((l) => l.scrollId !== scrollId);
    events.push({ kind: 'sold', at: s.createdAt, qty, cost, salePrice: s.salePrice, withOthers, profit: withOthers ? null : s.salePrice - cost });
  }

  // Scrolls from "Add items" that were sold since aren't stored anymore. Whatever was sold or is held
  // beyond what the buys and stored added items explain came from there: show it as one row, oldest.
  const count = (k: ScrollEvent['kind']) => events.filter((e) => e.kind === k).reduce((n, e) => n + e.qty, 0);
  const held = db.lots.filter((l) => l.scrollId === scrollId).reduce((n, l) => n + l.qty, 0);
  const unexplained = count('sold') + held - count('bought') - count('added');
  if (unexplained > 0) {
    events.push({ kind: 'added', at: '', qty: unexplained, unitCost: null, source: 'found', note: 'Added earlier (sold since)' });
  }

  // Newest first. At the same moment, a sale comes after the buy, so it goes first.
  const order = new Map(events.map((e, i) => [e, i]));
  events.sort((a, b) => b.at.localeCompare(a.at) || order.get(b)! - order.get(a)!);
  const sum = (k: ScrollEvent['kind'][]) => events.filter((e) => k.includes(e.kind)).reduce((n, e) => n + e.qty, 0);
  return { events, summary: { bought: sum(['bought', 'added']), sold: sum(['sold']) } };
}
