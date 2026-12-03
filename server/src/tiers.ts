import type { TargetTier } from './types.js';

/** The bigger the whole trade, the bigger the share of its value you're willing to pay. */
export const DEFAULT_TIERS: TargetTier[] = [
  { from: 0, pct: 70 },
  { from: 50_000, pct: 75 },
  { from: 200_000, pct: 80 },
  { from: 500_000, pct: 85 },
  { from: 1_000_000, pct: 90 },
];

/** Returns an error message, or null when the levels are usable. */
export function tiersError(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return 'targetTiers must be a list of 1 to 20 levels';
  let prev = -1;
  for (const [i, t] of raw.entries()) {
    const from = t?.from;
    const pct = t?.pct;
    if (typeof from !== 'number' || !Number.isFinite(from) || from < 0) return 'each level needs a "from" of 0 or more';
    if (typeof pct !== 'number' || pct < 1 || pct > 100) return 'each level needs a % from 1 to 100';
    if (i === 0 && from !== 0) return 'the first level must start at 0';
    if (from <= prev) return 'levels must go up';
    prev = from;
  }
  return null;
}
