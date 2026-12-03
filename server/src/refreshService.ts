import type { Store } from './store.js';
import type { Db, Scroll } from './types.js';
import { marketSlug, parseMarketPage } from './priceParser.js';
import { BlockedError, NotFoundError, type MarketClient } from './marketClient.js';
import { NoContactError, type MeowClient } from './meowClient.js';
import { findMeowId, meowPrice } from './meowParser.js';

/** Only against double clicks: MeowDB prices change all day, so a refresh may run again soon. */
const COOLDOWN_MS = 30_000;
const HOUR_MS = 60 * 60_000;
/** After a price site blocks us or asks us to slow down, make no requests for this long. */
const BLOCK_PAUSE_MS = HOUR_MS;

export type StartResult =
  | { started: true }
  | { started: false; reason: 'running' }
  | { started: false; reason: 'cooldown' | 'blocked'; retryInSec: number };

export interface RefreshStatus {
  running: boolean;
  mode: 'quick' | 'full' | null;
  /** Items still to read in an unfinished "Load all prices" run (0 when none). */
  fullRemaining: number;
  fullCompletedAt: string | null;
  /** Always null: "Load all prices" may run any time. Kept for the web app. */
  fullNextAt: string | null;
  fullSummary: { withSales: number; noSales: number } | null;
  done: number;
  total: number;
  lastRefreshAt: string | null;
  stoppedReason: string | null;
  cooldownEndsAt: string | null;
  blockedUntil: string | null;
  /** Why MeowDB was skipped in the last run (e.g. no contact set), or null. */
  note: string | null;
}

/** Thrown by fetchOne while requests are paused after a block. */
export class PausedError extends Error {}

export type RefreshService = ReturnType<typeof createRefreshService>;

const pagePath = (s: Scroll) => `/market/${marketSlug(s.sourceName)}`;
const meowPath = {
  search: (name: string) => `/msclassic/api/search?q=${encodeURIComponent(name)}&locale=en`,
  summary: (id: number) => `/msclassic/api/item-market-summary?itemId=${id}&condition=clean`,
  daily: (id: number) => `/msclassic/api/item-price-public?itemId=${id}&condition=clean`,
};

/** Apply one market page to an item in place. */
function applyPage(scroll: Scroll, html: string, fetchedAt: string): void {
  const r = parseMarketPage(html, fetchedAt);
  if (r.status === 'ok') {
    scroll.price = r.price;
    scroll.priceStatus = 'ok';
  } else {
    scroll.priceStatus = r.status; // keep the old price either way
  }
}

type ReadResult = 'ok' | 'no-sales' | 'unreadable';

