import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultContext } from '../../src/adapters';
import type { AdapterContext } from '../../src/adapters';
import { parseSnapshotFile } from '../../src/adapters/cache/snapshot';
import { captureGhostSnapshot, checkRpki, getOutageSignals, risLiveSample, runTraceroute } from './tools';
import type { ToolResult } from './tools';

// Test doubles for the network. These are inputs to the code under test, not telemetry shown to a player.
const RIPESTAT_BODY = {
  status: 'ok',
  data: {
    resource: '64500',
    prefix: '192.0.2.0/24',
    status: 'invalid_length',
    validating_roas: [{ origin: '64500', prefix: '192.0.2.0/23', max_length: 23, validity: 'invalid_length' }],
    validator: 'routinator',
  },
};

const fixedNow = new Date('2026-11-20T10:00:00.000Z');

function fakeFetch(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function contextWith(overrides: Partial<AdapterContext>): AdapterContext {
  return { ...createDefaultContext({ env: 'node' }), now: () => fixedNow, ...overrides };
}

function parse(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

describe('check_rpki', () => {
  it('reports state, maxLength cause, validating ROAs and provenance', async () => {
    const result = await checkRpki({ asn: 'as64500', prefix: '192.0.2.0/24' }, contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }));
    const out = parse(result);
    expect(result.isError).toBeUndefined();
    expect(out['asn']).toBe('AS64500');
    expect(out['state']).toBe('Invalid');
    expect(out['gameLabel']).toBe('Cursed');
    expect(out['cause']).toBe('max-length-violation');
    expect(out['validatingRoas']).toEqual([{ originAsn: 'AS64500', prefix: '192.0.2.0/23', maxLength: 23, verdict: 'invalid_length' }]);
    expect(out['provenance']).toMatchObject({ badge: 'LIVE_STREAM', capturedAt: fixedNow.toISOString() });
  });

  it('returns an error result for a bad prefix instead of throwing', async () => {
    const result = await checkRpki({ asn: 64500, prefix: 'not-a-prefix' }, contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }));
    expect(result.isError).toBe(true);
  });
});

describe('run_traceroute', () => {
  it('returns hops with RTT, hop origin ASN apart from the probe ASN, and the provenance badge', async () => {
    // Real Globalping fixture written by scripts/capture-fixtures.mjs.
    const fixture = JSON.parse(
      await readFile(new URL('../../src/adapters/__fixtures__/globalping-traceroute-1probe.json', import.meta.url), 'utf8'),
    ) as { raw: unknown; create: { body: unknown; headers: Record<string, string> } };
    const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
    const fetchStub: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('stat.ripe.net')) return json({ status: 'ok', data: { asns: ['174'], prefix: '154.48.0.0/12' } });
      return init?.method === 'POST' ? json(fixture.create.body, 202, fixture.create.headers) : json(fixture.raw);
    };
    const result = await runTraceroute({ target: 'one.one.one.one', country: 'us', limit: 1 }, contextWith({ fetch: fetchStub, now: () => new Date() }));
    const out = parse(result);
    expect(result.isError).toBeUndefined();
    expect(out['target']).toBe('one.one.one.one');
    expect(out['provenance']).toMatchObject({ badge: 'LIVE_STREAM' });
    const probe = (out['probes'] as { probeAsn: string; hops: Record<string, unknown>[] }[])[0];
    expect(probe?.probeAsn).toBe('AS36352');
    expect(probe?.hops.length).toBe(10);
    expect(probe?.hops[2]).toMatchObject({ ttl: 3, timedOut: true, rttAvgMs: null });
    expect(probe?.hops[1]).toMatchObject({ address: '10.9.10.137', asnStatus: 'private', asn: null });
    expect(probe?.hops[3]).toMatchObject({ asn: 'AS174', asnStatus: 'resolved' });
  });
});

describe('get_outage_signals', () => {
  it('returns bgp and ping-slash24 series with null gaps kept and a provenance badge for each', async () => {
    // Real IODA fixtures written by scripts/capture-fixtures.mjs.
    const load = async (name: string): Promise<{ raw: unknown }> =>
      JSON.parse(await readFile(new URL(`../../src/adapters/__fixtures__/${name}.json`, import.meta.url), 'utf8')) as { raw: unknown };
    const bgp = await load('ioda-signals-asn-13335-bgp');
    const ping = await load('ioda-signals-asn-13335-ping-slash24');
    const urls: string[] = [];
    const fetchStub: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      return new Response(JSON.stringify(url.includes('datasource=bgp') ? bgp.raw : ping.raw), { status: 200 });
    };
    const result = await getOutageSignals({ entityType: 'asn', code: 'AS13335', hours: 6 }, contextWith({ fetch: fetchStub }));
    const out = parse(result);
    expect(result.isError).toBeUndefined();
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('/v2/signals/raw/asn/13335?');
    expect(out['windowHours']).toBe(6);
    const b = out['bgp'] as { series: { datasource: string; values: (number | null)[] }[]; provenance: unknown };
    const p = out['pingSlash24'] as { series: { datasource: string }[]; provenance: unknown };
    expect(b.series[0]?.datasource).toBe('bgp');
    expect(b.series[0]?.values.at(-1)).toBeNull();
    expect(p.series[0]?.datasource).toBe('ping-slash24');
    expect(b.provenance).toMatchObject({ badge: 'LIVE_STREAM', capturedAt: fixedNow.toISOString() });
    expect(p.provenance).toMatchObject({ badge: 'LIVE_STREAM' });
  });
});

