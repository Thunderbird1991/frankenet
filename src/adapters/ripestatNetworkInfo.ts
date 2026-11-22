// RIPEstat network-info: which origin ASN(s) announce the prefix that covers an IP address.
// Used to enrich traceroute hops. The ASN here is the origin of the covering BGP prefix.
// It is not the probe's ASN, and a private address is never looked up.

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

export interface NetworkInfo {
  /** The address that was looked up, canonical form. */
  readonly ip: string;
  /** Origin ASNs of the covering prefix. Empty when RIPEstat reports none. */
  readonly asns: readonly number[];
  /** Covering prefix, or null when RIPEstat reports none. */
  readonly prefix: string | null;
}

export const ADAPTER_ID = 'ripestat-network-info';
export const FRESH_TTL_MS = 24 * 60 * 60 * 1000;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseNetworkInfo(raw: unknown, ip: string): Result<NetworkInfo, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  if (raw['status'] === 'error') return schema('status', 'upstream envelope reports an error');
  const data = raw['data'];
  if (!isRecord(data)) return schema('data', 'data must be an object');
  const rawAsns = data['asns'];
  if (!Array.isArray(rawAsns)) return schema('data.asns', 'asns must be an array');
  const asns: number[] = [];
  for (let i = 0; i < rawAsns.length; i++) {
    const item: unknown = rawAsns[i];
    if (typeof item !== 'string' && typeof item !== 'number') return schema(`data.asns[${i}]`, 'ASN must be a string or number');
    const n = normalizeAsn(String(item));
    if (!n.ok) return schema(`data.asns[${i}]`, `ASN is not valid: ${n.error.message}`);
    asns.push(n.value.asn);
  }
  const prefix = data['prefix'];
  if (prefix !== null && prefix !== undefined && typeof prefix !== 'string') {
    return schema('data.prefix', 'prefix must be a string or null');
  }
  let canonicalPrefix: string | null = null;
  if (typeof prefix === 'string' && prefix !== '') {
    const p = parseCidr(prefix);
    if (!p.ok) return schema('data.prefix', 'prefix is not a valid CIDR');
    canonicalPrefix = p.value.canonical;
  }
  return ok({ ip, asns, prefix: canonicalPrefix });
}

let defaultContext: AdapterContext | undefined;

export async function lookupAsnForIp(
  ip: string,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<NetworkInfo>> {
  const parsedIp = parseCidr(String(ip).trim());
  if (!parsedIp.ok || !parsedIp.value.implicitHost) {
    return { ok: false, error: adapterError('invalid-input', 'Expected a bare IPv4 or IPv6 address'), attempts: [] };
  }
  const canonical = parsedIp.value.canonical.replace(/\/(32|128)$/, '');
  if (!isGloballyRoutable(canonical)) {
    return {
      ok: false,
      error: adapterError('invalid-input', `${canonical} is not a globally routable address, so no ASN lookup is made`),
      attempts: [],
    };
  }

  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const source = `https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(canonical)}&sourceapp=frankenet`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<NetworkInfo>(
    {
      adapterId: ADAPTER_ID,
      queryKey: canonical,
      snapshotName: `ripestat-network-info-${canonical.replace(/[^0-9a-fA-F]+/g, '-')}`,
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
      parse: (raw) => parseNetworkInfo(raw, canonical),
    },
    context,
  );
}

/** Runs `fn` over `items` with at most `limit` calls in flight. Result order matches `items`. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T, i);
    }
  };
  const n = Math.max(1, Math.min(Math.floor(limit), items.length));
  await Promise.all(Array.from({ length: n }, worker));
  return results;
}
