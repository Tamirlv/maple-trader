const BASE = 'https://maplestory-classic.com';
const USER_AGENT = 'maple-trader personal price tool';
const SPACING_MS = 3000;
/**
 * Only the market sitemap and the public market item pages. Never /api/ or /admin/ (see robots.txt).
 * The site's terms allow reading it as long as it doesn't slow the site for others: one page at a time, 3 s apart.
 */
const ALLOWED = /^\/(sitemap-market\.xml|market\/[a-z0-9-]+)$/;

export class BlockedError extends Error {
  constructor(public readonly status: number, public readonly site = 'maplestory-classic.com') {
    super(`${site} answered ${status}`);
  }
}

/** The site has no page for this item (it has had no sales). */
export class NotFoundError extends Error {}

export interface MarketClient {
  getPage(path: string): Promise<string>;
}

export function createMarketClient(
  deps: {
    fetch?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): MarketClient {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  let lastStart: number | null = null;
  // Requests run strictly one after another: each waits for the previous one to finish.
  let queue: Promise<unknown> = Promise.resolve();

  async function request(path: string): Promise<string> {
    if (lastStart !== null) {
      const wait = lastStart + SPACING_MS - now();
      if (wait > 0) await sleep(wait);
    }
    lastStart = now();
    const res = await doFetch(BASE + path, { headers: { 'User-Agent': USER_AGENT } });
    if (res.status === 403 || res.status === 429 || res.status >= 500) throw new BlockedError(res.status);
    if (res.status === 404) throw new NotFoundError(`no page for ${path}`);
    if (!res.ok) throw new Error(`maplestory-classic.com answered ${res.status} for ${path}`);
    return res.text();
  }

  return {
    getPage(path) {
      if (!ALLOWED.test(path)) return Promise.reject(new Error('path not allowed'));
      const result = queue.then(() => request(path));
      queue = result.catch(() => {}); // a failure must not jam the queue
      return result;
    },
  };
}
