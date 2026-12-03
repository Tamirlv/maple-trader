// Types mirror server/src/types.ts
/** 'Star' marks a throwing star, 'Crafting' a crafting catalyst (neither is a scroll). */
export type Label = '10%' | '60%' | '100%' | 'Chaos' | 'Star' | 'Crafting';
export type PriceStatus = 'ok' | 'no-sales' | 'unreadable' | 'never';

export interface Price {
  typical: number;
  rangeLow: number | null;
  rangeHigh: number | null;
  cheapestNow: number | null;
  sampleSize: number | null;
  windowHours: number | null;
  fetchedAt: string;
  source: 'meowdb' | 'market' | 'mesos' | 'manual';
}
export interface Scroll {
  id: number;
  slug: string;
  sourceName: string;
  displayName: string;
  label: Label;
  starred: boolean;
  price: Price | null;
  priceStatus: PriceStatus;
  /** MeowDB's item number (for the NiaDB link). Missing = not looked up yet; null = not on MeowDB. */
  meowId?: number | null;
}
export interface TradeLine { scrollId: number; qty: number; unitValue: number }
export interface Trade {
  id: string;
  createdAt: string;
  status: 'draft' | 'done';
  lines: TradeLine[];
  totalValue: number;
  askingPrice: number | null;
  doneAt: string | null;
}
export interface Lot {
  id: string;
  scrollId: number;
  qty: number;
  unitCost: number;
  source: 'trade' | 'found' | 'paid';
  addedAt: string;
  tradeId: string | null;
  note?: string;
}
/** My Items row: all purchases of one scroll. */
/** inStore: you ticked it as listed in your in-game store. */
export interface Holding { scrollId: number; qty: number; avgCost: number; lots: Lot[]; inStore?: boolean }
export interface SaleLine { scrollId: number; qty: number; unitCost: number; lotId?: string }
export interface Sale { id: string; createdAt: string; lines: SaleLine[]; salePrice: number; totalCost: number; profit: number }
/** From this trade total (mesos) up, pay at most pct% of the value. */
export interface TargetTier { from: number; pct: number }
export interface Settings { targetTiers: TargetTier[]; labelMap: Record<string, Label>; lastRefreshAt: string | null }
export interface RefreshStatus {
  running: boolean;
  done: number;
  total: number;
  lastRefreshAt: string | null;
  stoppedReason: string | null;
  cooldownEndsAt: string | null;
  blockedUntil: string | null;
  mode: 'quick' | 'full' | null;
  fullRemaining: number;
  fullCompletedAt: string | null;
  fullNextAt: string | null;
  fullSummary: { withSales: number; noSales: number } | null;
  /** Why MeowDB was skipped in the last run (e.g. no contact set), or null. */
  note?: string | null;
}
export interface Totals { spent: number; earned: number; profit: number }
export interface History { trades: Trade[]; sales: Sale[]; totals: { last7Days: Totals; allTime: Totals } }
export type ScrollEvent =
  | { kind: 'bought'; at: string; qty: number; unitCost: number; paid: number; withOthers: boolean }
  | { kind: 'added'; at: string; qty: number; unitCost: number | null; source: Lot['source']; note?: string }
  | { kind: 'sold'; at: string; qty: number; cost: number; salePrice: number; withOthers: boolean; profit: number | null };
export interface ScrollHistory { events: ScrollEvent[]; summary: { bought: number; sold: number } }

/** Thrown when the local server can't be reached at all. */
export class OfflineError extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new OfflineError('Server unreachable');
  }
  if (res.status === 204) return undefined as T;
  // Vite's proxy answers 502/504 with a non-JSON body when the server is down.
  const data = await res.json().catch(() => null);
  if (data === null && !res.ok) throw new OfflineError('Server unreachable');
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

type Lines = { scrollId: number; qty: number }[];

export const api = {
  scrolls: () => call<Scroll[]>('GET', '/api/scrolls'),
  patchScroll: (id: number, body: { starred?: boolean; manualPrice?: number }) => call<Scroll>('PATCH', `/api/scrolls/${id}`, body),
  scrollHistory: (id: number) => call<ScrollHistory>('GET', `/api/scrolls/${id}/history`),
  fetchScroll: (id: number) => call<Scroll>('POST', `/api/scrolls/${id}/fetch`),
  startRefresh: () => call<{ started: true }>('POST', '/api/refresh'),
  refreshStatus: () => call<RefreshStatus>('GET', '/api/refresh'),
  startFullLoad: () => call<{ started: true }>('POST', '/api/refresh/full'),
  stopRefresh: () => call<void>('POST', '/api/refresh/stop'),
  draft: () => call<Trade>('GET', '/api/trade/draft'),
  saveDraft: (lines: Lines, askingPrice: number | null, tradeId: string | null) => call<Trade>('PUT', '/api/trade/draft', { lines, askingPrice, tradeId }),
  /** Finish with the screen's final lines and price in one call, so no pending save can race it. */
  finishDraft: (lines: Lines, askingPrice: number) => call<{ trade: Trade; holdings: Holding[] }>('POST', '/api/trade/draft/done', { lines, askingPrice }),
  clearDraft: () => call<void>('DELETE', '/api/trade/draft'),
  holdings: () => call<Holding[]>('GET', '/api/holdings'),
  addItems: (lines: Lines, mode: 'found' | 'paid', paid?: number) => call<Holding[]>('POST', '/api/holdings/add', { lines, mode, paid }),
  /** Lines without lotId sell the oldest purchases first. */
  sell: (lines: (Lines[number] & { lotId?: string })[], salePrice: number) => call<Sale>('POST', '/api/sales', { lines, salePrice }),
  setInStore: (scrollId: number, inStore: boolean) => call<Holding[]>('PUT', `/api/holdings/${scrollId}/store`, { inStore }),
  history: () => call<History>('GET', '/api/history'),
  settings: () => call<Settings>('GET', '/api/settings'),
  saveSettings: (body: Partial<Pick<Settings, 'targetTiers' | 'labelMap'>>) => call<Settings>('PUT', '/api/settings', body),
};
