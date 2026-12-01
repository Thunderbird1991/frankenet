// RIPEstat prefix-overview: every origin ASN that announces a prefix, as seen by the RIS route collectors.
// Shape verified on real answers 2026-12-01 (docs/AGENT_CATCHES.md):
//   data.asns[] = [{ asn: 12654, holder }], data.announced, data.is_less_specific, data.resource.
// When the asked prefix is not announced as such, RIPEstat aligns the answer to the first-level less-specific
// announced prefix: `data.resource` is that covering prefix and `is_less_specific` is true.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { normalizeAsn } from './normalize/asn';
import { parseCidr } from './normalize/cidr';
import { isGloballyRoutable } from './normalize/ip';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export interface PrefixOrigins {
  /** The prefix that was asked about, canonical. */
  readonly requested: string;
  /** The announced prefix the answer is about, canonical. Equals `requested` unless `isLessSpecific`. Null when none. */
  readonly prefix: string | null;
  /** Every origin ASN of `prefix`, in the order returned, duplicates removed. Empty when nothing is announced. */
  readonly asns: readonly number[];
  readonly announced: boolean;
  /** True when `requested` is not announced as such and `prefix` is its covering announced prefix. */
  readonly isLessSpecific: boolean;
}

export const ADAPTER_ID = 'ripestat-prefix-origins';
export const FRESH_TTL_MS = 10 * 60 * 1000;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `requested` is a canonical prefix with a length. */
export function parsePrefixOrigins(raw: unknown, requested: string): Result<PrefixOrigins, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  if (raw['status'] === 'error') return schema('status', 'upstream envelope reports an error');
  const data = raw['data'];
  if (!isRecord(data)) return schema('data', 'data must be an object');

  const want = parseCidr(requested);
  if (!want.ok) return schema('requested', 'requested prefix is not a valid CIDR');

  const announced = data['announced'];
  if (typeof announced !== 'boolean') return schema('data.announced', 'announced must be a boolean');
  const less = data['is_less_specific'];
  if (typeof less !== 'boolean') return schema('data.is_less_specific', 'is_less_specific must be a boolean');

  const resource = data['resource'];
  if (typeof resource !== 'string') return schema('data.resource', 'resource must be a string');
  const got = parseCidr(resource);
  if (!got.ok || got.value.implicitHost) return schema('data.resource', 'resource is not a valid CIDR');
  if (got.value.family !== want.value.family) return schema('data.resource', 'payload is for another address family');
  if (!less && got.value.canonical !== want.value.canonical) {
    return schema('data.resource', `payload is for ${got.value.canonical}, not ${want.value.canonical}`);
  }
  if (less) {
    const covers =
      got.value.length <= want.value.length &&
      got.value.network === (want.value.network >> BigInt((want.value.family === 4 ? 32 : 128) - got.value.length)) <<
        BigInt((want.value.family === 4 ? 32 : 128) - got.value.length);
    if (!covers) return schema('data.resource', 'less-specific prefix does not cover the requested prefix');
  }

  const list = data['asns'];
  if (!Array.isArray(list)) return schema('data.asns', 'asns must be an array');
  const seen = new Set<number>();
  const asns: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const item: unknown = list[i];
    if (!isRecord(item)) return schema(`data.asns[${i}]`, 'entry must be an object');
    const a = item['asn'];
    if (typeof a !== 'string' && typeof a !== 'number') return schema(`data.asns[${i}].asn`, 'asn must be a string or number');
    const n = normalizeAsn(String(a));
    if (!n.ok) return schema(`data.asns[${i}].asn`, `ASN is not valid: ${n.error.message}`);
    if (seen.has(n.value.asn)) continue;
    seen.add(n.value.asn);
    asns.push(n.value.asn);
  }
  return ok({
    requested: want.value.canonical,
    prefix: announced ? got.value.canonical : null,
    asns,
    announced,
    isLessSpecific: less,
  });
}

let defaultContext: AdapterContext | undefined;

export async function getPrefixOrigins(
  prefix: string,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<PrefixOrigins>> {
  const parsed = parseCidr(String(prefix).trim());
  if (!parsed.ok || parsed.value.implicitHost) {
    return { ok: false, error: adapterError('invalid-input', 'Expected an IPv4 or IPv6 prefix with a length'), attempts: [] };
  }
  const canonical = parsed.value.canonical;
  const address = canonical.slice(0, canonical.lastIndexOf('/'));
  if (!isGloballyRoutable(address)) {
    return {
      ok: false,
      error: adapterError('invalid-input', `${canonical} is not a globally routable prefix, so no origin lookup is made`),
      attempts: [],
    };
  }

  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const source = `https://stat.ripe.net/data/prefix-overview/data.json?resource=${encodeURIComponent(canonical)}&sourceapp=frankenet`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<PrefixOrigins>(
    {
      adapterId: ADAPTER_ID,
      queryKey: canonical,
      snapshotName: `ripestat-prefix-overview-${canonical.replace(/[^0-9a-fA-F]+/g, '-')}`,
      freshTtlMs: FRESH_TTL_MS,
      source,
      timeoutMs,
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
      ...(opts.preferLive !== undefined ? { preferLive: opts.preferLive } : {}),
      fetchLive: async (signal) => {
        const res = await fetchJson(
          source,
          { headers: { accept: 'application/json' } },
          { timeoutMs, signal, fetch: context.fetch },
        );
        if (!res.ok) return res;
        return ok({ raw: res.value.json, receivedAt: context.now().toISOString() });
      },
      parse: (raw) => parsePrefixOrigins(raw, canonical),
    },
    context,
  );
}
