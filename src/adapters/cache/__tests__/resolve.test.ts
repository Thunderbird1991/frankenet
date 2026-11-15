import { describe, expect, it, vi } from 'vitest';
import type { AdapterContext } from '../../context';
import { adapterError, err, ok } from '../../types';
import type { AdapterError, Result } from '../../types';
import type { BundledLoader, GhostManifest } from '../bundled';
import { createLocalCache, createMemoryStorage } from '../localCache';
import { resolveTelemetry } from '../resolve';
import type { ResolveSpec } from '../resolve';
import type { SnapshotFile } from '../snapshot';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const MIN = 60_000;
const iso = (msAgo: number): string => new Date(NOW.getTime() - msAgo).toISOString();

interface Toy {
  readonly query: string;
  readonly tag: string;
}

/** Toy parser. It rejects a payload for another query, like a real adapter parser must. */
function toyParse(expectedQuery: string) {
  return (raw: unknown): Result<Toy, AdapterError> => {
    if (typeof raw !== 'object' || raw === null) return err(adapterError('schema', 'not an object'));
    const o = raw as Record<string, unknown>;
    if (typeof o['tag'] !== 'string' || typeof o['query'] !== 'string') return err(adapterError('schema', 'bad shape'));
    if (o['query'] !== expectedQuery) return err(adapterError('schema', 'different query'));
    return ok({ query: o['query'], tag: o['tag'] });
  };
}

const payload = (tag: string, query = 'mechanics-q') => ({ query, tag });

interface Fakes {
  ctx: AdapterContext;
  bundled: { snapshot?: SnapshotFile | null; ghost?: SnapshotFile | null; manifests?: GhostManifest[]; throws?: boolean };
}

function makeCtx(bundledInit: Fakes['bundled'] = {}): Fakes {
  const state = bundledInit;
  const bundled: BundledLoader = {
    find: async (name) => {
      if (state.throws) throw new Error('loader exploded');
      return state.snapshot !== undefined && state.snapshot !== null && state.snapshot.name === name ? state.snapshot : null;
    },
    listGhostEvents: async () => state.manifests ?? [],
    findGhost: async (_id, name) => (state.ghost && state.ghost.name === name ? state.ghost : null),
  };
  const ctx: AdapterContext = {
    fetch: vi.fn() as unknown as typeof fetch,
    now: () => NOW,
    cache: createLocalCache(createMemoryStorage()),
    bundled,
    env: 'node',
    iodaBase: 'https://ioda.test',
    radarBase: '',
  };
  return { ctx, bundled: state };
}

function snapshot(tag: string, capturedAt: string, extra: Partial<SnapshotFile> = {}): SnapshotFile {
  return {
    name: 'mechanics-snap',
    source: 'mechanics-bundled-source',
    capturedAt,
    provenance: 'CACHED_SNAPSHOT',
    raw: payload(tag),
    ...extra,
  };
}

function makeSpec(over: Partial<ResolveSpec<Toy>> = {}): ResolveSpec<Toy> {
  return {
    adapterId: 'mechanics',
    queryKey: 'mechanics-q',
    snapshotName: 'mechanics-snap',
    freshTtlMs: 10 * MIN,
    source: 'mechanics-live-source',
    timeoutMs: 1000,
    parse: toyParse('mechanics-q'),
    fetchLive: vi.fn(async () => ok({ raw: payload('live'), receivedAt: NOW.toISOString() })),
    ...over,
  };
}

const failLive = (error: AdapterError = adapterError('network', 'down')) => vi.fn(async () => err(error));

