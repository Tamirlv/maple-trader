import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, defaultDb } from '../src/store.js';
import { createRefreshService } from '../src/refreshService.js';
import { BlockedError, NotFoundError } from '../src/marketClient.js';
import { NoContactError } from '../src/meowClient.js';
import type { Db, Lot, Scroll } from '../src/types.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
const LUK = '/market/overall-armor-luk-scroll-greater';
const TOBI = '/market/tobi-throwing-stars';
const GONE = '/market/hat-accuracy-scroll-chaos';
const json = (name: string) => JSON.parse(read(name));
const pages: Record<string, string> = {
  [LUK]: read('msc-overall-luk.html'),
  [TOBI]: read('msc-tobi.html'),
};

function scroll(id: number, sourceName: string, extra: Partial<Scroll> = {}): Scroll {
  return { id, slug: `${id}-x`, sourceName, displayName: sourceName, label: '10%', starred: false, price: null, priceStatus: 'never', ...extra };
}
const lot = (scrollId: number): Lot => ({ id: `L${scrollId}`, scrollId, qty: 1, unitCost: 1, source: 'trade', addedAt: '2026-11-09T09:00:00Z', tradeId: null });

// 1 = on the site, 2 = a star on the site, 3 = not on the site at all.
const luk = () => scroll(1, 'Overall Armor LUK Scroll: Greater');
const tobi = () => scroll(2, 'Tobi Throwing Stars', { label: 'Star' });
const gone = () => scroll(3, 'Hat Accuracy Scroll: Chaos', { label: 'Chaos' });

let store: Store;
let clock: Date;
let requested: string[];
let client: { getPage(p: string): Promise<string> };
let meowPaths: string[];
let meowAnswers: Record<string, unknown>;
let meowError: ((p: string) => Error | null) | null;
const meow = {
  async getJson<T = unknown>(p: string): Promise<T> {
    meowPaths.push(p);
    const err = meowError?.(p);
    if (err) throw err;
    if (p in meowAnswers) return meowAnswers[p] as T;
    if (p.startsWith('/msclassic/api/search?')) return { items: [] } as T;
    throw new NotFoundError(p);
  },
};
// MeowDB answers for "Overall Armor LUK Scroll: Intermediate" (game id 2040517, MeowDB 146), from real responses.
const OLUK = 2040517;
const OLUK_SEARCH = '/msclassic/api/search?q=Overall%20Armor%20LUK%20Scroll%3A%20Intermediate&locale=en';
const OLUK_SUMMARY = '/msclassic/api/item-market-summary?itemId=146&condition=clean';
const OLUK_DAILY = '/msclassic/api/item-price-public?itemId=146&condition=clean';
const oluk = () => scroll(OLUK, 'Overall Armor LUK Scroll: Intermediate', { label: '60%' });
const meowOluk = () => ({
  [OLUK_SEARCH]: json('meow-search-overall-luk.json'),
  [OLUK_SUMMARY]: json('meow-summary-97.json'),
  [OLUK_DAILY]: json('meow-daily-97.json'),
});

function seed(mut: (db: Db) => void) {
  const db = defaultDb();
  mut(db);
  store.save(db);
}

beforeEach(() => {
  store = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-refresh-')), 'db.json'));
  clock = new Date('2026-11-16T10:00:00Z');
  requested = [];
  meowPaths = [];
  meowAnswers = {};
  meowError = null;
  client = {
    async getPage(p) {
      requested.push(p);
      if (!(p in pages)) throw new NotFoundError(p);
      return pages[p];
    },
  };
  seed((db) => db.scrolls.push(luk(), tobi(), gone()));
});

const make = () => createRefreshService(store, { market: client, meow }, () => clock);
const get = (id: number) => store.load().scrolls.find((s) => s.id === id)!;

