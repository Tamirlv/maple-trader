import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { Store, defaultDb } from '../src/store.js';
import { createApp } from '../src/app.js';
import type { RefreshService, StartResult } from '../src/refreshService.js';
import type { Price, Scroll } from '../src/types.js';

const DEX = 2040510;
const LUK = 2040518;
const NOPRICE = 2040003;
const now = new Date('2026-11-09T10:00:00Z');

const price = (typical: number): Price => ({
  typical, rangeLow: null, rangeHigh: null, cheapestNow: null, sampleSize: 1000, windowHours: 13, fetchedAt: now.toISOString(), source: 'mesos',
});
const scroll = (id: number, sourceName: string, p: Price | null): Scroll => ({
  id, slug: `${id}-x`, sourceName, displayName: sourceName.replace(' Scroll: Greater', ' 10%'), label: '10%', starred: false, price: p, priceStatus: p ? 'ok' : 'never',
});

let store: Store;
let startResult: StartResult;
let fullResult: StartResult;
let stopped = 0;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  store = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-api-')), 'db.json'));
  const db = defaultDb();
  db.scrolls.push(
    scroll(DEX, 'Overall Armor DEX Scroll: Greater', price(20000)),
    scroll(LUK, 'Overall Armor LUK Scroll: Greater', price(28999)),
    scroll(NOPRICE, 'Hat Accuracy Scroll: Greater', null),
  );
  store.save(db);
  startResult = { started: true };
  fullResult = { started: true };
  stopped = 0;
  const refresh = {
    start: () => startResult,
    startFull: () => fullResult,
    stop: () => void stopped++,
    status: () => ({ running: false, done: 0, total: 0, lastRefreshAt: null, stoppedReason: null, cooldownEndsAt: null }),
    fetchOne: async (id: number) => store.load().scrolls.find((s) => s.id === id)!,
    whenIdle: async () => {},
  } as RefreshService;
  app = createApp({ store, refresh, now: () => now });
});

async function buyBundle() {
  await request(app)
    .put('/api/trade/draft')
    .send({ lines: [{ scrollId: DEX, qty: 2 }, { scrollId: LUK, qty: 1 }], askingPrice: 45000 })
    .expect(200);
  return request(app).post('/api/trade/draft/done').expect(200);
}

describe('trade', () => {
  it('values the draft and moves scrolls into holdings when done', async () => {
    const put = await request(app)
      .put('/api/trade/draft')
      .send({ lines: [{ scrollId: DEX, qty: 2 }, { scrollId: LUK, qty: 1 }, { scrollId: NOPRICE, qty: 0 }], askingPrice: 45000 })
      .expect(200);
    expect(put.body.totalValue).toBe(68999);
    expect(put.body.lines).toHaveLength(2);
    const done = await request(app).post('/api/trade/draft/done').expect(200);
    expect(done.body.trade.status).toBe('done');
    const dex = done.body.holdings.find((h: { scrollId: number }) => h.scrollId === DEX);
    expect(dex.qty).toBe(2);
    expect(dex.avgCost).toBeCloseTo(13043.67, 1);
    // a new empty draft starts after done
    const draft = await request(app).get('/api/trade/draft').expect(200);
    expect(draft.body.lines).toEqual([]);
    expect(draft.body.status).toBe('draft');
  });

  it('done can take the final lines and price in one call', async () => {
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: LUK, qty: 9 }], askingPrice: 1 }).expect(200);
    const done = await request(app)
      .post('/api/trade/draft/done')
      .send({ lines: [{ scrollId: DEX, qty: 2 }, { scrollId: LUK, qty: 1 }], askingPrice: 45000 })
      .expect(200);
    expect(done.body.trade.totalValue).toBe(68999);
    expect(done.body.trade.askingPrice).toBe(45000);
  });

  it('a draft save arriving after done does not resurrect the finished trade', async () => {
    await buyBundle();
    const done = (await request(app).get('/api/history')).body.trades[0];
    // late debounced PUT from the old screen state
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: DEX, qty: 2 }], askingPrice: 45000, tradeId: done.id }).expect(409);
    expect((await request(app).get('/api/trade/draft')).body.lines).toEqual([]);
  });

  it('done with unpriced scrolls splits the cost evenly', async () => {
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: NOPRICE, qty: 3 }], askingPrice: 300 }).expect(200);
    const done = await request(app).post('/api/trade/draft/done').expect(200);
    expect(done.body.holdings).toMatchObject([{ scrollId: NOPRICE, qty: 3, avgCost: 100 }]);
  });

  it('asking price may be null in a draft but is required to finish', async () => {
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: DEX, qty: 1 }], askingPrice: null }).expect(200);
    await request(app).post('/api/trade/draft/done').expect(400);
  });

  it.each([-5, 'abc'])('rejects asking price %s', async (bad) => {
    await request(app).put('/api/trade/draft').send({ lines: [], askingPrice: bad }).expect(400);
  });

  it('rejects an unknown scroll or a bad qty', async () => {
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: 1, qty: 1 }], askingPrice: null }).expect(400);
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: DEX, qty: 1.5 }], askingPrice: null }).expect(400);
  });

  it('delete clears the draft', async () => {
    await request(app).put('/api/trade/draft').send({ lines: [{ scrollId: DEX, qty: 1 }], askingPrice: 1 }).expect(200);
    await request(app).delete('/api/trade/draft').expect(204);
    expect((await request(app).get('/api/trade/draft')).body.lines).toEqual([]);
  });
});

