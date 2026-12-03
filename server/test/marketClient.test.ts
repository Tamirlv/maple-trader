import { describe, it, expect } from 'vitest';
import { createMarketClient, BlockedError, NotFoundError } from '../src/marketClient.js';

function fakes(status = 200) {
  const calls: { url: string; ua: string | null }[] = [];
  const sleeps: number[] = [];
  let clock = 1_000_000;
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, ua: new Headers(init?.headers).get('User-Agent') });
    return new Response('<html>ok</html>', { status });
  }) as typeof globalThis.fetch;
  const sleep = async (ms: number) => {
    sleeps.push(ms);
    clock += ms;
  };
  return { calls, sleeps, client: createMarketClient({ fetch, sleep, now: () => clock }) };
}

describe('marketClient', () => {
  it('reads maplestory-classic.com 3000 ms apart with the honest User-Agent', async () => {
    const f = fakes();
    expect(await f.client.getPage('/sitemap-market.xml')).toBe('<html>ok</html>');
    await f.client.getPage('/market/overall-armor-luk-scroll-greater');
    expect(f.sleeps.at(-1)).toBe(3000);
    expect(f.calls.map((c) => c.url)).toEqual([
      'https://maplestory-classic.com/sitemap-market.xml',
      'https://maplestory-classic.com/market/overall-armor-luk-scroll-greater',
    ]);
    expect(f.calls.every((c) => c.ua === 'maple-trader personal price tool')).toBe(true);
  });

  it('never has two requests in flight, even when called at the same time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetch = (async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return new Response('x', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    let clock = 0;
    const client = createMarketClient({ fetch, sleep: async (ms) => void (clock += ms), now: () => clock });
    await Promise.all([1, 2, 3].map(() => client.getPage('/market/icicle')));
    expect(maxInFlight).toBe(1);
    expect(clock).toBe(6000);
  });

  it('a missing page throws NotFoundError and does not jam the queue', async () => {
    let n = 0;
    const fetch = (async () => new Response('x', { status: n++ === 0 ? 404 : 200 })) as unknown as typeof globalThis.fetch;
    const client = createMarketClient({ fetch, sleep: async () => {}, now: () => 0 });
    await expect(client.getPage('/market/gone')).rejects.toBeInstanceOf(NotFoundError);
    await expect(client.getPage('/market/icicle')).resolves.toBe('x');
  });

  it('only allows the market sitemap and market item pages', async () => {
    const f = fakes();
    for (const p of ['/api/market', '/market', '/market/a/b', '/guides/free-market-report', '/sitemap.xml', '/admin/']) {
      await expect(f.client.getPage(p)).rejects.toThrow('path not allowed');
    }
    expect(f.calls).toHaveLength(0);
  });

  it.each([429, 403, 503])('throws BlockedError on %i', async (status) => {
    const f = fakes(status);
    const err = await f.client.getPage('/market/icicle').catch((e) => e);
    expect(err).toBeInstanceOf(BlockedError);
    expect(err.status).toBe(status);
  });
});
