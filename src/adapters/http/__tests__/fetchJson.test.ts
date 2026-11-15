import { describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../fetchJson';
import { TIMEOUTS } from '../timeouts';

function fakeFetch(status: number, body: string, headers: Record<string, string> = {}): typeof fetch {
  return vi.fn(async () => new Response(body, { status, headers })) as unknown as typeof fetch;
}

const opts = (f: typeof fetch) => ({ timeoutMs: 1000, fetch: f });

describe('fetchJson', () => {
  it('returns json, status and kept headers on 200', async () => {
    const r = await fetchJson('https://x.test/a', undefined, opts(fakeFetch(200, '{"a":1}', { 'X-RateLimit-Remaining': '7', 'X-Other': 'z' })));
    expect(r).toMatchObject({ ok: true, value: { json: { a: 1 }, status: 200, headers: { 'x-ratelimit-remaining': '7' } } });
    if (r.ok) expect('x-other' in r.value.headers).toBe(false);
  });

  it('accepts 202', async () => {
    const r = await fetchJson('https://x.test/a', undefined, opts(fakeFetch(202, '{"id":"m"}')));
    expect(r.ok).toBe(true);
  });

  describe('429', () => {
    it('reads Retry-After', async () => {
      const r = await fetchJson('u', undefined, opts(fakeFetch(429, '{}', { 'Retry-After': '30', 'X-RateLimit-Reset': '99' })));
      expect(r).toMatchObject({ ok: false, error: { kind: 'rate-limited', status: 429, retryAfterSeconds: 30 } });
    });
    it('falls back to X-RateLimit-Reset', async () => {
      const r = await fetchJson('u', undefined, opts(fakeFetch(429, '{}', { 'X-RateLimit-Reset': '3600' })));
      expect(r).toMatchObject({ ok: false, error: { kind: 'rate-limited', retryAfterSeconds: 3600 } });
    });
    it('omits retryAfterSeconds without headers', async () => {
      const r = await fetchJson('u', undefined, opts(fakeFetch(429, '')));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.kind).toBe('rate-limited');
        expect('retryAfterSeconds' in r.error).toBe(false);
      }
    });
    it('ignores an unparseable Retry-After and uses the reset header', async () => {
      const r = await fetchJson('u', undefined, opts(fakeFetch(429, '{}', { 'Retry-After': 'soon', 'X-RateLimit-Reset': '12' })));
      expect(r).toMatchObject({ ok: false, error: { retryAfterSeconds: 12 } });
    });
  });

  it('maps non-2xx to http and keeps the parsed body', async () => {
    const r = await fetchJson('u', undefined, opts(fakeFetch(400, '{"status":"error","messages":[["error","bad"]]}')));
    expect(r).toMatchObject({
      ok: false,
      error: { kind: 'http', status: 400, body: { status: 'error', messages: [['error', 'bad']] } },
    });
  });

  it('maps non-2xx with a non-JSON body to http without body', async () => {
    const r = await fetchJson('u', undefined, opts(fakeFetch(502, '<html>bad gateway</html>')));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.kind).toBe('http');
      expect(r.error.status).toBe(502);
      expect('body' in r.error).toBe(false);
    }
  });

  it('maps invalid JSON on 200 to parse', async () => {
    const r = await fetchJson('u', undefined, opts(fakeFetch(200, 'not json')));
    expect(r).toMatchObject({ ok: false, error: { kind: 'parse', status: 200 } });
  });

  it('maps a rejected fetch to network', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const r = await fetchJson('u', undefined, opts(f));
    expect(r).toMatchObject({ ok: false, error: { kind: 'network', message: 'Failed to fetch' } });
  });

  it('maps a caller abort to network with aborted: true', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await fetchJson('u', undefined, { timeoutMs: 1000, signal: ctrl.signal, fetch: fakeFetch(200, '{}') });
    expect(r).toMatchObject({ ok: false, error: { kind: 'network', aborted: true } });
  });

  it('maps a hung fetch to timeout', async () => {
    vi.useFakeTimers();
    try {
      const f = ((_u: string, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        })) as unknown as typeof fetch;
      const pending = fetchJson('u', undefined, { timeoutMs: 500, fetch: f });
      await vi.advanceTimersByTimeAsync(500);
      expect(await pending).toMatchObject({ ok: false, error: { kind: 'timeout' } });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes init through and adds the signal', async () => {
    const f = fakeFetch(200, '{}');
    await fetchJson('https://x.test/p', { method: 'POST', body: '{}' }, opts(f));
    const call = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe('https://x.test/p');
    expect(call[1].method).toBe('POST');
    expect(call[1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe('TIMEOUTS', () => {
  it('matches the design values', () => {
    expect(TIMEOUTS).toEqual({
      RIPESTAT: 10_000,
      IODA: 12_000,
      RADAR: 8_000,
      GLOBALPING_CREATE: 10_000,
      GLOBALPING_TOTAL: 40_000,
      RIS_LIVE_CONNECT: 8_000,
    });
  });
});