describe('refresh (your items and starred)', () => {
  it('reads only held and starred items, one market page each', async () => {
    seed((db) => {
      db.scrolls.push(luk(), { ...tobi(), starred: true }, gone());
      db.lots.push(lot(1));
    });
    const svc = make();
    expect(svc.start()).toEqual({ started: true });
    await svc.whenIdle();
    expect(requested).toEqual([LUK, TOBI]);
    expect(get(1)).toMatchObject({ priceStatus: 'ok', price: { typical: 29999, rangeLow: 29000, rangeHigh: 31000, source: 'market' } });
    expect(get(2).price?.typical).toBe(2800000);
    expect(get(3).priceStatus).toBe('never');
    expect(svc.status()).toMatchObject({ running: false, done: 2, total: 2, stoppedReason: null, lastRefreshAt: clock.toISOString() });
  });

  it('an item with no page on the site is marked no sales and keeps its old price', async () => {
    const old = { typical: 1234, rangeLow: null, rangeHigh: null, cheapestNow: null, sampleSize: null, windowHours: null, fetchedAt: '2026-11-01T00:00:00Z', source: 'mesos' as const };
    seed((db) => db.scrolls.push({ ...gone(), starred: true, price: old, priceStatus: 'ok' }));
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(get(3)).toMatchObject({ priceStatus: 'no-sales', price: { typical: 1234 } });
    expect(svc.status().stoppedReason).toBeNull();
  });

  it('an unreadable page keeps the old price', async () => {
    const old = { typical: 1234, rangeLow: null, rangeHigh: null, cheapestNow: null, sampleSize: null, windowHours: null, fetchedAt: '2026-11-01T00:00:00Z', source: 'mesos' as const };
    seed((db) => db.scrolls.push({ ...luk(), starred: true, price: old, priceStatus: 'ok' }));
    client = { getPage: async () => '<html><body>new layout</body></html>' };
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(get(1)).toMatchObject({ priceStatus: 'unreadable', price: { typical: 1234 } });
  });

  it('quick refresh cooldown is 30 seconds', async () => {
    const svc = make();
    svc.start();
    await svc.whenIdle();
    clock = new Date(clock.getTime() + 20_000);
    expect(svc.start()).toMatchObject({ started: false, reason: 'cooldown', retryInSec: 10 });
    clock = new Date(clock.getTime() + 10_000);
    expect(svc.start()).toEqual({ started: true });
    await svc.whenIdle();
  });

  it('a 429 stops the run and pauses all requests for an hour', async () => {
    seed((db) => {
      db.scrolls.push(luk(), tobi());
      db.lots.push(lot(1), lot(2));
    });
    client = {
      async getPage(p) {
        requested.push(p);
        throw new BlockedError(429);
      },
    };
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(requested).toEqual([LUK]);
    expect(svc.status().stoppedReason).toContain('429');
    await expect(svc.fetchOne(1)).rejects.toThrow(/paused/);
    clock = new Date(clock.getTime() + 10 * 60_000);
    expect(svc.start()).toMatchObject({ started: false, reason: 'blocked' });
    expect(svc.startFull()).toMatchObject({ started: false, reason: 'blocked' });
  });

  it('keeps changes saved by others while it runs', async () => {
    seed((db) => db.scrolls.push({ ...luk(), starred: true }));
    client = {
      async getPage(p) {
        const db = store.load(); // e.g. a sale saved mid-refresh
        db.lots.push(lot(9));
        store.save(db);
        return pages[p];
      },
    };
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(store.load().lots).toEqual([lot(9)]);
    expect(get(1).price?.typical).toBe(29999);
  });

  it('fetchOne reads one item; two calls share one request', async () => {
    const svc = make();
    const [a] = await Promise.all([svc.fetchOne(2), svc.fetchOne(2)]);
    expect(a.price?.typical).toBe(2800000);
    expect(requested).toEqual([TOBI]);
  });

  it('start while running returns running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    seed((db) => db.scrolls.push({ ...luk(), starred: true }));
    client = {
      async getPage(p) {
        await gate;
        return pages[p];
      },
    };
    const svc = make();
    svc.start();
    expect(svc.start()).toEqual({ started: false, reason: 'running' });
    await expect(svc.fetchOne(1)).rejects.toThrow('refresh running');
    release();
    await svc.whenIdle();
  });
});

