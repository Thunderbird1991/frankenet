import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultContext } from '../context';
import type { AdapterContext } from '../context';
import { createLocalCache, createMemoryStorage } from '../cache/localCache';
import type { BundledLoader } from '../cache/bundled';

describe('AdapterContext', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('accepts a context built entirely from fakes', async () => {
    const bundled: BundledLoader = {
      find: async () => null,
      listGhostEvents: async () => [],
      findGhost: async () => null,
    };
    const fixed = new Date('2026-01-01T00:00:00.000Z');
    const ctx: AdapterContext = {
      fetch: vi.fn(async () => new Response('{}')) as unknown as typeof fetch,
      now: () => fixed,
      cache: createLocalCache(createMemoryStorage()),
      bundled,
      env: 'node',
      iodaBase: 'https://ioda.test',
      radarBase: '',
    };
    expect(ctx.now()).toBe(fixed);
    expect(await ctx.bundled.find('mechanics-x')).toBeNull();
    expect((await ctx.fetch('https://x.test')).status).toBe(200);
  });

  it('browser context uses the proxy bases', () => {
    const ctx = createDefaultContext({ env: 'browser' });
    expect(ctx.env).toBe('browser');
    expect(ctx.iodaBase).toBe('/api/ioda');
    expect(ctx.radarBase).toBe('/api/radar-hijacks');
  });

  it('node context uses the direct IODA base and the fs loader', async () => {
    const ctx = createDefaultContext({ env: 'node' });
    expect(ctx.env).toBe('node');
    expect(ctx.iodaBase).toBe('https://api.ioda.inetintel.cc.gatech.edu');
    expect(await ctx.bundled.find('mechanics-none')).toBeNull();
    expect(await ctx.bundled.listGhostEvents()).toEqual(expect.any(Array));
  });

  it('does not throw when localStorage is missing or blocked', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      for (const env of ['browser', 'node'] as const) {
        const ctx = createDefaultContext({ env });
        expect(ctx.cache.set('mechanics', 'k', { source: 's', capturedAt: '2026-01-01T00:00:00.000Z', raw: 1 })).toBe(true);
        expect(ctx.cache.get('mechanics', 'k')?.raw).toBe(1);
      }
    } finally {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('default fetch delegates to the current global fetch', async () => {
    const f = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', f);
    await createDefaultContext({ env: 'node' }).fetch('https://x.test');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('webSocket factory is present only when a global WebSocket exists', () => {
    vi.stubGlobal('WebSocket', undefined);
    expect(createDefaultContext({ env: 'node' }).webSocket).toBeUndefined();
    class FakeWs {
      constructor(public url: string) {}
    }
    vi.stubGlobal('WebSocket', FakeWs);
    const ws = createDefaultContext({ env: 'node' }).webSocket?.('wss://x.test');
    expect(ws).toBeInstanceOf(FakeWs);
  });
});
