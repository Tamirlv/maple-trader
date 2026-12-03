import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marketSlug, parseMarketPage, parseMarketSitemap, ParseError } from '../src/priceParser.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
const t = '2026-11-16T01:00:00.000Z';

describe('marketSlug', () => {
  it.each([
    ['Overall Armor LUK Scroll: Greater', 'overall-armor-luk-scroll-greater'],
    ['One-Handed Blunt Weapon Attack Scroll: Lesser', 'one-handed-blunt-weapon-attack-scroll-lesser'],
    ['Tobi Throwing Stars', 'tobi-throwing-stars'],
    ['Icicle', 'icicle'],
  ])('%s -> %s', (name, slug) => expect(marketSlug(name)).toBe(slug));
});

describe('parseMarketSitemap', () => {
  it('lists the market page slugs', () => {
    const slugs = parseMarketSitemap(read('msc-sitemap-market.xml'));
    expect(slugs.size).toBe(3);
    expect(slugs.has('overall-armor-luk-scroll-greater')).toBe(true);
    expect(slugs.has('tobi-throwing-stars')).toBe(true);
  });

  it('throws ParseError when there are no market pages', () => {
    expect(() => parseMarketSitemap('<html>home page</html>')).toThrow(ParseError);
  });
});

describe('parseMarketPage', () => {
  it('reads the median sale and typical range of a scroll', () => {
    expect(parseMarketPage(read('msc-overall-luk.html'), t)).toEqual({
      status: 'ok',
      price: { typical: 29999, rangeLow: 29000, rangeHigh: 31000, cheapestNow: null, sampleSize: null, windowHours: null, fetchedAt: t, source: 'market' },
    });
  });

  it('reads a star priced per set', () => {
    const r = parseMarketPage(read('msc-tobi.html'), t);
    expect(r).toMatchObject({ status: 'ok', price: { typical: 2800000, rangeLow: 2774444, rangeHigh: 2874999 } });
  });

  it('a market page without a price means no sales', () => {
    const html = '<html><body><h1>Rare Scroll</h1><p>Free Market</p><p>No sales yet.</p></body></html>';
    expect(parseMarketPage(html, t)).toEqual({ status: 'no-sales' });
  });

  it('any other page is unreadable', () => {
    expect(parseMarketPage('<html><body>new layout</body></html>', t)).toEqual({ status: 'unreadable' });
  });
});