describe('capture_ghost_snapshot', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'frankenet-mcp-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes the untouched live response with source and capturedAt in the snapshot format', async () => {
    const result = await captureGhostSnapshot(
      { kind: 'ripestat-rpki', params: { asn: 64500, prefix: '192.0.2.0/24' } },
      { cacheRoot: root, makeContext: () => contextWith({ fetch: fakeFetch(RIPESTAT_BODY) }) },
    );
    expect(result.isError).toBeUndefined();

    const files = await readdir(join(root, 'rpki'));
    expect(files).toEqual(['2026-11-20T10-00-00-000Z__ripestat-rpki-AS64500.json']);
    const text = await readFile(join(root, 'rpki', files[0] as string), 'utf8');
    const snap = parseSnapshotFile(JSON.parse(text), files[0]);
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(snap.value.name).toBe('ripestat-rpki-AS64500');
    expect(snap.value.provenance).toBe('CACHED_SNAPSHOT');
    expect(snap.value.capturedAt).toBe(fixedNow.toISOString());
    expect(snap.value.source).toContain('https://stat.ripe.net/data/rpki-validation/data.json');
    expect(snap.value.raw).toEqual(RIPESTAT_BODY);
  });

  it('writes nothing when the live request fails', async () => {
    const result = await captureGhostSnapshot(
      { kind: 'ripestat-rpki', params: { asn: 64500, prefix: '192.0.2.0/24' } },
      { cacheRoot: root, makeContext: () => contextWith({ fetch: fakeFetch({ error: 'down' }, 503) }) },
    );
    expect(result.isError).toBe(true);
    await expect(readdir(join(root, 'rpki'))).rejects.toThrow();
  });
});

describe('ris_live_sample', () => {
  const frame = (id: string, origin: number, prefix: string): string =>
    JSON.stringify({
      type: 'ris_message',
      data: {
        timestamp: 1_790_000_000.5,
        peer: '192.0.2.1',
        peer_asn: '64496',
        host: 'rrc00.ripe.net',
        id,
        path: [64496, origin],
        announcements: [{ next_hop: '192.0.2.1', prefixes: [prefix] }],
        withdrawals: [],
      },
    });

  type Listener = (event: { data?: unknown }) => void;
  function fakeSocket(frames: string[]): NonNullable<AdapterContext['webSocket']> {
    return () => {
      const listeners: Record<string, Listener[]> = {};
      const emit = (type: string, data?: unknown): void => listeners[type]?.forEach((l) => l({ data }));
      queueMicrotask(() => emit('open'));
      return {
        send: () => {
          emit('message', JSON.stringify({ type: 'ris_subscribe_ok', data: {} }));
          for (const f of frames) emit('message', f);
        },
        close: () => undefined,
        addEventListener: (type, listener) => void (listeners[type] ??= []).push(listener),
        removeEventListener: () => undefined,
      };
    };
  }

  it('summarizes count, rate and sample origins from the live feed', async () => {
    let t = 0;
    const clock = { sleep: async (ms: number) => void (t += ms), nowMs: () => t };
    const frames = [frame('a', 13335, '1.1.1.0/24'), frame('b', 15169, '8.8.8.0/24'), frame('c', 32934, '157.240.0.0/16')];
    const result = await risLiveSample({ seconds: 2 }, contextWith({ webSocket: fakeSocket(frames) }), clock);
    const out = parse(result);
    expect(out['status']).toBe('live');
    expect(out['updatesReceived']).toBe(3);
    expect(out['updatesPerSecond']).toBe(1.5);
    // The stream hands out the newest buffered update, so the sample is the last frame.
    expect(out['sampleOriginAsns']).toEqual(['AS32934']);
    expect(out['samplePrefixes']).toEqual(['157.240.0.0/16']);
    expect(out['provenance']).toMatchObject({ badge: 'LIVE_STREAM' });
  });
});