describe('sales', () => {
  it('records profit and reduces holdings', async () => {
    await buyBundle();
    const sale = await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 1 }], salePrice: 20000 }).expect(201);
    expect(sale.body.profit).toBe(6956);
    const holdings = (await request(app).get('/api/holdings')).body;
    expect(holdings.find((h: { scrollId: number }) => h.scrollId === DEX).qty).toBe(1);
  });

  it('rejects overselling and leaves holdings unchanged', async () => {
    await buyBundle();
    const before = (await request(app).get('/api/holdings')).body;
    const res = await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 5 }], salePrice: 1 }).expect(400);
    expect(res.body.error).toMatch(/hold 2/);
    expect((await request(app).get('/api/holdings')).body).toEqual(before);
  });

  it('rejects a missing sale price or no lines', async () => {
    await buyBundle();
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 1 }], salePrice: 0 }).expect(400);
    await request(app).post('/api/sales').send({ lines: [], salePrice: 100 }).expect(400);
  });
});

describe('purchases', () => {
  type H = { scrollId: number; qty: number; lots: { id: string; qty: number; unitCost: number; source: string; tradeId: string | null }[] };
  const holding = async (id: number) => ((await request(app).get('/api/holdings')).body as H[]).find((h) => h.scrollId === id)!;

  it('each trade and each Add items is its own purchase under the scroll', async () => {
    const done = await buyBundle();
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 3 }], mode: 'found' }).expect(200);
    const dex = await holding(DEX);
    expect(dex.qty).toBe(5);
    expect(dex.lots.map((l) => [l.source, l.qty])).toEqual([['trade', 2], ['found', 3]]);
    expect(dex.lots[0].tradeId).toBe(done.body.trade.id);
    expect(dex.lots[0].unitCost).toBeCloseTo(13043.67, 1);
  });

  it('selling takes the oldest purchase first', async () => {
    await buyBundle();
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 3 }], mode: 'found' }).expect(200);
    const sale = await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 3 }], salePrice: 60000 }).expect(201);
    expect(sale.body.totalCost).toBe(26087); // 2 x 13,043.67 from the trade + 1 found at 0
    expect((await holding(DEX)).lots.map((l) => [l.source, l.qty])).toEqual([['found', 2]]);
  });

  it('selling from a chosen purchase', async () => {
    await buyBundle();
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 3 }], mode: 'found' }).expect(200);
    const found = (await holding(DEX)).lots.find((l) => l.source === 'found')!;
    const sale = await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 2, lotId: found.id }], salePrice: 40000 }).expect(201);
    expect(sale.body.profit).toBe(40000);
    expect(sale.body.lines).toEqual([{ scrollId: DEX, qty: 2, unitCost: 0, lotId: found.id }]);
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 2, lotId: found.id }], salePrice: 1 }).expect(400); // only 1 left there
  });
});

