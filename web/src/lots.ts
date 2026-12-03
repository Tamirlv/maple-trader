import type { Lot } from './api';

/**
 * Cost of a sale before it's saved: chosen purchases first (picks: lotId -> qty),
 * then `fifoQty` from the oldest purchases. Same rule as the server. `lots` is oldest first.
 */
export function saleCost(lots: Lot[], fifoQty: number, picks: Record<string, number>): number {
  let cost = 0;
  const left = new Map(lots.map((l) => [l.id, l.qty]));
  for (const l of lots) {
    const n = Math.min(picks[l.id] ?? 0, left.get(l.id)!);
    cost += n * l.unitCost;
    left.set(l.id, left.get(l.id)! - n);
  }
  let rest = fifoQty;
  for (const l of lots) {
    const n = Math.min(rest, left.get(l.id)!);
    cost += n * l.unitCost;
    rest -= n;
  }
  return cost;
}

const SOURCE: Record<Lot['source'], string> = { trade: 'Trade', found: 'Found', paid: 'Added (paid)' };

/** "9 Nov, 12:05 · Trade", or "<note> · Found" when the date isn't known. */
export function lotLabel(lot: Lot): string {
  const when = lot.note ?? new Date(lot.addedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `${when} · ${SOURCE[lot.source]}`;
}

/** What `qty` scrolls sell for at the market price, or null when there is no price yet. */
export function marketTotal(qty: number, price: { typical: number } | null | undefined): number | null {
  return price ? qty * price.typical : null;
}

/** The whole sale's price: a typed price is either per scroll ("each") or for all of them ("total"). */
export function saleTotal(price: number | null, qty: number, mode: 'each' | 'total'): number | null {
  if (!price) return null;
  return mode === 'each' ? price * qty : price;
}
