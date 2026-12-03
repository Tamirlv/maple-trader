import type { Price } from './types.js';

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | null => (x && typeof x === 'object' ? (x as Obj) : null);
const pos = (x: unknown): number | null => (typeof x === 'number' && x > 0 ? x : null);

/**
 * MeowDB's own item number for a game item id: the search result whose iconKey is that id.
 * null = a well-formed answer without the item; undefined = a malformed answer (unknown, ask again later).
 */
export function findMeowId(search: unknown, gameId: number): number | null | undefined {
  const items = obj(search)?.items;
  if (!Array.isArray(items)) return undefined;
  const hit = items.find((i) => obj(i)?.iconKey === String(gameId));
  const id = obj(hit)?.id;
  return typeof id === 'number' ? id : null;
}

/**
 * A price from MeowDB's market summary and daily points: the last 24 hours' median, or the last 7 days',
 * or the usual (14-day) price. The range is the last day's typical range, never the 24 h low/high (outliers).
 */
export function meowPrice(summary: unknown, daily: unknown, fetchedAt: string): Price | null {
  const s = obj(summary);
  if (!s) return null;
  const d24 = obj(s.last24h);
  const d7 = obj(s.last7d);
  let typical: number | null;
  let windowHours: number;
  let sampleSize: number | null;
  if (pos(d24?.count) && pos(d24?.median)) {
    [typical, windowHours, sampleSize] = [pos(d24!.median), 24, pos(d24!.count)];
  } else if (pos(d7?.count) && pos(d7?.median)) {
    [typical, windowHours, sampleSize] = [pos(d7!.median), 168, pos(d7!.count)];
  } else {
    [typical, windowHours, sampleSize] = [pos(s.usual), 336, null];
  }
  if (typical === null) return null;
  const points = obj(daily)?.points;
  const last = Array.isArray(points) ? obj(points.at(-1)) : null;
  return {
    typical,
    rangeLow: pos(last?.low),
    rangeHigh: pos(last?.high),
    cheapestNow: pos(s.cheapestSell),
    sampleSize,
    windowHours,
    fetchedAt,
    source: 'meowdb',
  };
}