describe('add items you already have or found', () => {
  it('found items cost 0 and lower the average cost', async () => {
    await buyBundle(); // DEX x2 at ~13043.67
    const res = await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 2 }], mode: 'found' }).expect(200);
    const dex = res.body.find((h: { scrollId: number }) => h.scrollId === DEX);
    expect(dex.qty).toBe(4);
    expect(dex.avgCost).toBeCloseTo(6521.84, 1);
  });

  it('paid items split the price by market value', async () => {
    const res = await request(app)
      .post('/api/holdings/add')
      .send({ lines: [{ scrollId: DEX, qty: 2 }, { scrollId: LUK, qty: 1 }], mode: 'paid', paid: 45000 })
      .expect(200);
    expect(res.body.find((h: { scrollId: number }) => h.scrollId === LUK).avgCost).toBeCloseTo(18912.67, 1);
  });

  it('does not count as spent in history', async () => {
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 1 }], mode: 'paid', paid: 10000 }).expect(200);
    expect((await request(app).get('/api/history')).body.totals.allTime.spent).toBe(0);
  });

  it('rejects bad input', async () => {
    await request(app).post('/api/holdings/add').send({ lines: [], mode: 'found' }).expect(400);
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 1 }], mode: 'paid', paid: 0 }).expect(400);
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 1 }], mode: 'stolen' }).expect(400);
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: 1, qty: 1 }], mode: 'found' }).expect(400);
  });
});

describe('history', () => {
  it('totals spent, earned and profit', async () => {
    await buyBundle();
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 1 }], salePrice: 20000 }).expect(201);
    const h = (await request(app).get('/api/history')).body;
    expect(h.totals.allTime).toEqual({ spent: 45000, earned: 20000, profit: 6956 });
    expect(h.totals.last7Days).toEqual({ spent: 45000, earned: 20000, profit: 6956 });
    expect(h.trades).toHaveLength(1);
    expect(h.sales).toHaveLength(1);
  });
});

describe('scrolls and settings', () => {
  it('manual price', async () => {
    const res = await request(app).patch(`/api/scrolls/${DEX}`).send({ manualPrice: 15000 }).expect(200);
    expect(res.body.price).toMatchObject({ typical: 15000, source: 'manual' });
    expect(res.body.priceStatus).toBe('ok');
  });

  it('star toggle', async () => {
    const res = await request(app).patch(`/api/scrolls/${DEX}`).send({ starred: true }).expect(200);
    expect(res.body.starred).toBe(true);
  });

  it('changing the label map renames scrolls', async () => {
    await request(app).put('/api/settings').send({ labelMap: { ...defaultDb().settings.labelMap, Greater: '60%' } }).expect(200);
    const scrolls = (await request(app).get('/api/scrolls')).body as Scroll[];
    expect(scrolls.find((s) => s.id === DEX)!.displayName).toBe('Overall Armor DEX 60%');
  });

  it('saves price levels for the most to pay', async () => {
    const tiers = [{ from: 0, pct: 70 }, { from: 100_000, pct: 80 }];
    const res = await request(app).put('/api/settings').send({ targetTiers: tiers }).expect(200);
    expect(res.body.targetTiers).toEqual(tiers);
  });

  it('rejects price levels that do not start at 0, go down, or have a % outside 1..100', async () => {
    for (const bad of [
      [],
      [{ from: 10, pct: 70 }],
      [{ from: 0, pct: 70 }, { from: 0, pct: 80 }],
      [{ from: 0, pct: 70 }, { from: 5000, pct: 80 }, { from: 1000, pct: 85 }],
      [{ from: 0, pct: 0 }],
      [{ from: 0, pct: 101 }],
      [{ from: 0, pct: 70 }, { from: -5, pct: 80 }],
      'x',
    ]) {
      await request(app).put('/api/settings').send({ targetTiers: bad }).expect(400);
    }
  });
});

