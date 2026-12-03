import type { Db, Lot } from './types.js';
import { addLots, sellFromLots, splitCost } from './money.js';
import { DEFAULT_TIERS } from './tiers.js';

const ADDED_NOTE = 'Added with "Add items" before purchases were tracked';

/**
 * Convert the old format (one averaged row per scroll in db.holdings) into purchases (db.lots).
 * Trades are saved with their prices, so they are rebuilt exactly; earlier sales are taken out
 * oldest-first; whatever is left over came from "Add items" and gets the leftover cost.
 * Returns true when it changed the data.
 */
export function migrateDb(db: Db, now: string, newId: () => string): boolean {
  // Price levels came after the single target %; older files get the defaults.
  let changed = false;
  if (!db.settings.targetTiers) {
    db.settings.targetTiers = DEFAULT_TIERS.map((t) => ({ ...t }));
    changed = true;
  }
  return migrateHoldings(db, now, newId) || changed;
}

function migrateHoldings(db: Db, now: string, newId: () => string): boolean {
  if (!db.holdings) {
    if (!db.lots) {
      db.lots = [];
      return true;
    }
    return false;
  }

  let lots: Lot[] = [];
  const trades = db.trades.filter((t) => t.status === 'done' && t.askingPrice).sort((a, b) => a.doneAt!.localeCompare(b.doneAt!));
  for (const t of trades) {
    lots = addLots(lots, splitCost(t.lines, t.askingPrice!), { source: 'trade', addedAt: t.doneAt!, tradeId: t.id }, newId);
  }
  for (const sale of [...db.sales].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    for (const line of sale.lines) {
      // Take out what's there; sales of "Add items" scrolls may have no trade purchase behind them.
      const held = lots.filter((l) => l.scrollId === line.scrollId).reduce((s, l) => s + l.qty, 0);
      const qty = Math.min(line.qty, held);
      if (qty > 0) lots = sellFromLots(lots, [{ scrollId: line.scrollId, qty }], 0).lots;
    }
  }

  const out: Lot[] = [];
  for (const h of db.holdings) {
    const mine = lots.filter((l) => l.scrollId === h.scrollId);
    // Never more purchases than actually held: drop the oldest beyond that.
    let excess = mine.reduce((s, l) => s + l.qty, 0) - h.qty;
    const kept = excess > 0 ? sellFromLots(mine, [{ scrollId: h.scrollId, qty: excess }], 0).lots : mine;
    excess = 0;
    out.push(...kept);

    const keptQty = kept.reduce((s, l) => s + l.qty, 0);
    const extra = h.qty - keptQty;
    if (extra > 0) {
      const leftover = (h.qty * h.avgCost - kept.reduce((s, l) => s + l.qty * l.unitCost, 0)) / extra;
      const unitCost = leftover < 0.5 ? 0 : leftover; // rounding noise counts as free
      out.push({ id: newId(), scrollId: h.scrollId, qty: extra, unitCost, source: unitCost === 0 ? 'found' : 'paid', addedAt: now, tradeId: null, note: ADDED_NOTE });
    }
  }

  db.lots = out;
  delete db.holdings;
  return true;
}
