import express, { type Request, type Response, type NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store } from './store.js';
import { PausedError, type RefreshService } from './refreshService.js';
import type { Db, Label, Trade } from './types.js';
import { splitCost, addLots, sellFromLots, groupLots, OversellError } from './money.js';
import { toLabel, toDisplayName } from './naming.js';
import { scrollHistory } from './scrollHistory.js';
import { tiersError } from './tiers.js';
import { BlockedError } from './marketClient.js';

class BadRequest extends Error {}

const LABELS: Label[] = ['10%', '60%', '100%', 'Chaos'];
const WEEK_MS = 7 * 24 * 60 * 60_000;

function parseLines(db: Db, raw: unknown): { scrollId: number; qty: number }[] {
  if (!Array.isArray(raw)) throw new BadRequest('lines must be a list');
  return raw.map((l) => {
    const scrollId = Number(l?.scrollId);
    const qty = l?.qty;
    if (!db.scrolls.some((s) => s.id === scrollId)) throw new BadRequest(`unknown scroll ${l?.scrollId}`);
    if (!Number.isInteger(qty) || qty < 0) throw new BadRequest('qty must be a whole number, 0 or more');
    return { scrollId, qty };
  });
}

function positive(raw: unknown, name: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) throw new BadRequest(`${name} must be more than 0`);
  return raw;
}

