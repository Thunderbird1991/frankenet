import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { AdapterContext } from '../context';
import { getPrefixOrigins, parsePrefixOrigins } from '../ripestatPrefixOrigins';

interface Fixture {
  readonly source: string;
  readonly httpStatus: number;
  readonly raw: { data: Record<string, unknown> } & Record<string, unknown>;
}

function load(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as Fixture;
}

const NOW = new Date('2026-12-01T14:30:00.000Z');
const emptyLoader: BundledLoader = { find: async () => null, listGhostEvents: async () => [], findGhost: async () => null };

function makeCtx(body: unknown) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify(body), { status: 200 }));
  const ctx: AdapterContext = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => NOW,
    cache: createLocalCache(createMemoryStorage()),
    bundled: emptyLoader,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, fetchMock };
}

describe('getPrefixOrigins (real fixtures)', () => {
  it('maps the real beacon response to origin AS12654 for the exact prefix', async () => {
    const f = load('ripestat-prefix-overview-beacon');
    const { ctx, fetchMock } = makeCtx(f.raw);
    const r = await getPrefixOrigins('93.175.147.0/24', {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.value).toEqual({
      requested: '93.175.147.0/24',
      prefix: '93.175.147.0/24',
      asns: [12654],
      announced: true,
      isLessSpecific: false,
    });
    expect(r.telemetry.provenance.badge).toBe('LIVE_STREAM');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(f.source);
  });

  it('maps the real less-specific response to the covering /24', async () => {
    const f = load('ripestat-prefix-overview-less-specific');
    const { ctx } = makeCtx(f.raw);
    const r = await getPrefixOrigins('93.175.147.0/25', {}, ctx);
    expect(r.ok && r.telemetry.value).toEqual({
      requested: '93.175.147.0/25',
      prefix: '93.175.147.0/24',
      asns: [12654],
      announced: true,
      isLessSpecific: true,
    });
  });

  it('rejects a payload that answers a different prefix', () => {
    const f = load('ripestat-prefix-overview-beacon');
    const r = parsePrefixOrigins(f.raw, '1.1.1.0/24');
    expect(r.ok).toBe(false);
  });

  it('mutated fixture: a less-specific answer that does not cover the request is rejected', () => {
    const f = load('ripestat-prefix-overview-less-specific');
    const r = parsePrefixOrigins(f.raw, '8.8.8.0/25');
    expect(r.ok).toBe(false);
  });

  it('mutated fixture: not announced gives no prefix and no origins', () => {
    const f = load('ripestat-prefix-overview-beacon');
    const mutated = { ...f.raw, data: { ...f.raw.data, announced: false, asns: [] } };
    const r = parsePrefixOrigins(mutated, '93.175.147.0/24');
    expect(r.ok && r.value.asns).toEqual([]);
    expect(r.ok && r.value.prefix).toBeNull();
  });

  it('mutated fixture: several origins are all kept, duplicates dropped', () => {
    const f = load('ripestat-prefix-overview-beacon');
    const mutated = {
      ...f.raw,
      data: { ...f.raw.data, asns: [{ asn: 64500 }, { asn: 64501 }, { asn: 64500 }] },
    };
    const r = parsePrefixOrigins(mutated, '93.175.147.0/24');
    expect(r.ok && r.value.asns).toEqual([64500, 64501]);
  });

  it.each(['10.0.0.0/8', '192.0.2.0/24', '1.1.1.1', 'nonsense'])('makes no fetch call for %s', async (p) => {
    const { ctx, fetchMock } = makeCtx({});
    const r = await getPrefixOrigins(p, {}, ctx);
    expect(r.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
