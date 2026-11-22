import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { AdapterContext } from '../context';
import { fetchTracerouteLive, normalizeTracerouteTarget, tracerouteQueryKey } from '../globalping';

// Fixtures are real Globalping responses written by scripts/capture-fixtures.mjs.
interface Fixture {
  readonly raw: Record<string, unknown>;
  readonly create: { headers: Record<string, string>; body: { id: string; probesCount: number } };
}

function load(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as Fixture;
}

const emptyLoader: BundledLoader = {
  find: async () => null,
  listGhostEvents: async () => [],
  findGhost: async () => null,
};

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function makeCtx(fetchImpl: (url: string, init: RequestInit | undefined) => Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => fetchImpl(String(input), init));
  const ctx: AdapterContext = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => new Date(Date.now()),
    cache: createLocalCache(createMemoryStorage()),
    bundled: emptyLoader,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, fetchMock };
}

const Q = { target: 'one.one.one.one', limit: 1, locations: [{ country: 'US' }] };

describe('fetchTracerouteLive', () => {
  const f = load('globalping-traceroute-1probe');
  const inProgress = { ...f.raw, status: 'in-progress', results: [] };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-22T04:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits 500 ms after each response, stops when the status changes, and reads the rate limit', async () => {
    const pollTimes: number[] = [];
    let polls = 0;
    const { ctx, fetchMock } = makeCtx(async (_url, init) => {
      if (init?.method === 'POST') return json(f.create.body, 202, f.create.headers);
      pollTimes.push(Date.now());
      polls++;
      return polls < 3 ? json(inProgress, 200) : json(f.raw, 200);
    });
    const p = fetchTracerouteLive(Q, 'one.one.one.one', ctx, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(2000);
    const r = await p;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(polls).toBe(3); // stopped as soon as the status was 'finished'
    expect(fetchMock).toHaveBeenCalledTimes(4); // one POST, three GETs
    expect(pollTimes[1]! - pollTimes[0]!).toBe(500);
    expect(pollTimes[2]! - pollTimes[1]!).toBe(500);
    expect(r.value.raw).toEqual(f.raw);
    expect(r.value.rateLimitRemaining).toBe(249); // x-ratelimit-remaining on the real create response
  });

  it('sends the documented request body', async () => {
    const { ctx, fetchMock } = makeCtx(async (_url, init) =>
      init?.method === 'POST' ? json(f.create.body, 202, f.create.headers) : json(f.raw, 200),
    );
    await fetchTracerouteLive({ ...Q, protocol: 'ICMP', ipVersion: 4 }, 'one.one.one.one', ctx, new AbortController().signal);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.globalping.io/v1/measurements');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      type: 'traceroute',
      target: 'one.one.one.one',
      limit: 1,
      locations: [{ country: 'US' }],
      measurementOptions: { protocol: 'ICMP', ipVersion: 4 },
    });
  });

  it('429 gives rate-limited with retryAfterSeconds', async () => {
    const { ctx } = makeCtx(async () => json({ error: { type: 'too_many_requests', message: 'Too many requests' } }, 429, { 'x-ratelimit-reset': '1200' }));
    const r = await fetchTracerouteLive(Q, 'one.one.one.one', ctx, new AbortController().signal);
    expect(!r.ok && r.error).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 1200 });
  });

  it.each([
    [400, 'Invalid parameters'],
    [403, 'Forbidden'],
    [422, 'No suitable probes found'],
  ])('HTTP %i gives an http error carrying the API message', async (status, message) => {
    const { ctx } = makeCtx(async () => json({ error: { type: 'x', message } }, status));
    const r = await fetchTracerouteLive(Q, 'one.one.one.one', ctx, new AbortController().signal);
    expect(!r.ok && r.error.kind).toBe('http');
    expect(!r.ok && r.error.status).toBe(status);
    expect(!r.ok && r.error.message).toContain(message);
  });

  it('the total timeout stops polling', async () => {
    let polls = 0;
    const { ctx } = makeCtx(async (_url, init) => {
      if (init?.method === 'POST') return json(f.create.body, 202, f.create.headers);
      polls++;
      return json(inProgress, 200);
    });
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 40_000);
    const p = fetchTracerouteLive(Q, 'one.one.one.one', ctx, ctrl.signal);
    await vi.advanceTimersByTimeAsync(40_000);
    const r = await p;
    expect(!r.ok && r.error.kind).toBe('timeout');
    const seen = polls;
    await vi.advanceTimersByTimeAsync(5000);
    expect(polls).toBe(seen); // no further polls after the abort
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('target and query key', () => {
  it('accepts domains and host addresses, rejects ASNs and prefixes', () => {
    expect(normalizeTracerouteTarget('One.One.One.One.')).toEqual({ ok: true, value: 'one.one.one.one' });
    expect(normalizeTracerouteTarget('1.1.1.1')).toEqual({ ok: true, value: '1.1.1.1' });
    for (const bad of ['AS13335', '1.1.1.0/24', 'localhost', '']) {
      const r = normalizeTracerouteTarget(bad);
      expect(!r.ok && r.error.kind).toBe('invalid-input');
    }
  });

  it('is the same for the same locations in any order, and differs for a different probe set', () => {
    const a = tracerouteQueryKey({ target: 't', locations: [{ country: 'US' }, { country: 'DE' }] }, 't');
    const b = tracerouteQueryKey({ target: 't', locations: [{ country: 'DE' }, { country: 'US' }] }, 't');
    const c = tracerouteQueryKey({ target: 't', locations: [{ country: 'US' }] }, 't');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(tracerouteQueryKey({ target: 't', limit: 1 }, 't')).not.toBe(tracerouteQueryKey({ target: 't', limit: 3 }, 't'));
  });
});
