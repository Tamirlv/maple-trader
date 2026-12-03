import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateDb } from '../src/migrate.js';
import { Store, defaultDb } from '../src/store.js';
import type { Db, Trade } from '../src/types.js';

const NOW = '2026-11-09T13:00:00.000Z';
const TOP = 2040402;
const STR = 2040506;
const HAT = 2040002;
let n = 0;
const newId = () => `lot${++n}`;

function trade(id: string, doneAt: string, askingPrice: number, lines: [number, number, number][]): Trade {
  return {
    id, createdAt: doneAt, status: 'done', doneAt, askingPrice,
    lines: lines.map(([scrollId, qty, unitValue]) => ({ scrollId, qty, unitValue })),
    totalValue: lines.reduce((s, [, q, v]) => s + q * v, 0),
  };
}

function oldDb(mut: (db: Db) => void): Db {
  const db = defaultDb() as Db;
  delete (db as Partial<Db>).lots;
  db.holdings = [];
  mut(db);
  return db;
}

describe('migrateDb', () => {
  it('rebuilds trades as purchases and the rest as found (cost 0)', () => {
    const db = oldDb((db) => {
      db.trades.push(trade('t1', '2026-11-09T10:12:00Z', 500, [[TOP, 1, 1499]]));
      db.holdings!.push({ scrollId: TOP, qty: 4, avgCost: 125 }); // 500 for 1 + 3 found
    });
    expect(migrateDb(db, NOW, newId)).toBe(true);
    expect(db.holdings).toBeUndefined();
    const top = db.lots.filter((l) => l.scrollId === TOP);
    expect(top).toHaveLength(2);
    expect(top[0]).toMatchObject({ qty: 1, unitCost: 500, source: 'trade', tradeId: 't1', addedAt: '2026-11-09T10:12:00Z' });
    expect(top[1]).toMatchObject({ qty: 3, unitCost: 0, source: 'found', tradeId: null, addedAt: NOW });
    expect(top[1].note).toMatch(/Add items/);
  });

  it('splits a bundle trade by value, like the trade screen does', () => {
    const db = oldDb((db) => {
      db.trades.push(trade('t1', '2026-11-09T10:47:00Z', 8500, [[HAT, 1, 4999], [STR, 1, 8499], [TOP, 1, 4000]]));
      db.holdings!.push({ scrollId: HAT, qty: 1, avgCost: 2428.39 }, { scrollId: STR, qty: 1, avgCost: 4128.6 }, { scrollId: TOP, qty: 1, avgCost: 1943 });
    });
    migrateDb(db, NOW, newId);
    expect(db.lots).toHaveLength(3);
    expect(db.lots.find((l) => l.scrollId === HAT)!.unitCost).toBeCloseTo((4999 * 8500) / 17498, 6);
  });

  it('extra scrolls that cost something become a "paid" purchase', () => {
    const db = oldDb((db) => {
      db.trades.push(trade('t1', '2026-11-09T10:00:00Z', 7500, [[STR, 1, 20000]]));
      db.holdings!.push({ scrollId: STR, qty: 2, avgCost: 5000 }); // 7500 + one more for 2500
    });
    migrateDb(db, NOW, newId);
    const extra = db.lots.find((l) => l.scrollId === STR && l.tradeId === null)!;
    expect(extra).toMatchObject({ qty: 1, source: 'paid' });
    expect(extra.unitCost).toBeCloseTo(2500, 6);
  });

  it('takes earlier sales out of the oldest purchases', () => {
    const db = oldDb((db) => {
      db.trades.push(trade('t1', '2026-11-09T10:00:00Z', 200, [[HAT, 2, 5000]]));
      db.trades.push(trade('t2', '2026-11-09T11:00:00Z', 300, [[HAT, 1, 5000]]));
      db.sales.push({ id: 's1', createdAt: '2026-11-09T12:00:00Z', lines: [{ scrollId: HAT, qty: 1, unitCost: 100 }], salePrice: 5000, totalCost: 100, profit: 4900 });
      db.holdings!.push({ scrollId: HAT, qty: 2, avgCost: 200 });
    });
    migrateDb(db, NOW, newId);
    expect(db.lots.map((l) => [l.tradeId, l.qty])).toEqual([['t1', 1], ['t2', 1]]);
  });

  it('never makes more purchases than you hold', () => {
    const db = oldDb((db) => {
      db.trades.push(trade('t1', '2026-11-09T10:00:00Z', 200, [[HAT, 2, 5000]]));
      db.holdings!.push({ scrollId: HAT, qty: 1, avgCost: 100 });
    });
    migrateDb(db, NOW, newId);
    expect(db.lots.reduce((s, l) => s + l.qty, 0)).toBe(1);
  });

  it('adds the default price levels to data saved before they existed', () => {
    const db = defaultDb();
    delete (db.settings as { targetTiers?: unknown }).targetTiers;
    expect(migrateDb(db, NOW, () => 'id')).toBe(true);
    expect(db.settings.targetTiers[0]).toEqual({ from: 0, pct: 70 });
    expect(db.settings.targetTiers.at(-1)).toEqual({ from: 1_000_000, pct: 90 });
  });

  it('does nothing on data that is already converted', () => {
    const db = defaultDb();
    db.lots.push({ id: 'x', scrollId: HAT, qty: 1, unitCost: 1, source: 'trade', addedAt: NOW, tradeId: null });
    expect(migrateDb(db, NOW, newId)).toBe(false);
    expect(db.lots).toHaveLength(1);
  });

  it('Store.load converts an old file and saves it', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-mig-')), 'db.json');
    fs.writeFileSync(file, JSON.stringify(oldDb((db) => db.holdings!.push({ scrollId: HAT, qty: 2, avgCost: 0 }))));
    const db = new Store(file).load();
    expect(db.lots).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).holdings).toBeUndefined();
  });
});