describe('load all prices', () => {
  it('reads every scroll once, MeowDB first, the market page for the rest; no market list', async () => {
    const svc = make();
    expect(svc.startFull()).toEqual({ started: true });
    await svc.whenIdle();
    expect(requested).toEqual([LUK, TOBI, GONE]);
    expect(get(1).price?.typical).toBe(29999);
    expect(get(2).price?.typical).toBe(2800000);
    expect(get(3).priceStatus).toBe('no-sales');
    expect(store.load().settings.fullRun).toMatchObject({ remaining: [], completedAt: clock.toISOString(), withSales: 2, noSales: 1, source: 'meowdb' });
    expect(svc.status()).toMatchObject({ running: false, mode: null, fullRemaining: 0, fullNextAt: null, done: 3, total: 3 });
  });

  it('Load all prices runs again right after finishing (no daily limit)', async () => {
    const svc = make();
    svc.startFull();
    await svc.whenIdle();
    expect(svc.startFull()).toEqual({ started: true });
    await svc.whenIdle();
  });

  it('an unfinished older market run restarts fresh over all scrolls', async () => {
    seed((db) => {
      db.scrolls.push(luk(), tobi(), gone());
      db.settings.fullRun = { startedAt: clock.toISOString(), remaining: [2], completedAt: null, withSales: 1, noSales: 0, source: 'market' };
    });
    const svc = make();
    svc.startFull();
    await svc.whenIdle();
    expect(requested).toEqual([LUK, TOBI, GONE]);
  });

  it('stop keeps what loaded; starting again finishes only the rest', async () => {
    let svc!: ReturnType<typeof make>;
    client = {
      async getPage(p) {
        requested.push(p);
        if (p === LUK) svc.stop();
        if (!(p in pages)) throw new NotFoundError(p);
        return pages[p];
      },
    };
    svc = make();
    svc.startFull();
    await svc.whenIdle();
    expect(requested).toEqual([LUK]);
    expect(svc.status()).toMatchObject({ fullRemaining: 2, stoppedReason: null });
    requested = [];
    expect(svc.startFull()).toEqual({ started: true });
    await svc.whenIdle();
    expect(requested).toEqual([TOBI, GONE]);
    expect(store.load().settings.fullRun!.completedAt).toBe(clock.toISOString());
  });

  it('a MeowDB block pauses only MeowDB for an hour; the load goes on with maplestory-classic.com', async () => {
    seed((db) => db.scrolls.push(luk(), oluk(), tobi()));
    meowAnswers = meowOluk();
    meowError = (p) => (p === OLUK_SUMMARY ? new BlockedError(403, 'meowdb.com') : null);
    const svc = make();
    svc.startFull();
    await svc.whenIdle();
    const s = store.load().settings;
    expect(svc.status().stoppedReason).toBeNull();
    expect(svc.status().note).toContain('meowdb.com answered 403');
    expect(s.blockedUntil ?? null).toBeNull(); // maplestory-classic.com is not paused
    expect(s.meowBlockedUntil).toBe(new Date(clock.getTime() + 60 * 60_000).toISOString());
    expect(s.fullRun!.completedAt).toBe(clock.toISOString());
    expect(requested).toContain('/market/overall-armor-luk-scroll-intermediate');

    // Within the hour (even after a restart, since it is saved): no MeowDB requests at all.
    const sent = meowPaths.length;
    meowError = null;
    clock = new Date(clock.getTime() + 5 * 60_000);
    const again = make();
    expect(again.startFull()).toEqual({ started: true });
    await again.whenIdle();
    expect(meowPaths.length).toBe(sent);

    // After the hour MeowDB is asked again.
    clock = new Date(clock.getTime() + 56 * 60_000);
    again.startFull();
    await again.whenIdle();
    expect(get(OLUK).price?.source).toBe('meowdb');
  });

  it('quick refresh and full load never run together', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    client = {
      async getPage(p) {
        await gate;
        return pages[p];
      },
    };
    const svc = make();
    svc.startFull();
    expect(svc.status().mode).toBe('full');
    expect(svc.start()).toEqual({ started: false, reason: 'running' });
    release();
    await svc.whenIdle();
  });
});

