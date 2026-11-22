import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { SnapshotFile } from '../cache/snapshot';
import type { AdapterContext } from '../context';
import { getTraceroute, prefetchTraceroute } from '../globalping';

// Fixtures are real responses written by scripts/capture-fixtures.mjs. Network-info answers are
// built from the real network-info fixture with `asns` set to ['174'] for every address, so they
// are test doubles (titled "mutated fixture:"), not captures.
interface Fixture {
  readonly raw: { results: unknown[] } & Record<string, unknown>;
  readonly create: { headers: Record<string, string>; body: { id: string } };
}

function load<T = Fixture>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as T;
}

const trace = load('globalping-traceroute-1probe');
const netInfo = load<{ raw: { data: Record<string, unknown> } & Record<string, unknown> }>('ripestat-network-info-154-54-164-233');

const noBundled: BundledLoader = { find: async () => null, listGhostEvents: async () => [], findGhost: async () => null };

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

interface Net {
  posts: number;
  netInfoIps: string[];
}

function makeCtx(opts: {
  measurement?: unknown;
  postStatus?: number;
  netInfoStatus?: number;
  bundled?: BundledLoader;
}) {
  const net: Net = { posts: 0, netInfoIps: [] };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.startsWith('https://api.globalping.io/v1/measurements')) {
      if (init?.method === 'POST') {
        net.posts++;
        if (opts.postStatus === 429) return json({ error: { message: 'Too many requests' } }, 429, { 'x-ratelimit-reset': '900' });
        return json(trace.create.body, 202, trace.create.headers);
      }
      return json(opts.measurement ?? trace.raw);
    }
    if (url.startsWith('https://stat.ripe.net/data/network-info/')) {
      const ip = new URL(url).searchParams.get('resource') ?? '';
      net.netInfoIps.push(ip);
      if (opts.netInfoStatus !== undefined && opts.netInfoStatus !== 200) return json({ status: 'error' }, opts.netInfoStatus);
      return json({ ...netInfo.raw, title: 'mutated fixture: asns set for every address', data: { ...netInfo.raw.data, asns: ['174'] } });
    }
    return json({}, 404);
  });
  const ctx: AdapterContext = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => new Date(),
    cache: createLocalCache(createMemoryStorage()),
    bundled: opts.bundled ?? noBundled,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, net };
}

const Q = { target: 'one.one.one.one', limit: 1, locations: [{ country: 'US' }] };

