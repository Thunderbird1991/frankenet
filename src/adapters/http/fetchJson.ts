// JSON fetch on top of withTimeout. See .kiro/specs/data-layer/design.md section 7.1.

import { adapterError, err, ok } from '../types';
import type { AdapterError, Result } from '../types';
import { withTimeout } from './timeout';

export interface FetchJsonOptions {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  /** Injected by the adapter context so tests can fake the network. Defaults to global fetch. */
  readonly fetch?: typeof fetch;
}

export interface FetchJsonSuccess {
  readonly json: unknown;
  readonly status: number;
  /** Lowercase map of the few response headers adapters use. */
  readonly headers: Readonly<Record<string, string>>;
}

const KEPT_HEADERS = [
  'retry-after',
  'x-ratelimit-limit',
  'x-ratelimit-consumed',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
  'location',
  'content-type',
] as const;

function pickHeaders(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of KEPT_HEADERS) {
    const v = h.get(name);
    if (v !== null) out[name] = v;
  }
  return out;
}

/** Seconds from a header value: a non-negative integer, or an HTTP date relative to `nowMs`. */
function parseSeconds(value: string | undefined, nowMs: number): number | undefined {
  if (value === undefined) return undefined;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Number(v);
  const date = Date.parse(v);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, Math.ceil((date - nowMs) / 1000));
}

function retryAfterSeconds(headers: Record<string, string>): number | undefined {
  // Retry-After first, then X-RateLimit-Reset (Globalping sends seconds until reset).
  return parseSeconds(headers['retry-after'], Date.now()) ?? parseSeconds(headers['x-ratelimit-reset'], Date.now());
}

type Outcome = Result<FetchJsonSuccess, AdapterError>;

async function run(url: string, init: RequestInit | undefined, f: typeof fetch, signal: AbortSignal): Promise<Outcome> {
  const res = await f(url, { ...init, signal });
  const headers = pickHeaders(res.headers);
  const text = await res.text();

  let json: unknown;
  let parsed = false;
  try {
    json = JSON.parse(text);
    parsed = true;
  } catch {
    parsed = false;
  }

  if (res.status === 429) {
    const secs = retryAfterSeconds(headers);
    return err(
      adapterError('rate-limited', 'Rate limited by upstream (HTTP 429)', {
        status: 429,
        ...(secs !== undefined ? { retryAfterSeconds: secs } : {}),
        ...(parsed ? { body: json } : {}),
      }),
    );
  }
  if (!res.ok) {
    return err(
      adapterError('http', `Upstream returned HTTP ${res.status}`, {
        status: res.status,
        ...(parsed ? { body: json } : {}),
      }),
    );
  }
  if (!parsed) return err(adapterError('parse', 'Response body is not valid JSON', { status: res.status }));
  return ok({ json, status: res.status, headers });
}

/** Never throws. Maps every failure to an AdapterError. */
export async function fetchJson(
  url: string,
  init: RequestInit | undefined,
  options: FetchJsonOptions,
): Promise<Result<FetchJsonSuccess, AdapterError>> {
  const f = options.fetch ?? globalThis.fetch;
  const outer = await withTimeout((signal) => run(url, init, f, signal), options.timeoutMs, options.signal);
  if (!outer.ok) return outer;
  return outer.value;
}