describe('MeowDB first', () => {
  it('prices a scroll from MeowDB and remembers its meowId', async () => {
    seed((db) => db.scrolls.push(oluk()));
    meowAnswers = meowOluk();
    const s = await make().fetchOne(OLUK);
    expect(meowPaths).toEqual([OLUK_SEARCH, OLUK_SUMMARY, OLUK_DAILY]);
    expect(s).toMatchObject({ meowId: 146, priceStatus: 'ok', price: { typical: 150000, rangeLow: 145000, rangeHigh: 155555, source: 'meowdb' } });
    expect(requested).toEqual([]);
  });

  it('does not search again once meowId is known', async () => {
    seed((db) => db.scrolls.push(oluk()));
    meowAnswers = meowOluk();
    const svc = make();
    await svc.fetchOne(OLUK);
    meowPaths = [];
    await svc.fetchOne(OLUK);
    expect(meowPaths).toEqual([OLUK_SUMMARY, OLUK_DAILY]);
  });

  it('falls back to maplestory-classic.com when MeowDB has no such item', async () => {
    const s = await make().fetchOne(1);
    expect(s.meowId).toBeNull();
    expect(requested).toEqual([LUK]);
    expect(s.price?.source).toBe('market');
    meowPaths = [];
    await make().fetchOne(1);
    expect(meowPaths).toEqual([]); // known missing: no search again
  });

  it('uses maplestory-classic.com and notes why when no contact is set', async () => {
    seed((db) => db.scrolls.push({ ...luk(), starred: true }));
    meowError = () => new NoContactError('MeowDB skipped: no contact set (MEOWDB_CONTACT)');
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(requested).toEqual([LUK]);
    expect(get(1).meowId).toBeUndefined();
    expect(svc.status().note).toMatch(/no contact/);
  });

  it('Refresh includes scrolls in the current draft trade', async () => {
    seed((db) => {
      db.scrolls.push(luk(), tobi());
      db.trades.push({ id: 't', createdAt: clock.toISOString(), status: 'draft', lines: [{ scrollId: 2, qty: 1, unitValue: 1 }], totalValue: 1, askingPrice: null, doneAt: null });
    });
    const svc = make();
    svc.start();
    await svc.whenIdle();
    expect(requested).toEqual([TOBI]);
  });

  it('a malformed search answer is not remembered as "not on MeowDB"', async () => {
    meowAnswers = { ['/msclassic/api/search?q=Overall%20Armor%20LUK%20Scroll%3A%20Greater&locale=en']: { error: 'busy' } };
    const s = await make().fetchOne(1);
    expect(s.meowId).toBeUndefined();
    expect(s.price?.source).toBe('market');
  });

  it('another MeowDB error on one item falls back to the market page', async () => {
    seed((db) => db.scrolls.push(oluk()));
    meowAnswers = meowOluk();
    meowError = (p) => (p === OLUK_SUMMARY ? new Error('meowdb.com answered 400') : null);
    client = { getPage: async (p) => { requested.push(p); return pages[LUK]; } };
    const s = await make().fetchOne(OLUK);
    expect(s.price?.source).toBe('market');
  });

  it('one item that always fails does not stop Load all prices', async () => {
    client = {
      async getPage(p) {
        requested.push(p);
        if (p === LUK) throw new Error('maplestory-classic.com answered 400');
        if (!(p in pages)) throw new NotFoundError(p);
        return pages[p];
      },
    };
    const svc = make();
    svc.startFull();
    await svc.whenIdle();
    expect(requested).toEqual([LUK, TOBI, GONE]);
    expect(store.load().settings.fullRun!.completedAt).toBe(clock.toISOString());
    expect(svc.status().stoppedReason).toBeNull();
  });
});
