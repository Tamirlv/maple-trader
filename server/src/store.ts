import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Db } from './types.js';
import { migrateDb } from './migrate.js';
import { DEFAULT_TIERS } from './tiers.js';

export function defaultDb(): Db {
  return {
    scrolls: [],
    trades: [],
    lots: [],
    sales: [],
    settings: {
      targetTiers: DEFAULT_TIERS.map((t) => ({ ...t })),
      labelMap: { Lesser: '100%', Intermediate: '60%', Greater: '10%', Chaos: 'Chaos' },
      lastRefreshAt: null,
    },
  };
}

export class Store {
  constructor(private readonly filePath: string) {}

  load(): Db {
    if (!fs.existsSync(this.filePath)) return defaultDb();
    const db = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Db;
    // Older files keep one averaged row per scroll; convert them to purchases once.
    if (migrateDb(db, new Date().toISOString(), randomUUID)) this.save(db);
    return db;
  }

  /** Atomic: write a temp file, then rename over the real one. */
  save(db: Db): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, this.filePath);
  }
}
