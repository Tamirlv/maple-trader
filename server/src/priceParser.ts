import type { Price } from './types.js';

export class ParseError extends Error {}

/** "Overall Armor LUK Scroll: Greater" -> "overall-armor-luk-scroll-greater" (the site's page name). */
export function marketSlug(sourceName: string): string {
  return sourceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The market sitemap -> the set of items that have a price page. */
export function parseMarketSitemap(xml: string): Set<string> {
  const slugs = new Set<string>();
  for (const m of xml.matchAll(/<loc>https:\/\/maplestory-classic\.com\/market\/([a-z0-9-]+)<\/loc>/g)) slugs.add(m[1]);
  if (slugs.size === 0) throw new ParseError('no market pages in the sitemap');
  return slugs;
}

export type ItemParse = { status: 'ok'; price: Price } | { status: 'no-sales' } | { status: 'unreadable' };

const num = (s: string) => Number(s.replaceAll(',', ''));

/** One market item page: "Price 29,999 mesos, median sale Typical range 29,000–31,000". */
export function parseMarketPage(html: string, fetchedAt: string): ItemParse {
  // Tags become spaces, so "<dt>Price</dt><dd>29,999" reads as "Price 29,999".
  const text = html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|\s+/g, ' ');
  const m = /Price ([\d,]+) mesos(?: per set)?, median sale Typical range ([\d,]+)\D([\d,]+)/.exec(text);
  if (!m) return /Free Market/.test(text) ? { status: 'no-sales' } : { status: 'unreadable' };
  return {
    status: 'ok',
    price: {
      typical: num(m[1]),
      rangeLow: num(m[2]),
      rangeHigh: num(m[3]),
      cheapestNow: null,
      sampleSize: null,
      windowHours: null,
      fetchedAt,
      source: 'market',
    },
  };
}
