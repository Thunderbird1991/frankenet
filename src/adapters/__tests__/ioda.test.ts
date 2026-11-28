import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { AdapterContext } from '../context';
import { getOutageEvents, getOutageSignalPair, getOutageSummary, getSignals } from '../ioda';

interface Fixture {
  readonly source: string;
  readonly raw: Record<string, unknown>;
}

function load(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as Fixture;
}

const emptyLoader: BundledLoader = {
  find: async () => null,
  listGhostEvents: async () => [],
  findGhost: async () => null,
};

function makeCtx(bodies: unknown | unknown[]) {
  const queue = Array.isArray(bodies) ? [...bodies] : null;
  const fetchMock = vi.fn(async (_input: RequestInfo | URL) => {
    const body = queue ? queue.shift() : bodies;
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const ctx: AdapterContext = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => new Date('2026-11-23T13:30:00.000Z'),
    cache: createLocalCache(createMemoryStorage()),
    bundled: emptyLoader,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, fetchMock };
}

describe('getOutageEvents', () => {
  it('parses the real fixture and splits location', async () => {
    const { ctx, fetchMock } = makeCtx(load('ioda-outages-events').raw);
    const r = await getOutageEvents({ entityType: 'country', limit: 5 }, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.provenance.badge).toBe('LIVE_STREAM');
    expect(r.telemetry.value).toHaveLength(5);
    expect(r.telemetry.value[0]).toMatchObject({
      entityType: 'country',
      entityCode: 'GI',
      entityName: 'Gibraltar',
      start: 1793877900,
      durationSeconds: 1209600,
      datasource: 'bgp',
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^https:\/\/ioda\.test\/v2\/outages\/events\?entityType=country&from=\d+&until=\d+&limit=5$/);
  });

  it('mutated fixture: empty data is an empty list', async () => {
    const { ctx } = makeCtx({ ...load('ioda-outages-events').raw, title: 'mutated fixture: empty data', data: [] });
    const r = await getOutageEvents({}, {}, ctx);
    expect(r.ok && r.telemetry.value).toEqual([]);
  });

  it('mutated fixture: non-null error is an http error', async () => {
    const { ctx } = makeCtx({ ...load('ioda-outages-events').raw, title: 'mutated fixture: error set', error: 'bad request' });
    const r = await getOutageEvents({}, {}, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const live = r.attempts.find((a) => a.step === 'live');
    expect(live?.error?.kind).toBe('http');
  });
});

describe('getOutageSummary', () => {
  it('parses the real fixture', async () => {
    const { ctx } = makeCtx(load('ioda-outages-summary').raw);
    const r = await getOutageSummary({ limit: 3 }, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.value.map((e) => e.entityCode)).toEqual(['VI', 'HT', 'GF']);
    expect(r.telemetry.value[0]).toMatchObject({ entityType: 'country', entityName: 'Us Virgin Islands', eventCount: 7 });
    expect(r.telemetry.value[0]?.scores['overall']).toBeCloseTo(34380272.4143816);
  });

  it('mutated fixture: empty data is an empty list', async () => {
    const { ctx } = makeCtx({ ...load('ioda-outages-summary').raw, title: 'mutated fixture: empty data', data: [] });
    const r = await getOutageSummary({}, {}, ctx);
    expect(r.ok && r.telemetry.value).toEqual([]);
  });

  it('mutated fixture: non-null error is an http error', async () => {
    const { ctx } = makeCtx({ ...load('ioda-outages-summary').raw, title: 'mutated fixture: error set', error: 'nope' });
    const r = await getOutageSummary({}, {}, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.attempts.find((a) => a.step === 'live')?.error?.kind).toBe('http');
  });
});

describe('getSignals', () => {
  it('real series carry the confirmed fields', async () => {
    for (const ds of ['bgp', 'ping-slash24'] as const) {
      const f = load(`ioda-signals-asn-13335-${ds}`);
      const { ctx, fetchMock } = makeCtx(f.raw);
      const r = await getSignals({ entityType: 'asn', entityCode: 'as13335', datasource: ds, maxPoints: 6 }, {}, ctx);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.telemetry.value).toHaveLength(1);
      const s = r.telemetry.value[0];
      expect(s).toMatchObject({ entityType: 'asn', entityCode: '13335', datasource: ds, step: 3600 });
      expect(typeof s?.from).toBe('number');
      expect(typeof s?.until).toBe('number');
      expect(typeof s?.nativeStep).toBe('number');
      expect(s?.values.length).toBeGreaterThan(0);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/v2/signals/raw/asn/13335?`);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`datasource=${ds}&maxPoints=6`);
    }
  });

  it('mutated fixture: a null value keeps its gap', async () => {
    const f = load('ioda-signals-asn-13335-bgp').raw as { data: Record<string, unknown>[][] };
    const series = f.data[0]?.[0] as { values: (number | null)[] };
    const mutated = {
      ...f,
      title: 'mutated fixture: null gap',
      data: [[{ ...series, values: [1, null, 3] }]],
    };
    const { ctx } = makeCtx(mutated);
    const r = await getSignals({ entityType: 'asn', entityCode: 13335, datasource: 'bgp' }, {}, ctx);
    expect(r.ok && r.telemetry.value[0]?.values).toEqual([1, null, 3]);
  });

  it('mutated fixture: a series of another datasource is ignored', async () => {
    const f = load('ioda-signals-asn-13335-bgp').raw as { data: Record<string, unknown>[][] };
    const series = f.data[0]?.[0] as Record<string, unknown>;
    const mutated = {
      ...f,
      title: 'mutated fixture: extra datasource',
      data: [[{ ...series, datasource: 'gtr' }, series]],
    };
    const { ctx } = makeCtx(mutated);
    const r = await getSignals({ entityType: 'asn', entityCode: 13335, datasource: 'bgp' }, {}, ctx);
    expect(r.ok && r.telemetry.value.map((s) => s.datasource)).toEqual(['bgp']);
  });

  it('mutated fixture: a merit-nt series is kept with its null gaps', async () => {
    const f = load('ioda-signals-asn-13335-bgp').raw as { data: Record<string, unknown>[][] };
    const series = f.data[0]?.[0] as Record<string, unknown>;
    const mutated = {
      ...f,
      title: 'mutated fixture: merit-nt with a gap',
      data: [[{ ...series, datasource: 'merit-nt', values: [5, null, 7] }]],
    };
    const { ctx } = makeCtx(mutated);
    const r = await getSignals({ entityType: 'asn', entityCode: 13335, datasource: 'merit-nt' }, {}, ctx);
    expect(r.ok && r.telemetry.value[0]?.datasource).toBe('merit-nt');
    expect(r.ok && r.telemetry.value[0]?.values).toEqual([5, null, 7]);
  });

  it('an unknown datasource is invalid-input and the message lists the three accepted values', async () => {
    const { ctx, fetchMock } = makeCtx({});
    const r = await getSignals({ entityType: 'asn', entityCode: 13335, datasource: 'gtr' as never }, {}, ctx);
    expect(!r.ok && r.error.kind).toBe('invalid-input');
    expect(!r.ok && r.error.message).toContain('bgp, ping-slash24 or merit-nt');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('bad ASN is invalid-input and makes no fetch', async () => {
    const { ctx, fetchMock } = makeCtx({});
    const r = await getSignals({ entityType: 'asn', entityCode: 'AS 13335', datasource: 'bgp' }, {}, ctx);
    expect(!r.ok && r.error.kind).toBe('invalid-input');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pair helper makes exactly two calls', async () => {
    const { ctx, fetchMock } = makeCtx([load('ioda-signals-asn-13335-bgp').raw, load('ioda-signals-asn-13335-ping-slash24').raw]);
    const pair = await getOutageSignalPair({ entityType: 'asn', entityCode: 13335, maxPoints: 6 }, {}, ctx);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(pair.bgp.ok && pair.bgp.telemetry.value[0]?.datasource).toBe('bgp');
    expect(pair.ping.ok && pair.ping.telemetry.value[0]?.datasource).toBe('ping-slash24');
  });
});
