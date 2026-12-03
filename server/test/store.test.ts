import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, defaultDb } from '../src/store.js';

let file: string;
beforeEach(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-store-')), 'data', 'db.json');
});

describe('Store', () => {
  it('load on missing file returns defaultDb', () => {
    const db = new Store(file).load();
    expect(db.settings.targetTiers).toEqual([
      { from: 0, pct: 70 },
      { from: 50_000, pct: 75 },
      { from: 200_000, pct: 80 },
      { from: 500_000, pct: 85 },
      { from: 1_000_000, pct: 90 },
    ]);
    expect(db.settings.labelMap.Greater).toBe('10%');
    expect(db.settings.labelMap.Intermediate).toBe('60%');
    expect(db.settings.labelMap.Lesser).toBe('100%');
    expect(db.settings.labelMap.Chaos).toBe('Chaos');
    expect(db.settings.lastRefreshAt).toBeNull();
    expect(db.scrolls).toEqual([]);
  });

  it('save then load round-trips', () => {
    const store = new Store(file);
    const db = defaultDb();
    db.lots.push({ id: 'l1', scrollId: 1, qty: 2, unitCost: 13043.67, source: 'trade', addedAt: '2026-11-09T10:00:00Z', tradeId: 't1' });
    store.save(db);
    expect(store.load()).toEqual(db);
  });

  it('save leaves no tmp file', () => {
    const store = new Store(file);
    store.save(defaultDb());
    expect(fs.existsSync(file + '.tmp')).toBe(false);
    expect(fs.existsSync(file)).toBe(true);
  });
});
