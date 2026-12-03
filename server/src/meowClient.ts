import { BlockedError, NotFoundError } from './marketClient.js';

const BASE = 'https://meowdb.com';
/** NiaDB reuse policy (meowdb.com/reuse): one request every 10 seconds, one at a time. */
const SPACING_MS = 10_000;
/** After MeowDB says stop (403/429/5xx), send nothing more for this long, queued requests included. */
const BLOCK_MS = 60 * 60_000;
/**
 * MeowDB (NiaDB) data may be read only with their permission (meowdb.com/reuse). Their rules: one request at a time,
 * at most one every 10 s, a User-Agent naming the app and a contact, stop on 403/429, no cache-busting.
 * Only these three API paths. Nothing is sent until MEOWDB_APPROVED=1 says NiaDB approved the app.
 */
const ALLOWED = /^\/msclassic\/api\/(search|item-market-summary|item-price-public)\?/;

/** No contact email is set (MEOWDB_CONTACT), so nothing may be sent to MeowDB. */
export class NoContactError extends Error {}

export interface MeowClient {
  getJson<T = unknown>(path: string): Promise<T>;
}

export function createMeowClient(deps: {
  contact: string | undefined;
  /** True only once NiaDB has approved the app (MEOWDB_APPROVED=1). */
  approved: boolean;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): MeowClient {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const contact = deps.contact?.trim();
  let lastStart: number | null = null;
  let blocked: { until: number; status: number } | null = null;
  // Requests run strictly one after another: each waits for the previous one to finish.
  let queue: Promise<unknown> = Promise.resolve();

  async function request<T>(path: string): Promise<T> {
    if (blocked && now() < blocked.until) throw new BlockedError(blocked.status, 'meowdb.com');
    if (lastStart !== null) {
      const wait = lastStart + SPACING_MS - now();
      if (wait > 0) await sleep(wait);
    }
    lastStart = now();
    const res = await doFetch(BASE + path, {
      headers: { 'User-Agent': `maple-trader/1.0 (${contact})`, Accept: 'application/json' },
    });
    if (res.status === 403 || res.status === 429 || res.status >= 500) {
      blocked = { until: now() + BLOCK_MS, status: res.status };
      throw new BlockedError(res.status, 'meowdb.com');
    }
    if (res.status === 404) throw new NotFoundError(`no MeowDB data for ${path}`);
    if (!res.ok) throw new Error(`meowdb.com answered ${res.status} for ${path}`);
    return (await res.json()) as T;
  }

  return {
    getJson<T>(path: string) {
      if (!deps.approved) {
        return Promise.reject(new NoContactError('MeowDB off: waiting for NiaDB permission (MEOWDB_APPROVED not set)'));
      }
      if (!contact) return Promise.reject(new NoContactError('MeowDB skipped: no contact set (MEOWDB_CONTACT)'));
      if (!ALLOWED.test(path)) return Promise.reject(new Error('path not allowed'));
      const result = queue.then(() => request<T>(path));
      queue = result.catch(() => {}); // a failure must not jam the queue
      return result;
    },
  };
}