export function createApp(deps: { store: Store; refresh: RefreshService; now: () => Date }) {
  const { store, refresh, now } = deps;
  const app = express();
  app.use(express.json());

  /** My Items rows, each marked with whether you ticked it as in your store. */
  const holdingsOf = (db: Db) => {
    const listed = new Set(db.inStore ?? []);
    return groupLots(db.lots).map((h) => ({ ...h, inStore: listed.has(h.scrollId) }));
  };

  const unitValue = (db: Db, id: number) => db.scrolls.find((s) => s.id === id)?.price?.typical ?? 0;

  function draft(db: Db): Trade {
    let d = db.trades.find((t) => t.status === 'draft');
    if (!d) {
      d = { id: randomUUID(), createdAt: now().toISOString(), status: 'draft', lines: [], totalValue: 0, askingPrice: null, doneAt: null };
      db.trades.push(d);
    }
    return d;
  }

  /** Re-price the draft's lines from current prices. */
  function revalue(db: Db, t: Trade): void {
    t.lines = t.lines.filter((l) => l.qty > 0).map((l) => ({ ...l, unitValue: unitValue(db, l.scrollId) }));
    t.totalValue = t.lines.reduce((s, l) => s + l.qty * l.unitValue, 0);
  }

  // --- scrolls ---
  app.get('/api/scrolls', (_req, res) => {
    res.json(store.load().scrolls);
  });

  app.get('/api/scrolls/:id/history', (req, res) => {
    const db = store.load();
    const id = Number(req.params.id);
    if (!db.scrolls.some((s) => s.id === id)) return res.status(404).json({ error: 'unknown scroll' });
    res.json(scrollHistory(db, id));
  });

  app.patch('/api/scrolls/:id', (req, res) => {
    const db = store.load();
    const s = db.scrolls.find((x) => x.id === Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'unknown scroll' });
    if (req.body.starred !== undefined) s.starred = Boolean(req.body.starred);
    if (req.body.manualPrice !== undefined) {
      const typical = positive(req.body.manualPrice, 'manualPrice');
      s.price = { typical, rangeLow: null, rangeHigh: null, cheapestNow: null, sampleSize: null, windowHours: null, fetchedAt: now().toISOString(), source: 'manual' };
      s.priceStatus = 'ok';
    }
    store.save(db);
    res.json(s);
  });

  app.post('/api/scrolls/:id/fetch', async (req, res, next) => {
    try {
      res.json(await refresh.fetchOne(Number(req.params.id)));
    } catch (e) {
      if ((e as Error).message === 'refresh running') return res.status(409).json({ error: 'A refresh is running' });
      if (e instanceof BlockedError) return res.status(502).json({ error: `Stopped: ${e.message}. Price updates are paused for an hour.` });
      if (e instanceof PausedError) return res.status(429).json({ error: e.message });
      next(e);
    }
  });

  // --- refresh ---
  app.post('/api/refresh', (_req, res) => {
    const r = refresh.start();
    if (r.started) return res.status(202).json(r);
    if (r.reason === 'running') return res.status(409).json({ error: 'A refresh is already running' });
    if (r.reason === 'blocked') {
      const min = Math.ceil(r.retryInSec / 60);
      return res.status(429).json({ error: `The price site asked the app to stop. Try again in ${min} min.`, retryInSec: r.retryInSec });
    }
    res.status(429).json({ error: `Wait ${r.retryInSec}s before refreshing again`, retryInSec: r.retryInSec });
  });
  app.post('/api/refresh/full', (_req, res) => {
    const r = refresh.startFull();
    if (r.started) return res.status(202).json(r);
    if (r.reason === 'running') return res.status(409).json({ error: 'Prices are already loading' });
    const min = Math.ceil(r.retryInSec / 60);
    const wait = min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} m` : `${min} min`;
    const error =
      r.reason === 'blocked'
        ? `The price site asked the app to stop. Try again in ${wait}.`
        : `Prices were just loaded. Try again in ${wait}.`;
    res.status(429).json({ error, retryInSec: r.retryInSec });
  });
  app.post('/api/refresh/stop', (_req, res) => {
    refresh.stop();
    res.status(204).end();
  });

  app.get('/api/refresh', (_req, res) => {
    res.json(refresh.status());
  });

  // --- trade draft ---
  app.get('/api/trade/draft', (_req, res) => {
    const db = store.load();
    const d = draft(db);
    store.save(db);
    res.json(d);
  });

  /** Validate { lines, askingPrice } and write them into the draft. */
  function applyDraftBody(db: Db, d: Trade, body: { lines?: unknown; askingPrice?: unknown }): void {
    const lines = parseLines(db, body.lines);
    const asking = body.askingPrice;
    if (asking !== null && (typeof asking !== 'number' || !Number.isFinite(asking) || asking < 0)) {
      throw new BadRequest('askingPrice must be a number, 0 or more');
    }
    d.lines = lines.map((l) => ({ ...l, unitValue: 0 }));
    d.askingPrice = asking;
  }

  app.put('/api/trade/draft', (req, res) => {
    const db = store.load();
    // A late save from a screen that already finished this trade must not start a copy of it.
    const target = db.trades.find((t) => t.id === req.body.tradeId);
    if (target && target.status === 'done') return res.status(409).json({ error: 'That trade is already done' });
    const d = draft(db);
    applyDraftBody(db, d, req.body);
    revalue(db, d);
    store.save(db);
    res.json(d);
  });

  app.post('/api/trade/draft/done', (req, res) => {
    const db = store.load();
    const d = draft(db);
    if (req.body?.lines !== undefined) applyDraftBody(db, d, req.body);
    revalue(db, d);
    if (d.lines.length === 0) throw new BadRequest('Add at least one scroll');
    const asking = positive(d.askingPrice, 'askingPrice');
    d.status = 'done';
    d.doneAt = now().toISOString();
    db.lots = addLots(db.lots, splitCost(d.lines, asking), { source: 'trade', addedAt: d.doneAt, tradeId: d.id }, randomUUID);
    store.save(db);
    res.json({ trade: d, holdings: holdingsOf(db) });
  });

  app.delete('/api/trade/draft', (_req, res) => {
    const db = store.load();
    db.trades = db.trades.filter((t) => t.status !== 'draft');
    store.save(db);
    res.status(204).end();
  });

  // --- holdings and sales ---
  app.get('/api/holdings', (_req, res) => {
    res.json(holdingsOf(store.load()));
  });

  /** Add scrolls you already had or found. Not a trade: it doesn't count as "spent". */
  app.post('/api/holdings/add', (req, res) => {
    const db = store.load();
    const lines = parseLines(db, req.body.lines).filter((l) => l.qty > 0);
    if (lines.length === 0) throw new BadRequest('Add at least one scroll');
    const { mode } = req.body;
    if (mode !== 'found' && mode !== 'paid') throw new BadRequest('mode must be found or paid');
    const items =
      mode === 'found'
        ? lines.map((l) => ({ ...l, unitCost: 0 }))
        : splitCost(lines.map((l) => ({ ...l, unitValue: unitValue(db, l.scrollId) })), positive(req.body.paid, 'paid'));
    db.lots = addLots(db.lots, items, { source: mode, addedAt: now().toISOString(), tradeId: null }, randomUUID);
    store.save(db);
    res.json(holdingsOf(db));
  });

  app.put('/api/holdings/:id/store', (req, res) => {
    const db = store.load();
    const id = Number(req.params.id);
    if (!db.lots.some((l) => l.scrollId === id && l.qty > 0)) throw new BadRequest(`you do not hold scroll ${req.params.id}`);
    if (typeof req.body.inStore !== 'boolean') throw new BadRequest('inStore must be true or false');
    const rest = (db.inStore ?? []).filter((x) => x !== id);
    db.inStore = req.body.inStore ? [...rest, id] : rest;
    store.save(db);
    res.json(holdingsOf(db));
  });

  app.post('/api/sales', (req, res) => {
    const db = store.load();
    const raw: unknown[] = Array.isArray(req.body.lines) ? req.body.lines : [];
    const lines = parseLines(db, req.body.lines)
      .map((l, i) => {
        const lotId = (raw[i] as { lotId?: unknown })?.lotId;
        if (lotId !== undefined && typeof lotId !== 'string') throw new BadRequest('lotId must be text');
        return lotId ? { ...l, lotId } : l;
      })
      .filter((l) => l.qty > 0);
    if (lines.length === 0) throw new BadRequest('Add at least one scroll');
    const salePrice = positive(req.body.salePrice, 'salePrice');
    const r = sellFromLots(db.lots, lines, salePrice);
    const sale = { id: randomUUID(), createdAt: now().toISOString(), lines: r.saleLines, salePrice, totalCost: r.totalCost, profit: r.profit };
    db.lots = r.lots;
    // Sold the last one: forget the store tick, so buying it again starts unticked.
    db.inStore = (db.inStore ?? []).filter((id) => db.lots.some((l) => l.scrollId === id && l.qty > 0));
    db.sales.push(sale);
    store.save(db);
    res.status(201).json(sale);
  });

  app.get('/api/history', (_req, res) => {
    const db = store.load();
    const trades = db.trades.filter((t) => t.status === 'done').sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
    const sales = [...db.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const since = now().getTime() - WEEK_MS;
    const totals = (fromMs: number) => {
      const spent = trades.filter((t) => Date.parse(t.doneAt!) >= fromMs).reduce((s, t) => s + (t.askingPrice ?? 0), 0);
      const ss = sales.filter((s) => Date.parse(s.createdAt) >= fromMs);
      return { spent, earned: ss.reduce((s, x) => s + x.salePrice, 0), profit: ss.reduce((s, x) => s + x.profit, 0) };
    };
    res.json({ trades, sales, totals: { last7Days: totals(since), allTime: totals(-Infinity) } });
  });

  // --- settings ---
  app.get('/api/settings', (_req, res) => {
    res.json(store.load().settings);
  });

  app.put('/api/settings', (req, res) => {
    const db = store.load();
    const { targetTiers, labelMap } = req.body;
    if (targetTiers !== undefined) {
      const err = tiersError(targetTiers);
      if (err) throw new BadRequest(err);
      db.settings.targetTiers = targetTiers.map((t: { from: number; pct: number }) => ({ from: t.from, pct: t.pct }));
    }
    if (labelMap !== undefined) {
      if (typeof labelMap !== 'object' || !Object.values(labelMap).every((v) => LABELS.includes(v as Label))) {
        throw new BadRequest('labelMap values must be 10%, 60%, 100% or Chaos');
      }
      db.settings.labelMap = labelMap;
      for (const s of db.scrolls) {
        try {
          s.label = toLabel(s.sourceName, labelMap);
          s.displayName = toDisplayName(s.sourceName, s.label);
        } catch {
          /* suffix no longer mapped: keep the old name */
        }
      }
    }
    store.save(db);
    res.json(db.settings);
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BadRequest || err instanceof OversellError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
