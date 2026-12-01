// RIPEstat rir: which Regional Internet Registry holds a prefix.
// Shape verified on real answers 2026-11-29 (docs/AGENT_CATCHES.md): data.rirs[] with rir, first_time, last_time.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { parseCidr } from './normalize/cidr';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export interface RirLookup {
  /** Canonical prefix that was asked. */
  readonly prefix: string;
  /** Registry name as returned (for example "RIPE NCC"), or null when RIPEstat returned none. */
  readonly rir: string | null;
}

export const ADAPTER_ID = 'ripestat-rir';
export const FRESH_TTL_MS = 24 * 60 * 60 * 1000;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseRir(raw: unknown, requestedPrefix: string): Result<RirLookup, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  if (raw['status'] === 'error') return schema('status', 'upstream envelope reports an error');
  const data = raw['data'];
  if (!isRecord(data)) return schema('data', 'data must be an object');

  const resource = data['resource'];
  if (typeof resource !== 'string') return schema('data.resource', 'resource must be a string');
  const echoed = parseCidr(resource);
  if (!echoed.ok) return schema('data.resource', 'resource is not a valid CIDR');
  if (echoed.value.canonical !== requestedPrefix) {
    return schema('data.resource', `payload is for ${echoed.value.canonical}, not ${requestedPrefix}`);
  }

  const rirs = data['rirs'];
  if (!Array.isArray(rirs)) return schema('data.rirs', 'rirs must be an array');
  let best: { rir: string; t: number } | null = null;
  for (let i = 0; i < rirs.length; i++) {
    const item: unknown = rirs[i];
    if (!isRecord(item) || typeof item['rir'] !== 'string') return schema(`data.rirs[${i}].rir`, 'rir must be a string');
    const last = item['last_time'];
    const t = typeof last === 'string' ? Date.parse(last.endsWith('Z') ? last : `${last}Z`) : Number.NaN;
    const key = Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
    if (best === null || key > best.t) best = { rir: item['rir'], t: key };
  }
  const name = best !== null && best.rir.trim() !== '' ? best.rir : null;
  return ok({ prefix: requestedPrefix, rir: name });
}

let defaultContext: AdapterContext | undefined;

export async function getRir(
  prefix: string,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<RirLookup>> {
  const cidr = parseCidr(String(prefix));
  if (!cidr.ok) {
    return { ok: false, error: adapterError('invalid-input', `Prefix: ${cidr.error.message}`), attempts: [] };
  }
  const canonical = cidr.value.canonical;
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const source = `https://stat.ripe.net/data/rir/data.json?resource=${encodeURIComponent(canonical)}&sourceapp=frankenet`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<RirLookup>(
    {
      adapterId: ADAPTER_ID,
      queryKey: canonical,
      snapshotName: `ripestat-rir-${canonical.replace(/[^0-9a-fA-F]+/g, '-')}`,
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
      parse: (raw) => parseRir(raw, canonical),
    },
    context,
  );
}
