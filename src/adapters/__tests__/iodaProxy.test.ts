import { describe, expect, it, vi } from 'vitest';
import { handle } from '../../../netlify/functions/ioda';

const req = (path: string) => new Request(`https://frankenet.test${path}`);

describe('IODA proxy', () => {
  it('forwards an allowlisted path with the same query', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('{"error":null}', { status: 200 }));
    const res = await handle(req('/api/ioda/v2/outages/events?entityType=country&from=1&until=2&limit=5'), f);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect(f.mock.calls[0]?.[0]).toBe(
      'https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?entityType=country&from=1&until=2&limit=5',
    );
  });

  it('also accepts the rewritten function path', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('{}', { status: 200 }));
    await handle(req('/.netlify/functions/ioda/v2/signals/raw/asn/13335?datasource=bgp'), f);
    expect(f.mock.calls[0]?.[0]).toBe('https://api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/asn/13335?datasource=bgp');
  });

  it('returns 404 for /v2/entities/query with no upstream call', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('{}'));
    const res = await handle(req('/api/ioda/v2/entities/query?search=x'), f);
    expect(res.status).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });

  it('passes an upstream 500 through without the cache header', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('boom', { status: 500 }));
    const res = await handle(req('/api/ioda/v2/outages/summary?limit=3'), f);
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBeNull();
  });

  it('returns 504 on upstream timeout', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(
        (_u: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      );
      const p = handle(req('/api/ioda/v2/outages/summary'), f);
      await vi.advanceTimersByTimeAsync(11_000);
      expect((await p).status).toBe(504);
    } finally {
      vi.useRealTimers();
    }
  });
});
