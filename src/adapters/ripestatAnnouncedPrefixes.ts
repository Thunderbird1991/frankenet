// RIPEstat announced-prefixes: the prefixes an ASN announces now, in the order RIPEstat returns them.
// Shape verified on real answers 2026-11-29 (docs/AGENT_CATCHES.md): data.prefixes[].prefix, data.resource is "13335" (no AS).
// AS13335 returns about 6,000 prefixes in about 2.6 s. This adapter returns the full ordered list.
// The 20-prefix cap is applied by the caller, which keeps `totalAnnounced` for its notice.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { normalizeAsn } from './normalize/asn';
import { parseCidr } from './normalize/cidr';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export interface AnnouncedPrefixes {
  readonly asn: number;
  /** Canonical prefixes in the order returned, duplicates removed (first occurrence kept). */
  readonly prefixes: readonly string[];
  /** Size of `prefixes`. */
  readonly totalAnnounced: number;
}

export const ADAPTER_ID = 'ripestat-announced-prefixes';
export const FRESH_TTL_MS = 10 * 60 * 1000;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseAnnouncedPrefixes(raw: unknown, requestedAsn: number): Result<AnnouncedPrefixes, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  if (raw['status'] === 'error') return schema('status', 'upstream envelope reports an error');
  const data = raw['data'];
  if (!isRecord(data)) return schema('data', 'data must be an object');

  const resource = data['resource'];
  if (typeof resource !== 'string' && typeof resource !== 'number') return schema('data.resource', 'resource must be a string or number');
  const echoed = normalizeAsn(String(resource));
  if (!echoed.ok) return schema('data.resource', `resource is not an ASN: ${echoed.error.message}`);
  if (echoed.value.asn !== requestedAsn) {
    return schema('data.resource', `payload is for AS${echoed.value.asn}, not AS${requestedAsn}`);
  }

  const list = data['prefixes'];
  if (!Array.isArray(list)) return schema('data.prefixes', 'prefixes must be an array');
  const seen = new Set<string>();
  const prefixes: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const item: unknown = list[i];
    if (!isRecord(item) || typeof item['prefix'] !== 'string') return schema(`data.prefixes[${i}].prefix`, 'prefix must be a string');
    const p = parseCidr(item['prefix']);
    if (!p.ok || p.value.implicitHost) return schema(`data.prefixes[${i}].prefix`, 'prefix is not a valid CIDR');
    if (seen.has(p.value.canonical)) continue;
    seen.add(p.value.canonical);
    prefixes.push(p.value.canonical);
  }
  return ok({ asn: requestedAsn, prefixes, totalAnnounced: prefixes.length });
}

let defaultContext: AdapterContext | undefined;

export async function getAnnouncedPrefixes(
  asn: string | number,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<AnnouncedPrefixes>> {
  const n = normalizeAsn(String(asn));
  if (!n.ok) {
    return { ok: false, error: adapterError('invalid-input', `ASN: ${n.error.message}`), attempts: [] };
  }
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const source = `https://stat.ripe.net/data/announced-prefixes/data.json?resource=${n.value.display}&sourceapp=frankenet`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<AnnouncedPrefixes>(
    {
      adapterId: ADAPTER_ID,
      queryKey: n.value.display,
      snapshotName: `ripestat-announced-prefixes-${n.value.display}`,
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
      parse: (raw) => parseAnnouncedPrefixes(raw, n.value.asn),
    },
    context,
  );
}