describe('load all prices', () => {
  it('202 when started', async () => {
    await request(app).post('/api/refresh/full').expect(202);
  });
  it('429 with retryInSec while paused after a block', async () => {
    fullResult = { started: false, reason: 'blocked', retryInSec: 7200 };
    const res = await request(app).post('/api/refresh/full').expect(429);
    expect(res.body.retryInSec).toBe(7200);
    expect(res.body.error).toMatch(/asked the app to stop.*2 h/);
  });
  it('never says prices update once a day (MeowDB prices change all day)', async () => {
    fullResult = { started: false, reason: 'cooldown', retryInSec: 30 };
    const res = await request(app).post('/api/refresh/full').expect(429);
    expect(res.body.error).not.toMatch(/once a day/);
    expect(res.body.error).toMatch(/Try again in 1 min/);
  });
  it('409 while running', async () => {
    fullResult = { started: false, reason: 'running' };
    await request(app).post('/api/refresh/full').expect(409);
  });
  it('stop', async () => {
    await request(app).post('/api/refresh/stop').expect(204);
    expect(stopped).toBe(1);
  });
});

describe('refresh', () => {
  it('202 when started', async () => {
    await request(app).post('/api/refresh').expect(202);
  });
  it('429 with retryInSec during cooldown', async () => {
    startResult = { started: false, reason: 'cooldown', retryInSec: 120 };
    const res = await request(app).post('/api/refresh').expect(429);
    expect(res.body.retryInSec).toBe(120);
  });
  it('409 while running', async () => {
    startResult = { started: false, reason: 'running' };
    await request(app).post('/api/refresh').expect(409);
  });
});

describe('scroll history', () => {
  it('lists the buys and sales of one scroll', async () => {
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 3 }], mode: 'found' }).expect(200);
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 2 }], salePrice: 30000 }).expect(201);
    const res = await request(app).get(`/api/scrolls/${DEX}/history`).expect(200);
    expect(res.body.events.map((e: { kind: string }) => e.kind)).toEqual(['sold', 'added', 'added']);
    expect(res.body.summary).toEqual({ bought: 3, sold: 2 });
  });
  it('404 for an unknown scroll', async () => {
    await request(app).get('/api/scrolls/42/history').expect(404);
  });
});

describe('in store', () => {
  type H = { scrollId: number; qty: number; inStore: boolean };
  const holding = async (id: number) => ((await request(app).get('/api/holdings')).body as H[]).find((h) => h.scrollId === id);

  it('is off until you tick it, and stays on after reloading', async () => {
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 2 }], mode: 'found' }).expect(200);
    expect((await holding(DEX))!.inStore).toBe(false);
    await request(app).put(`/api/holdings/${DEX}/store`).send({ inStore: true }).expect(200);
    expect((await holding(DEX))!.inStore).toBe(true);
    await request(app).put(`/api/holdings/${DEX}/store`).send({ inStore: false }).expect(200);
    expect((await holding(DEX))!.inStore).toBe(false);
  });

  it('stays on after selling some, and is cleared when the last one sells', async () => {
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 2 }], mode: 'found' }).expect(200);
    await request(app).put(`/api/holdings/${DEX}/store`).send({ inStore: true }).expect(200);
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 1 }], salePrice: 20000 }).expect(201);
    expect((await holding(DEX))!.inStore).toBe(true);
    await request(app).post('/api/sales').send({ lines: [{ scrollId: DEX, qty: 1 }], salePrice: 20000 }).expect(201);
    // Buying it again later starts unticked.
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 1 }], mode: 'found' }).expect(200);
    expect((await holding(DEX))!.inStore).toBe(false);
  });

  it('rejects scrolls you do not hold and bad values', async () => {
    await request(app).put(`/api/holdings/${DEX}/store`).send({ inStore: true }).expect(400);
    await request(app).post('/api/holdings/add').send({ lines: [{ scrollId: DEX, qty: 1 }], mode: 'found' }).expect(200);
    await request(app).put(`/api/holdings/${DEX}/store`).send({ inStore: 'yes' }).expect(400);
  });
});
