import { describe, it, expect } from 'vitest';
import { createMeowClient, NoContactError } from '../src/meowClient.js';
import { BlockedError, NotFoundError } from '../src/marketClient.js';

const SUMMARY = '/msclassic/api/item-market-summary?itemId=97&condition=clean';
const DAILY = '/msclassic/api/item-price-public?itemId=97&condition=clean';

function fakes(status = 200, contact: string | undefined = 'test@example.com', approved = true) {
  const calls: { url: string; ua: string | null }[] = [];
  const sleeps: number[] = [];
  let clock = 1_000_000;
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, ua: new Headers(init?.headers).get('User-Agent') });
    return new Response(JSON.stringify({ ok: true }), { status });
  }) as typeof globalThis.fetch;
  const sleep = async (ms: number) => {
    sleeps.push(ms);
    clock += ms;
  };
  return { calls, sleeps, client: createMeowClient({ contact, approved, fetch, sleep, now: () => clock }) };
}

describe('meowClient', () => {
  it('reads meowdb.com 10000 ms apart (NiaDB reuse policy) with the contact User-Agent', async () => {
    const f = fakes();
    expect(await f.client.getJson(SUMMARY)).toEqual({ ok: true });
    await f.client.getJson(DAILY);
    expect(f.sleeps.at(-1)).toBe(10_000);
    expect(f.calls.map((c) => c.url)).toEqual(['https://meowdb.com' + SUMMARY, 'https://meowdb.com' + DAILY]);
    expect(f.calls.every((c) => c.ua === 'maple-trader/1.0 (test@example.com)')).toBe(true);
  });

  it('never has two requests in flight, even when called at the same time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetch = (async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return new Response('{}', { status: 200 });
    }) as typeof globalThis.fetch;
    const client = createMeowClient({ contact: 'test@example.com', approved: true, fetch, sleep: async () => {}, now: () => 0 });
    await Promise.all([client.getJson(SUMMARY), client.getJson(DAILY), client.getJson(SUMMARY)]);
    expect(maxInFlight).toBe(1);
  });

  it('refuses paths outside the three allowed api paths', async () => {
    const f = fakes();
    await expect(f.client.getJson('/msclassic/api/market-listings?itemId=97&offers=1')).rejects.toThrow('path not allowed');
    expect(f.calls).toHaveLength(0);
  });

  it('sends nothing without a contact', async () => {
    const f = fakes(200, '');
    await expect(f.client.getJson(SUMMARY)).rejects.toBeInstanceOf(NoContactError);
    expect(f.calls).toHaveLength(0);
  });

  it('sends nothing until NiaDB has approved the app', async () => {
    const f = fakes(200, 'test@example.com', false);
    const err = (await f.client.getJson(SUMMARY).catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(NoContactError);
    expect(err.message).toContain('MEOWDB_APPROVED');
    expect(f.calls).toHaveLength(0);
  });

  it.each([403, 429, 500])('throws BlockedError on %i', async (status) => {
    const f = fakes(status);
    const err = (await f.client.getJson(SUMMARY).catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(BlockedError);
    expect(err.message).toBe(`meowdb.com answered ${status}`);
  });

  it('throws NotFoundError on 404', async () => {
    const f = fakes(404);
    await expect(f.client.getJson(SUMMARY)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('meowClient after a block', () => {
  it('rejects queued and later calls without sending them once MeowDB says stop', async () => {
    let calls = 0;
    const fetch = (async () => {
      calls++;
      return new Response('{}', { status: 429 });
    }) as typeof globalThis.fetch;
    const client = createMeowClient({ contact: 'test@example.com', approved: true, fetch, sleep: async () => {}, now: () => 0 });
    const results = await Promise.allSettled([client.getJson(SUMMARY), client.getJson(DAILY), client.getJson(SUMMARY)]);
    expect(results.every((r) => r.status === 'rejected' && r.reason instanceof BlockedError)).toBe(true);
    await expect(client.getJson(DAILY)).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toBe(1);
  });
});