describe('resolveTelemetry', () => {
  it('fresh hit serves the cache without a live call, keeping the original capturedAt', async () => {
    const { ctx } = makeCtx();
    ctx.cache.set('mechanics', 'mechanics-q', { source: 'mechanics-cached-source', capturedAt: iso(2 * MIN), raw: payload('cached') });
    const spec = makeSpec();
    const r = await resolveTelemetry(spec, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.telemetry.value.tag).toBe('cached');
      expect(r.telemetry.provenance).toEqual({ badge: 'CACHED_SNAPSHOT', source: 'mechanics-cached-source', capturedAt: iso(2 * MIN) });
      expect(r.attempts).toEqual([{ step: 'fresh-cache', outcome: 'hit' }]);
    }
    expect(spec.fetchLive).not.toHaveBeenCalled();
  });

  it('live success returns LIVE_STREAM and writes the cache', async () => {
    const { ctx } = makeCtx();
    const r = await resolveTelemetry(makeSpec(), ctx);
    expect(r.ok && r.telemetry.provenance).toEqual({ badge: 'LIVE_STREAM', source: 'mechanics-live-source', capturedAt: NOW.toISOString() });
    expect(ctx.cache.get('mechanics', 'mechanics-q')).toEqual({
      source: 'mechanics-live-source',
      capturedAt: NOW.toISOString(),
      raw: payload('live'),
    });
    if (r.ok) expect(r.attempts.map((a) => `${a.step}:${a.outcome}`)).toEqual(['fresh-cache:miss', 'live:hit']);
  });

  it('a stale entry is not served as fresh, so live runs', async () => {
    const { ctx } = makeCtx();
    ctx.cache.set('mechanics', 'mechanics-q', { source: 's', capturedAt: iso(11 * MIN), raw: payload('stale') });
    const spec = makeSpec();
    const r = await resolveTelemetry(spec, ctx);
    expect(spec.fetchLive).toHaveBeenCalledTimes(1);
    expect(r.ok && r.telemetry.provenance.badge).toBe('LIVE_STREAM');
  });

  it('live fails, stale cache only: serves it with its own capturedAt', async () => {
    const { ctx } = makeCtx();
    ctx.cache.set('mechanics', 'mechanics-q', { source: 'old-src', capturedAt: iso(3 * 60 * MIN), raw: payload('stale') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.telemetry.value.tag).toBe('stale');
      expect(r.telemetry.provenance).toEqual({ badge: 'CACHED_SNAPSHOT', source: 'old-src', capturedAt: iso(3 * 60 * MIN) });
    }
  });

  it('live fails, bundled newer than stale: bundled wins', async () => {
    const { ctx } = makeCtx({ snapshot: snapshot('bundled', iso(1 * 60 * MIN)) });
    ctx.cache.set('mechanics', 'mechanics-q', { source: 'old-src', capturedAt: iso(5 * 60 * MIN), raw: payload('stale') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok && r.telemetry.value.tag).toBe('bundled');
    expect(r.ok && r.telemetry.provenance.capturedAt).toBe(iso(1 * 60 * MIN));
  });

  it('live fails, stale newer than bundled: stale wins', async () => {
    const { ctx } = makeCtx({ snapshot: snapshot('bundled', iso(5 * 60 * MIN)) });
    ctx.cache.set('mechanics', 'mechanics-q', { source: 'old-src', capturedAt: iso(1 * 60 * MIN), raw: payload('stale') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok && r.telemetry.value.tag).toBe('stale');
  });

  it('a bundled payload that fails parse is skipped with a schema attempt', async () => {
    const bad = snapshot('x', iso(MIN), { raw: { nope: true } });
    const { ctx } = makeCtx({ snapshot: bad });
    ctx.cache.set('mechanics', 'mechanics-q', { source: 'old-src', capturedAt: iso(9 * 60 * MIN), raw: payload('stale') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok && r.telemetry.value.tag).toBe('stale');
    if (r.ok) {
      const b = r.attempts.find((a) => a.step === 'bundled');
      expect(b).toMatchObject({ outcome: 'error', error: { kind: 'schema' } });
    }
  });

  it('a snapshot for a different query is never returned', async () => {
    const other = snapshot('other', iso(MIN), { raw: payload('other', 'mechanics-OTHER') });
    const { ctx } = makeCtx({ snapshot: other });
    ctx.cache.set('mechanics', 'mechanics-q', { source: 's', capturedAt: iso(MIN), raw: payload('other', 'mechanics-OTHER') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok).toBe(false);
  });

  it('a cache entry stored under another query key is not read', async () => {
    const { ctx } = makeCtx();
    ctx.cache.set('mechanics', 'mechanics-other-key', { source: 's', capturedAt: iso(MIN), raw: payload('x') });
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
    expect(r.ok).toBe(false);
  });

  it('live payload that fails parse is not cached and falls through', async () => {
    const { ctx } = makeCtx();
    const spec = makeSpec({ fetchLive: vi.fn(async () => ok({ raw: { garbage: 1 }, receivedAt: NOW.toISOString() })) });
    const r = await resolveTelemetry(spec, ctx);
    expect(r.ok).toBe(false);
    expect(ctx.cache.get('mechanics', 'mechanics-q')).toBeNull();
    if (!r.ok) expect(r.attempts.find((a) => a.step === 'live')).toMatchObject({ outcome: 'error', error: { kind: 'schema' } });
  });

  it('ghost only: HISTORICAL_GHOST with event metadata', async () => {
    const ghost = snapshot('ghost', '2026-05-01T00:00:00.000Z', { name: 'mechanics-ghost', provenance: 'HISTORICAL_GHOST', source: 'mechanics-ghost-source' });
    const manifest: GhostManifest = { id: 'mechanics-event', title: 'Mechanics event', occurredAt: '2021-10-04T15:40:00.000Z', snapshots: ['mechanics-ghost'] };
    const { ctx } = makeCtx({ ghost, manifests: [manifest] });
    const r = await resolveTelemetry(
      makeSpec({ fetchLive: failLive(), ghost: { eventId: 'mechanics-event', snapshotName: 'mechanics-ghost' } }),
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.telemetry.value.tag).toBe('ghost');
      expect(r.telemetry.provenance).toEqual({
        badge: 'HISTORICAL_GHOST',
        source: 'mechanics-ghost-source',
        capturedAt: '2026-05-01T00:00:00.000Z',
        ghostEvent: { id: 'mechanics-event', title: 'Mechanics event', occurredAt: '2021-10-04T15:40:00.000Z' },
      });
    }
  });

  it('a ghost without a manifest is not returned', async () => {
    const ghost = snapshot('ghost', '2026-05-01T00:00:00.000Z', { name: 'mechanics-ghost', provenance: 'HISTORICAL_GHOST' });
    const { ctx } = makeCtx({ ghost, manifests: [] });
    const r = await resolveTelemetry(
      makeSpec({ fetchLive: failLive(), ghost: { eventId: 'mechanics-event', snapshotName: 'mechanics-ghost' } }),
      ctx,
    );
    expect(r.ok).toBe(false);
  });

  it('everything fails: unavailable, with every attempt listed', async () => {
    const { ctx } = makeCtx();
    const r = await resolveTelemetry(makeSpec({ fetchLive: failLive(adapterError('timeout', 'slow')) }), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.kind).toBe('unavailable');
      expect(r.attempts.map((a) => `${a.step}:${a.outcome}`)).toEqual([
        'fresh-cache:miss',
        'live:error',
        'stale-cache:miss',
        'bundled:miss',
      ]);
      expect(r.attempts[1]).toMatchObject({ error: { kind: 'timeout' } });
    }
  });

  describe('initiator and preferLive', () => {
    const seed = (ctx: AdapterContext): void => {
      ctx.cache.set('mechanics', 'mechanics-q', { source: 'cached-src', capturedAt: iso(MIN), raw: payload('cached') });
    };

    it("'user' skips a fresh entry", async () => {
      const { ctx } = makeCtx();
      seed(ctx);
      const spec = makeSpec({ initiator: 'user' });
      const r = await resolveTelemetry(spec, ctx);
      expect(spec.fetchLive).toHaveBeenCalledTimes(1);
      expect(r.ok && r.telemetry.provenance.badge).toBe('LIVE_STREAM');
      if (r.ok) expect(r.attempts[0]).toEqual({ step: 'fresh-cache', outcome: 'skipped' });
    });

    it("'floor' serves it", async () => {
      const { ctx } = makeCtx();
      seed(ctx);
      const spec = makeSpec({ initiator: 'floor' });
      const r = await resolveTelemetry(spec, ctx);
      expect(spec.fetchLive).not.toHaveBeenCalled();
      expect(r.ok && r.telemetry.value.tag).toBe('cached');
    });

    it("'user' with preferLive: false serves it", async () => {
      const { ctx } = makeCtx();
      seed(ctx);
      const spec = makeSpec({ initiator: 'user', preferLive: false });
      const r = await resolveTelemetry(spec, ctx);
      expect(spec.fetchLive).not.toHaveBeenCalled();
      expect(r.ok && r.telemetry.value.tag).toBe('cached');
    });

    it("'user' whose live call fails still falls back to the cached entry", async () => {
      const { ctx } = makeCtx();
      seed(ctx);
      const r = await resolveTelemetry(makeSpec({ initiator: 'user', fetchLive: failLive() }), ctx);
      expect(r.ok && r.telemetry.provenance.badge).toBe('CACHED_SNAPSHOT');
    });
  });

  describe('exceptions become error results', () => {
    it('fetchLive throws', async () => {
      const { ctx } = makeCtx();
      const spec = makeSpec({
        fetchLive: vi.fn(async () => {
          throw new Error('boom');
        }),
      });
      const r = await resolveTelemetry(spec, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.attempts.find((a) => a.step === 'live')).toMatchObject({ outcome: 'error', error: { kind: 'network' } });
    });

    it('parse throws', async () => {
      const { ctx } = makeCtx();
      const r = await resolveTelemetry(
        makeSpec({
          parse: () => {
            throw new Error('parser bug');
          },
        }),
        ctx,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.attempts.find((a) => a.step === 'live')).toMatchObject({ error: { kind: 'schema' } });
    });

    it('the bundled loader throws', async () => {
      const { ctx } = makeCtx({ throws: true });
      const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.attempts.find((a) => a.step === 'bundled')).toMatchObject({ outcome: 'error' });
    });

    it('the cache throws on read and on write', async () => {
      const { ctx } = makeCtx();
      ctx.cache = {
        get: () => {
          throw new Error('cache read');
        },
        set: () => {
          throw new Error('cache write');
        },
      };
      const r = await resolveTelemetry(makeSpec(), ctx);
      expect(r.ok && r.telemetry.provenance.badge).toBe('LIVE_STREAM');
    });
  });

  it('a caller abort is reported on the live attempt', async () => {
    const { ctx } = makeCtx();
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await resolveTelemetry(makeSpec({ signal: ctrl.signal }), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.attempts.find((a) => a.step === 'live')).toMatchObject({ error: { kind: 'network', aborted: true } });
  });

  describe('badge honesty', () => {
    const live = (receivedAt: string) => vi.fn(async () => ok({ raw: payload('live'), receivedAt }));
    const DAY = 24 * 60 * MIN;

    it.each([
      ['an old time', iso(3 * DAY)],
      ['a future time', new Date(NOW.getTime() + DAY).toISOString()],
      ['an unparseable time', 'yesterday-ish'],
    ])('LIVE_STREAM never carries %s from the adapter: it gets the local arrival time', async (_name, claimed) => {
      const { ctx } = makeCtx();
      const r = await resolveTelemetry(makeSpec({ fetchLive: live(claimed) }), ctx);
      expect(r.ok && r.telemetry.provenance).toEqual({ badge: 'LIVE_STREAM', source: 'mechanics-live-source', capturedAt: NOW.toISOString() });
      expect(ctx.cache.get('mechanics', 'mechanics-q')?.capturedAt).toBe(NOW.toISOString());
    });

    it('LIVE_STREAM keeps an adapter time that falls inside the call window', async () => {
      const { ctx } = makeCtx();
      const inside = iso(1000);
      const r = await resolveTelemetry(makeSpec({ fetchLive: live(inside) }), ctx);
      expect(r.ok && r.telemetry.provenance.capturedAt).toBe(inside);
    });

    it('a cached entry dated in the future is not served after a live failure', async () => {
      const future = new Date(NOW.getTime() + 60 * MIN).toISOString();
      const { ctx } = makeCtx({ snapshot: snapshot('bundled', iso(5 * 60 * MIN)) });
      ctx.cache.set('mechanics', 'mechanics-q', { source: 's', capturedAt: future, raw: payload('future') });
      const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
      expect(r.ok && r.telemetry.value.tag).toBe('bundled');
      if (r.ok) expect(r.attempts.find((a) => a.step === 'stale-cache')).toMatchObject({ outcome: 'error', error: { kind: 'schema' } });
    });

    it('a bundled snapshot dated in the future or not ISO is not served', async () => {
      for (const capturedAt of [new Date(NOW.getTime() + 60 * MIN).toISOString(), 'not-a-date']) {
        const { ctx } = makeCtx({ snapshot: snapshot('bundled', capturedAt) });
        const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
        expect(r.ok).toBe(false);
        expect(r.attempts.find((a) => a.step === 'bundled')).toMatchObject({ outcome: 'error' });
      }
    });

    it('a bundled snapshot that claims HISTORICAL_GHOST is not served as CACHED_SNAPSHOT', async () => {
      const { ctx } = makeCtx({ snapshot: snapshot('bundled', iso(MIN), { provenance: 'HISTORICAL_GHOST' }) });
      const r = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), ctx);
      expect(r.ok).toBe(false);
      expect(r.attempts.find((a) => a.step === 'bundled')).toMatchObject({ outcome: 'error' });
    });

    const ghostSpec = () => makeSpec({ fetchLive: failLive(), ghost: { eventId: 'mechanics-event', snapshotName: 'mechanics-ghost' } });
    const manifest: GhostManifest = { id: 'mechanics-event', title: 'Mechanics event', occurredAt: '2021-10-04T15:40:00.000Z', snapshots: ['mechanics-ghost'] };

    it('a ghost snapshot that claims CACHED_SNAPSHOT, or has a bad capturedAt, or fails parse, is not served', async () => {
      const variants: Partial<SnapshotFile>[] = [
        { provenance: 'CACHED_SNAPSHOT' },
        { capturedAt: 'not-a-date' },
        { raw: { nope: true } },
      ];
      for (const v of variants) {
        const ghost = snapshot('ghost', '2026-05-01T00:00:00.000Z', { name: 'mechanics-ghost', provenance: 'HISTORICAL_GHOST', ...v });
        const { ctx } = makeCtx({ ghost, manifests: [manifest] });
        const r = await resolveTelemetry(ghostSpec(), ctx);
        expect(r.ok, JSON.stringify(v)).toBe(false);
        expect(r.attempts.find((a) => a.step === 'ghost')).toMatchObject({ outcome: 'error' });
      }
    });

    it('marks the losing candidate as superseded, so attempts show which source was used', async () => {
      const bundledNewer = makeCtx({ snapshot: snapshot('bundled', iso(MIN)) });
      bundledNewer.ctx.cache.set('mechanics', 'mechanics-q', { source: 's', capturedAt: iso(5 * 60 * MIN), raw: payload('stale') });
      const a = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), bundledNewer.ctx);
      expect(a.ok && a.telemetry.value.tag).toBe('bundled');
      expect(a.attempts.map((x) => `${x.step}:${x.outcome}`)).toEqual([
        'fresh-cache:miss',
        'live:error',
        'stale-cache:superseded',
        'bundled:hit',
      ]);

      const staleNewer = makeCtx({ snapshot: snapshot('bundled', iso(5 * 60 * MIN)) });
      // Older than the 10 minute TTL, so it is stale, but newer than the bundled snapshot.
      staleNewer.ctx.cache.set('mechanics', 'mechanics-q', { source: 's', capturedAt: iso(2 * 60 * MIN), raw: payload('stale') });
      const b = await resolveTelemetry(makeSpec({ fetchLive: failLive() }), staleNewer.ctx);
      expect(b.ok && b.telemetry.value.tag).toBe('stale');
      expect(b.attempts.map((x) => `${x.step}:${x.outcome}`).slice(2)).toEqual(['stale-cache:hit', 'bundled:superseded']);
    });
  });
});
