import type { Price } from './api';

/** 68999 -> "68,999" */
export function mesos(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** "14 min ago", "3 h ago", "2 days ago" */
export function ago(iso: string, now: Date): string {
  const min = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** orange after 6 h, red after 24 h */
export function freshness(iso: string, now: Date): 'fresh' | 'orange' | 'red' {
  const h = (now.getTime() - Date.parse(iso)) / 3_600_000;
  return h > 24 ? 'red' : h > 6 ? 'orange' : 'fresh';
}

/** Missing or older than 1 h: fetch this scroll's page when it's added to a trade. */
export function needsFetch(price: Price | null, now: Date): boolean {
  return !price || price.source !== 'manual' && now.getTime() - Date.parse(price.fetchedAt) > 15 * 60_000;
}

/** Same formula as server/src/money.ts verdict(). */
export function verdict(totalValue: number, askingPrice: number, targetPct: number) {
  const maxPay = Math.round((totalValue * targetPct) / 100);
  const profit = Math.round(totalValue - askingPrice);
  const profitPct = Math.round((profit / askingPrice) * 100);
  return { maxPay, profit, profitPct, good: askingPrice <= maxPay };
}

/** Parse "45,000" / "45000" / "45k" into a number; null if empty or invalid. */
export function parseMesos(text: string): number | null {
  const t = text.trim().toLowerCase().replaceAll(',', '');
  if (t === '') return null;
  const m = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(t);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : 1));
}
