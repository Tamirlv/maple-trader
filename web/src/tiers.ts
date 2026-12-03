import type { TargetTier } from './api';

/** The % of value to pay at most, picked by the whole trade's total value. */
export function pctForTotal(total: number, tiers: TargetTier[]): number {
  const sorted = [...tiers].sort((a, b) => a.from - b.from);
  let pct = sorted[0]?.pct ?? 70;
  for (const t of sorted) if (total >= t.from) pct = t.pct;
  return pct;
}

/** The most to offer for a trade worth `total`. */
export function offerUpTo(total: number, tiers: TargetTier[]): number {
  return Math.round((total * pctForTotal(total, tiers)) / 100);
}
