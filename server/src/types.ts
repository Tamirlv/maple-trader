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
  /** 'meowdb' = MeowDB (NiaDB) last-24 h median; 'market' = maplestory-classic.com; 'mesos' = older mesos.watch prices. */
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
  /** MeowDB's item number. Missing = not looked up yet; null = MeowDB doesn't have this item. */
  meowId?: number | null;
}

export interface TradeLine {
  scrollId: number;
  qty: number;
  unitValue: number;
}

export interface Trade {
  id: string;
  createdAt: string;
  status: 'draft' | 'done';
  lines: TradeLine[];
  totalValue: number;
  askingPrice: number | null;
  doneAt: string | null;
}

/** One purchase of a scroll you still hold (some or all of). */
export interface Lot {
  id: string;
  scrollId: number;
  qty: number;
  unitCost: number;
  source: 'trade' | 'found' | 'paid';
  addedAt: string;
  tradeId: string | null;
  /** Shown instead of the date when the exact time is unknown (lots rebuilt from older data). */
  note?: string;
}

/** My Items row: all purchases of one scroll, grouped. Derived from lots, never stored. */
export interface Holding {
  scrollId: number;
  qty: number;
  avgCost: number;
  lots: Lot[];
  /** Ticked as listed in your in-game store. Added by the API, not by groupLots. */
  inStore?: boolean;
}

export interface SaleLine {
  scrollId: number;
  qty: number;
  unitCost: number;
  /** The purchase these scrolls came from. Missing on sales saved before purchases existed. */
  lotId?: string;
}

export interface Sale {
  id: string;
  createdAt: string;
  lines: SaleLine[];
  salePrice: number;
  totalCost: number;
  profit: number;
}

/** From this trade total (mesos) up, pay at most pct% of the value. */
export interface TargetTier {
  from: number;
  pct: number;
}

export interface Settings {
  /** Price levels, sorted, the first starting at 0. Picked by the whole trade's total value. */
  targetTiers: TargetTier[];
  /** Old single target, from before price levels. Not used anymore. */
  targetPct?: number;
  labelMap: Record<string, Label>;
  lastRefreshAt: string | null;
  /** Set when the price site blocked us; no requests until then. Missing in older data files. */
  blockedUntil?: string | null;
  /** Set when MeowDB blocked us; until then prices come from maplestory-classic.com only. */
  meowBlockedUntil?: string | null;
  /** Progress of "Load all prices". Missing until the first run. */
  fullRun?: FullRun;
}

export interface FullRun {
  startedAt: string;
  /** Scroll ids whose page hasn't been read yet in this run. */
  remaining: number[];
  completedAt: string | null;
  withSales: number;
  noSales: number;
  /** 'meowdb' for current loads (MeowDB first); 'market' for older maplestory-classic.com loads; missing on mesos.watch loads. */
  source?: 'market' | 'meowdb';
}

export interface Db {
  scrolls: Scroll[];
  trades: Trade[];
  lots: Lot[];
  /** Old format (one averaged row per scroll). Converted to lots on load, then removed. */
  holdings?: { scrollId: number; qty: number; avgCost: number }[];
  sales: Sale[];
  /** Scroll ids you ticked as listed in your in-game store. Missing in older data files. */
  inStore?: number[];
  settings: Settings;
}
