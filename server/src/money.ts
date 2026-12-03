import type { Holding, Lot, SaleLine, TradeLine } from './types.js';

export class OversellError extends Error {}

export interface CostItem {
  scrollId: number;
  qty: number;
  unitCost: number;
}

export function verdict(totalValue: number, askingPrice: number, targetPct: number) {
  const maxPay = Math.round((totalValue * targetPct) / 100);
  const profit = Math.round(totalValue - askingPrice);
  const profitPct = Math.round((profit / askingPrice) * 100);
  return { maxPay, profit, profitPct, good: askingPrice <= maxPay };
}

/** Spread what was paid across the bundle by market value (evenly if nothing has a value). */
export function splitCost(lines: TradeLine[], askingPrice: number): CostItem[] {
  const totalValue = lines.reduce((s, l) => s + l.qty * l.unitValue, 0);
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  return lines.map((l) => ({
    scrollId: l.scrollId,
    qty: l.qty,
    unitCost: totalValue === 0 ? askingPrice / totalQty : (l.unitValue * askingPrice) / totalValue,
  }));
}

/** Oldest purchase first. Sorting is stable, so purchases from the same moment keep the order they were added. */
const byAge = (a: Lot, b: Lot) => a.addedAt.localeCompare(b.addedAt);

/** Record each item as its own purchase. Returns a new array. */
export function addLots(
  lots: Lot[],
  items: CostItem[],
  meta: { source: Lot['source']; addedAt: string; tradeId: string | null },
  newId: () => string,
): Lot[] {
  return [...lots, ...items.map((i) => ({ id: newId(), scrollId: i.scrollId, qty: i.qty, unitCost: i.unitCost, ...meta }))];
}

/**
 * Take sold scrolls out of the purchases. Lines with a lotId take from that purchase;
 * the rest take from the oldest purchases first. Throws OversellError if anything is short.
 */
export function sellFromLots(
  lots: Lot[],
  lines: { scrollId: number; qty: number; lotId?: string }[],
  salePrice: number,
): { lots: Lot[]; saleLines: SaleLine[]; totalCost: number; profit: number } {
  const out = lots.map((l) => ({ ...l }));
  const saleLines: SaleLine[] = [];
  const take = (lot: Lot, qty: number) => {
    lot.qty -= qty;
    saleLines.push({ scrollId: lot.scrollId, qty, unitCost: lot.unitCost, lotId: lot.id });
  };

  for (const line of lines.filter((l) => l.lotId)) {
    const lot = out.find((l) => l.id === line.lotId && l.scrollId === line.scrollId);
    if (!lot || line.qty > lot.qty) {
      throw new OversellError(`That purchase has ${lot?.qty ?? 0} left but you tried to sell ${line.qty}`);
    }
    take(lot, line.qty);
  }
  for (const line of lines.filter((l) => !l.lotId)) {
    const mine = out.filter((l) => l.scrollId === line.scrollId && l.qty > 0).sort(byAge);
    const held = mine.reduce((s, l) => s + l.qty, 0);
    if (line.qty > held) throw new OversellError(`You hold ${held} of scroll ${line.scrollId} but tried to sell ${line.qty}`);
    let left = line.qty;
    for (const lot of mine) {
      if (left === 0) break;
      const n = Math.min(left, lot.qty);
      take(lot, n);
      left -= n;
    }
  }

  const cost = saleLines.reduce((s, l) => s + l.qty * l.unitCost, 0);
  return {
    lots: out.filter((l) => l.qty > 0),
    saleLines,
    totalCost: Math.round(cost),
    profit: Math.round(salePrice - cost),
  };
}

/** My Items rows: one per scroll, total qty, average cost, purchases oldest first. */
export function groupLots(lots: Lot[]): Holding[] {
  const map = new Map<number, Lot[]>();
  for (const l of lots) map.set(l.scrollId, [...(map.get(l.scrollId) ?? []), l]);
  return [...map.entries()].map(([scrollId, ls]) => {
    const qty = ls.reduce((s, l) => s + l.qty, 0);
    return { scrollId, qty, avgCost: ls.reduce((s, l) => s + l.qty * l.unitCost, 0) / qty, lots: [...ls].sort(byAge) };
  });
}