describe('getTraceroute enrichment', () => {
  it('mutated fixture: three probes sharing addresses cause one network-info call per distinct routable address', async () => {
    const three = {
      ...trace.raw,
      title: 'mutated fixture: the one probe repeated three times',
      probesCount: 3,
      results: [trace.raw.results[0], trace.raw.results[0], trace.raw.results[0]],
    };
    const { ctx, net } = makeCtx({ measurement: three });
    const r = await getTraceroute(Q, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.value.results.length).toBe(3);
    // 10 hops: 1 timed out, 1 private (10.9.10.137), 8 distinct routable addresses.
    expect(net.netInfoIps.length).toBe(8);
    expect(new Set(net.netInfoIps).size).toBe(8);
  });

  it('private hops get asnStatus private and no lookup; public hops get the looked up ASN and provenance', async () => {
    const { ctx, net } = makeCtx({});
    const r = await getTraceroute(Q, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const hops = r.telemetry.value.results[0]?.hops ?? [];
    expect(hops[1]).toMatchObject({ address: '10.9.10.137', asnStatus: 'private', asn: null, asns: [] });
    expect(net.netInfoIps).not.toContain('10.9.10.137');
    expect(hops[3]).toMatchObject({ asnStatus: 'resolved', asn: 174, asns: [174] });
    expect(hops[3]?.asnProvenance?.badge).toBe('LIVE_STREAM');
    // The probe's ASN (AS36352) never lands on a hop.
    expect(hops.some((h) => h.asn === 36352)).toBe(false);
    expect(hops[2]).toMatchObject({ timedOut: true, asnStatus: 'unresolved' });
  });

  it('all lookups failing still returns the trace', async () => {
    const { ctx } = makeCtx({ netInfoStatus: 500 });
    const r = await getTraceroute(Q, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const hops = r.telemetry.value.results[0]?.hops ?? [];
    expect(hops.length).toBe(10);
    expect(hops[3]).toMatchObject({ asnStatus: 'unresolved', asn: null });
    expect(hops[1]?.asnStatus).toBe('private');
  });

  it('reads the rate limit from the create response on a live result', async () => {
    const { ctx } = makeCtx({});
    const r = await getTraceroute(Q, {}, ctx);
    expect(r.ok && r.telemetry.value.rateLimitRemaining).toBe(249);
  });

  it('rejects a bad target with invalid-input and no request', async () => {
    const { ctx, net } = makeCtx({});
    const r = await getTraceroute({ target: 'AS13335' }, {}, ctx);
    expect(!r.ok && r.error.kind).toBe('invalid-input');
    expect(net.posts).toBe(0);
  });
});

describe('prefetch and initiator', () => {
  it('prefetchTraceroute then getTraceroute with the same query makes one POST', async () => {
    const { ctx, net } = makeCtx({});
    prefetchTraceroute(Q, {}, ctx);
    const r = await getTraceroute(Q, {}, ctx);
    expect(r.ok).toBe(true);
    expect(net.posts).toBe(1);
  });

  it('a different locations value does not join the prefetch', async () => {
    const { ctx, net } = makeCtx({});
    prefetchTraceroute(Q, {}, ctx);
    await getTraceroute({ ...Q, locations: [{ country: 'DE' }] }, {}, ctx);
    await vi.waitFor(() => expect(net.posts).toBe(2));
  });

  it("initiator 'floor' within 15 minutes makes no POST, 'user' makes one", async () => {
    const { ctx, net } = makeCtx({});
    await getTraceroute(Q, { initiator: 'floor' }, ctx);
    expect(net.posts).toBe(1);
    const cached = await getTraceroute(Q, { initiator: 'floor' }, ctx);
    expect(net.posts).toBe(1);
    expect(cached.ok && cached.telemetry.provenance.badge).toBe('CACHED_SNAPSHOT');
    const hops = cached.ok ? (cached.telemetry.value.results[0]?.hops ?? []) : [];
    expect(hops[3]?.asnStatus).toBe('resolved'); // enrichment also runs on the cached path
    const user = await getTraceroute(Q, { initiator: 'user' }, ctx);
    expect(net.posts).toBe(2);
    expect(user.ok && user.telemetry.provenance.badge).toBe('LIVE_STREAM');
  });

  it("initiator 'user' also skips the fresh cache for the enrichment calls", async () => {
    const { ctx, net } = makeCtx({});
    await getTraceroute(Q, { initiator: 'floor' }, ctx);
    const before = net.netInfoIps.length;
    await getTraceroute(Q, { initiator: 'floor' }, ctx);
    expect(net.netInfoIps.length).toBe(before); // served from the 24 h cache
    await getTraceroute(Q, { initiator: 'user' }, ctx);
    expect(net.netInfoIps.length).toBe(before * 2); // fetched again
  });

  it('429 with a bundled snapshot returns CACHED_SNAPSHOT with the snapshot capturedAt', async () => {
    const snap: SnapshotFile = {
      name: 'globalping-traceroute-one-one-one-one',
      source: 'https://api.globalping.io/v1/measurements/2ODpQIsePCD7Cibiw00021Y4j',
      capturedAt: '2026-11-22T03:49:36.173Z',
      provenance: 'CACHED_SNAPSHOT',
      raw: trace.raw,
    };
    const bundled: BundledLoader = { ...noBundled, find: async (n) => (n === snap.name ? snap : null) };
    const { ctx } = makeCtx({ postStatus: 429, bundled });
    const r = await getTraceroute(Q, { initiator: 'user' }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.provenance).toMatchObject({ badge: 'CACHED_SNAPSHOT', capturedAt: snap.capturedAt });
    expect(r.attempts.find((a) => a.step === 'live')?.error?.kind).toBe('rate-limited');
  });

  it('429 with nothing bundled is unavailable', async () => {
    const { ctx } = makeCtx({ postStatus: 429 });
    const r = await getTraceroute(Q, { initiator: 'user' }, ctx);
    expect(!r.ok && r.error.kind).toBe('unavailable');
  });
});
