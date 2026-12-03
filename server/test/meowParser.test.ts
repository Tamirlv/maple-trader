import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMeowId, meowPrice } from '../src/meowParser.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const json = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const search = json('meow-search-overall-luk.json');
const summary = json('meow-summary-97.json');
const daily = json('meow-daily-97.json');
const AT = '2026-12-02T00:10:00.000Z';

describe('findMeowId', () => {
  it('matches the game item id to iconKey', () => {
    expect(findMeowId(search, 2040517)).toBe(146);
    expect(findMeowId(search, 2040523)).toBe(5620); // "(Alt)" only by its own id
  });
  it('is null when a well-formed answer does not have the item', () => {
    expect(findMeowId(search, 2040313)).toBeNull();
  });
  it('is undefined (unknown, ask again later) when the answer is malformed', () => {
    expect(findMeowId({ nope: 1 }, 2040517)).toBeUndefined();
    expect(findMeowId({ error: 'oops' }, 2040517)).toBeUndefined();
    expect(findMeowId(null, 2040517)).toBeUndefined();
  });
});

describe('meowPrice', () => {
  it('uses the 24 h median, the last daily point as range, and the cheapest listing', () => {
    expect(meowPrice(summary, daily, AT)).toEqual({
      typical: 150000,
      rangeLow: 145000,
      rangeHigh: 155555,
      cheapestNow: 115000,
      sampleSize: 2335,
      windowHours: 24,
      fetchedAt: AT,
      source: 'meowdb',
    });
  });
  it('falls back to the 7-day median when the last 24 h had no prices', () => {
    const s = { ...summary, last24h: { ...summary.last24h, count: 0, median: null } };
    expect(meowPrice(s, daily, AT)).toMatchObject({ typical: 135000, windowHours: 168, sampleSize: 16926 });
  });
  it('falls back to the usual price when the last 7 days had none either', () => {
    const s = { ...summary, last24h: { count: 0 }, last7d: { count: 0 } };
    expect(meowPrice(s, daily, AT)).toMatchObject({ typical: 139999, windowHours: 336, sampleSize: null });
  });
  it('is null when there is no usable number', () => {
    expect(meowPrice({ ...summary, last24h: { count: 0 }, last7d: { count: 0 }, usual: null }, daily, AT)).toBeNull();
    expect(meowPrice(null, daily, AT)).toBeNull();
  });
  it('has no range without daily points, and no cheapest when nothing is for sale', () => {
    expect(meowPrice({ ...summary, cheapestSell: null }, { points: [] }, AT)).toMatchObject({
      typical: 150000,
      rangeLow: null,
      rangeHigh: null,
      cheapestNow: null,
    });
  });
});
