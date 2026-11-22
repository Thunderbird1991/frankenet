import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BundledLoader } from '../cache/bundled';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { AdapterContext } from '../context';
import { lookupAsnForIp, mapWithConcurrency } from '../ripestatNetworkInfo';

interface Fixture {
  readonly source: string;
  readonly httpStatus: number;
  readonly raw: { data: Record<string, unknown> } & Record<string, unknown>;
}

function load(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as Fixture;
}

const NOW = new Date('2026-11-22T04:00:00.000Z');
const emptyLoader: BundledLoader = {
  find: async () => null,
  listGhostEvents: async () => [],
  findGhost: async () => null,
};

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

describe('lookupAsnForIp', () => {
  it('maps the real fixture to asns [174] and prefix 154.48.0.0/12', async () => {
    const f = load('ripestat-network-info-154-54-164-233');
    const { ctx, fetchMock } = makeCtx(f.raw);
    const r = await lookupAsnForIp('154.54.164.233', {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.telemetry.value).toEqual({ ip: '154.54.164.233', asns: [174], prefix: '154.48.0.0/12' });
    expect(r.telemetry.provenance.badge).toBe('LIVE_STREAM');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(f.source);
  });

  it('mutated fixture: empty asns list gives an empty result', async () => {
    const f = load('ripestat-network-info-154-54-164-233');
    const mutated = {
      title: 'mutated fixture: asns emptied',
      ...f.raw,
      data: { ...f.raw.data, asns: [], prefix: '' },
    };
    const { ctx } = makeCtx(mutated);
    const r = await lookupAsnForIp('154.54.164.233', {}, ctx);
    expect(r.ok && r.telemetry.value).toEqual({ ip: '154.54.164.233', asns: [], prefix: null });
  });

  it.each(['10.0.0.1', '192.168.1.1', '127.0.0.1', 'fe80::1', 'not-an-ip', '1.1.1.0/24'])(
    'makes no fetch call for %s',
    async (ip) => {
      const { ctx, fetchMock } = makeCtx({});
      const r = await lookupAsnForIp(ip, {}, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe('invalid-input');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe('mapWithConcurrency', () => {
  it('never runs more than 4 calls at once and keeps order', async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 20 }, (_, i) => i);
    const out = await mapWithConcurrency(items, 4, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return n * 2;
    });
    expect(peak).toBe(4);
    expect(out).toEqual(items.map((n) => n * 2));
  });

  it('handles an empty list', async () => {
    expect(await mapWithConcurrency([], 4, async (x: number) => x)).toEqual([]);
  });
});