export function createRefreshService(store: Store, clients: { market: MarketClient; meow: MeowClient }, now: () => Date) {
  const { market, meow } = clients;
  let running: Promise<void> | null = null;
  let mode: 'quick' | 'full' | null = null;
  let stopRequested = false;
  let done = 0;
  let total = 0;
  let stoppedReason: string | null = null;
  let note: string | null = null;
  const inFlight = new Map<number, Promise<Scroll>>();

  const cooldownEnd = (db: Db): number | null =>
    db.settings.lastRefreshAt ? Date.parse(db.settings.lastRefreshAt) + COOLDOWN_MS : null;

  /** Time left in the block pause, in ms (0 when not blocked). */
  const blockedLeft = (db: Db): number =>
    db.settings.blockedUntil ? Math.max(0, Date.parse(db.settings.blockedUntil) - now().getTime()) : 0;

  /** Read, change and save with no await in between, so other requests' writes are never lost. */
  function update(mut: (db: Db) => void): void {
    const db = store.load();
    mut(db);
    store.save(db);
  }

  const edit = (id: number, mut: (s: Scroll) => void) =>
    update((db) => {
      const s = db.scrolls.find((x) => x.id === id);
      if (s) mut(s);
    });

  function recordBlock(): void {
    update((db) => {
      db.settings.blockedUntil = new Date(now().getTime() + BLOCK_PAUSE_MS).toISOString();
    });
  }

  /** MeowDB: find the item once (by game id), then its last-24-hours price. 'fallback' = use the market page. */
  async function readMeow(scroll: Scroll): Promise<'ok' | 'fallback'> {
    const pausedUntil = store.load().settings.meowBlockedUntil;
    if (pausedUntil && Date.parse(pausedUntil) > now().getTime()) {
      note ??= `MeowDB paused until ${pausedUntil}; using maplestory-classic.com`;
      return 'fallback';
    }
    try {
      let meowId = scroll.meowId;
      if (meowId === undefined) {
        const found = findMeowId(await meow.getJson(meowPath.search(scroll.sourceName)), scroll.id);
        if (found === undefined) return 'fallback'; // malformed answer: don't remember anything, ask again next time
        meowId = found;
        edit(scroll.id, (s) => (s.meowId = found));
      }
      if (meowId === null) return 'fallback';
      const summary = await meow.getJson(meowPath.summary(meowId));
      const daily = await meow.getJson(meowPath.daily(meowId));
      const price = meowPrice(summary, daily, now().toISOString());
      if (!price) return 'fallback';
      edit(scroll.id, (s) => {
        s.price = price;
        s.priceStatus = 'ok';
      });
      return 'ok';
    } catch (e) {
      if (e instanceof NoContactError) {
        note = e.message;
        return 'fallback';
      }
      if (e instanceof BlockedError) {
        // MeowDB said stop: ask it nothing for an hour (saved, so a restart keeps it), use the market pages meanwhile.
        update((db) => {
          db.settings.meowBlockedUntil = new Date(now().getTime() + BLOCK_PAUSE_MS).toISOString();
        });
        note = `MeowDB paused for an hour (${e.message}); using maplestory-classic.com`;
        return 'fallback';
      }
      return 'fallback'; // 404, an odd status or a body that isn't JSON: use the market page for this item
    }
  }

  /** maplestory-classic.com: one market page. A missing page means the item has had no sales there. */
  async function readMarket(id: number, path: string): Promise<ReadResult> {
    let html: string | null;
    try {
      html = await market.getPage(path);
    } catch (e) {
      if (e instanceof BlockedError) throw e;
      if (!(e instanceof NotFoundError)) return 'unreadable'; // one bad page must not stop a whole load
      html = null;
    }
    let status = 'never' as Scroll['priceStatus'];
    update((db) => {
      const scroll = db.scrolls.find((s) => s.id === id);
      if (!scroll) return;
      if (html === null) scroll.priceStatus = 'no-sales';
      else applyPage(scroll, html, now().toISOString());
      status = scroll.priceStatus;
    });
    return status === 'ok' || status === 'no-sales' ? status : 'unreadable';
  }

  /** One item: MeowDB first, maplestory-classic.com when MeowDB has nothing for it. */
  async function readItem(id: number): Promise<ReadResult> {
    const scroll = store.load().scrolls.find((s) => s.id === id);
    if (!scroll) return 'unreadable';
    if ((await readMeow(scroll)) === 'ok') return 'ok';
    return readMarket(id, pagePath(scroll));
  }

  /** "Refresh": your items, starred items and the scrolls in the current trade. */
  async function run(): Promise<void> {
    try {
      const db = store.load();
      const draft = db.trades.find((t) => t.status === 'draft');
      const ids = new Set([
        ...db.lots.map((l) => l.scrollId),
        ...db.scrolls.filter((s) => s.starred).map((s) => s.id),
        ...(draft?.lines.map((l) => l.scrollId) ?? []),
      ]);
      const targets = db.scrolls.filter((s) => ids.has(s.id)).sort((a, b) => a.id - b.id);
      done = 0;
      total = targets.length;
      for (const s of targets) {
        await readItem(s.id);
        done++;
      }
    } catch (e) {
      if (e instanceof BlockedError) recordBlock();
      stoppedReason = `Stopped: ${(e as Error).message}`;
    } finally {
      update((db) => {
        db.settings.lastRefreshAt = now().toISOString();
      });
    }
  }

  /** "Load all prices": every scroll once; resumes an unfinished run. Any time, no daily limit. */
  async function runFull(): Promise<void> {
    try {
      const prev = store.load().settings.fullRun;
      if (!prev || prev.completedAt !== null || prev.source !== 'meowdb') {
        update((db) => {
          db.settings.fullRun = {
            startedAt: now().toISOString(),
            remaining: db.scrolls.map((s) => s.id).sort((a, b) => a - b),
            completedAt: null,
            withSales: 0,
            noSales: 0,
            source: 'meowdb',
          };
          if (db.scrolls.length === 0) db.settings.fullRun.completedAt = now().toISOString();
        });
      }
      const ids = [...store.load().settings.fullRun!.remaining];
      done = 0;
      total = ids.length;
      for (const id of ids) {
        if (stopRequested) return;
        const result = await readItem(id);
        update((db) => {
          const fr = db.settings.fullRun!;
          if (result === 'ok') fr.withSales++;
          if (result === 'no-sales') fr.noSales++;
          fr.remaining = fr.remaining.filter((x) => x !== id);
          if (fr.remaining.length === 0) fr.completedAt = now().toISOString();
        });
        done++;
      }
    } catch (e) {
      if (e instanceof BlockedError) recordBlock();
      stoppedReason = `Stopped: ${(e as Error).message}`;
    } finally {
      update((db) => {
        db.settings.lastRefreshAt = now().toISOString();
      });
    }
  }

  function launch(kind: 'quick' | 'full'): void {
    done = 0;
    total = 1;
    stoppedReason = null;
    note = null;
    stopRequested = false;
    mode = kind;
    running = (kind === 'quick' ? run() : runFull()).finally(() => {
      running = null;
      mode = null;
    });
  }

  async function fetchItem(scrollId: number): Promise<Scroll> {
    if (!store.load().scrolls.some((s) => s.id === scrollId)) throw new Error(`unknown scroll ${scrollId}`);
    try {
      await readItem(scrollId);
    } catch (e) {
      if (e instanceof BlockedError) recordBlock();
      throw e;
    }
    return store.load().scrolls.find((s) => s.id === scrollId)!;
  }

  return {
    start(): StartResult {
      if (running) return { started: false, reason: 'running' };
      const db = store.load();
      const blocked = blockedLeft(db);
      if (blocked > 0) return { started: false, reason: 'blocked', retryInSec: Math.ceil(blocked / 1000) };
      const end = cooldownEnd(db);
      const left = end === null ? 0 : end - now().getTime();
      if (left > 0) return { started: false, reason: 'cooldown', retryInSec: Math.ceil(left / 1000) };
      launch('quick');
      return { started: true };
    },

    /** "Load all prices". One run at a time; any time (an unfinished run resumes). */
    startFull(): StartResult {
      if (running) return { started: false, reason: 'running' };
      const blocked = blockedLeft(store.load());
      if (blocked > 0) return { started: false, reason: 'blocked', retryInSec: Math.ceil(blocked / 1000) };
      launch('full');
      return { started: true };
    },

    /** Stop a running "Load all prices" after the current item. Progress is kept. */
    stop(): void {
      if (mode === 'full') stopRequested = true;
    },

    status(): RefreshStatus {
      const db = store.load();
      const end = cooldownEnd(db);
      const fr = db.settings.fullRun;
      const current = fr?.source === 'meowdb';
      return {
        running: running !== null,
        mode,
        fullRemaining: current && fr.completedAt === null ? fr.remaining.length : 0,
        fullCompletedAt: fr?.completedAt ?? null,
        fullNextAt: null,
        fullSummary: fr?.completedAt ? { withSales: fr.withSales, noSales: fr.noSales } : null,
        done,
        total,
        lastRefreshAt: db.settings.lastRefreshAt,
        stoppedReason,
        cooldownEndsAt: end !== null && end > now().getTime() ? new Date(end).toISOString() : null,
        blockedUntil: blockedLeft(db) > 0 ? db.settings.blockedUntil! : null,
        note,
      };
    },

    /** Trade-time read of one item. Not subject to the cooldown; one request chain per item at a time. */
    fetchOne(scrollId: number): Promise<Scroll> {
      if (running) return Promise.reject(new Error('refresh running'));
      if (blockedLeft(store.load()) > 0) {
        return Promise.reject(new PausedError('Price updates are paused for a while because a price site asked the app to stop'));
      }
      const existing = inFlight.get(scrollId);
      if (existing) return existing;
      const p = fetchItem(scrollId).finally(() => inFlight.delete(scrollId));
      inFlight.set(scrollId, p);
      return p;
    },

    async whenIdle(): Promise<void> {
      await running;
    },
  };
}
