// DNS over HTTPS (JSON) resolve of a domain to its A and AAAA addresses.
// Endpoint: Cloudflare, verified 2026-11-29 to send `access-control-allow-origin: *` (docs/AGENT_CATCHES.md).
// A and AAAA are two requests. The stored raw response holds both real answers.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { parseCidr } from './normalize/cidr';
import { normalizeDomain } from './normalize/domain';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export interface DohAddresses {
  /** The normalized domain that was asked. */
  readonly domain: string;
  /** Canonical A and AAAA addresses in the order returned (A first), no '/len'. Empty for NXDOMAIN or no records. */
  readonly addresses: readonly string[];
}

export const ADAPTER_ID = 'doh-resolve';
export const FRESH_TTL_MS = 60 * 1000;
const ENDPOINT = 'https://cloudflare-dns.com/dns-query';
const TYPE_A = 1;
const TYPE_AAAA = 28;

/** The raw payload kept in snapshots: the two real responses. */
export interface DohRaw {
  readonly a: unknown;
  readonly aaaa: unknown;
}

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sameName(a: string, b: string): boolean {
  return a.replace(/\.$/, '').toLowerCase() === b.replace(/\.$/, '').toLowerCase();
}

function parseOne(
  raw: unknown,
  domain: string,
  qtype: number,
  path: string,
): Result<readonly string[], AdapterError> {
  if (!isRecord(raw)) return schema(path, 'response must be an object');
  const status = raw['Status'];
  if (typeof status !== 'number') return schema(`${path}.Status`, 'Status must be a number');
  // 0 = NOERROR, 3 = NXDOMAIN (a real answer: no such name, so no addresses).
  if (status !== 0 && status !== 3) return schema(`${path}.Status`, `DNS status ${status}`);

  const question = raw['Question'];
  const q0: unknown = Array.isArray(question) ? question[0] : undefined;
  if (!isRecord(q0) || typeof q0['name'] !== 'string' || q0['type'] !== qtype) {
    return schema(`${path}.Question`, 'question is missing or is for another record type');
  }
  if (!sameName(q0['name'], domain)) return schema(`${path}.Question[0].name`, `payload is for ${q0['name']}, not ${domain}`);

  const answer = raw['Answer'];
  if (answer === undefined) return ok([]);
  if (!Array.isArray(answer)) return schema(`${path}.Answer`, 'Answer must be an array');
  const out: string[] = [];
  for (let i = 0; i < answer.length; i++) {
    const item: unknown = answer[i];
    if (!isRecord(item)) return schema(`${path}.Answer[${i}]`, 'answer entry must be an object');
    if (item['type'] !== qtype) continue; // CNAME and other records are skipped
    const data = item['data'];
    if (typeof data !== 'string') return schema(`${path}.Answer[${i}].data`, 'data must be a string');
    const p = parseCidr(data);
    if (!p.ok || !p.value.implicitHost || p.value.family !== (qtype === TYPE_A ? 4 : 6)) {
      return schema(`${path}.Answer[${i}].data`, 'data is not an address of the asked family');
    }
    out.push(p.value.canonical.replace(/\/(32|128)$/, ''));
  }
  return ok(out);
}

export function parseDohAddresses(raw: unknown, domain: string): Result<DohAddresses, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'payload must be an object');
  const a = parseOne(raw['a'], domain, TYPE_A, 'a');
  if (!a.ok) return a;
  const aaaa = parseOne(raw['aaaa'], domain, TYPE_AAAA, 'aaaa');
  if (!aaaa.ok) return aaaa;
  return ok({ domain, addresses: [...new Set([...a.value, ...aaaa.value])] });
}

let defaultContext: AdapterContext | undefined;

export async function getDomainAddresses(
  domain: string,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<DohAddresses>> {
  const d = normalizeDomain(String(domain));
  if (!d.ok) {
    return { ok: false, error: adapterError('invalid-input', `Domain: ${d.error.message}`), attempts: [] };
  }
  const name = d.value;
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const urlFor = (type: 'A' | 'AAAA'): string => `${ENDPOINT}?name=${encodeURIComponent(name)}&type=${type}`;
  const source = `${urlFor('A')} and type=AAAA`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<DohAddresses>(
    {
      adapterId: ADAPTER_ID,
      queryKey: name,
      snapshotName: `doh-resolve-${name.replace(/[^0-9a-z]+/g, '-')}`,
      freshTtlMs: FRESH_TTL_MS,
      source,
      timeoutMs,
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
      ...(opts.preferLive !== undefined ? { preferLive: opts.preferLive } : {}),
      fetchLive: async (signal) => {
        const get = (type: 'A' | 'AAAA') =>
          fetchJson(urlFor(type), { headers: { accept: 'application/dns-json' } }, { timeoutMs, signal, fetch: context.fetch });
        const [a, aaaa] = await Promise.all([get('A'), get('AAAA')]);
        if (!a.ok) return a;
        if (!aaaa.ok) return aaaa;
        const raw: DohRaw = { a: a.value.json, aaaa: aaaa.value.json };
        return ok({ raw, receivedAt: context.now().toISOString() });
      },
      parse: (raw) => parseDohAddresses(raw, name),
    },
    context,
  );
}
