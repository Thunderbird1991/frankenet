// Globalping traceroute. See .kiro/specs/data-layer/design.md section 7.4.
//
// Every entry of the API's results[] becomes one ProbeTrace, in the API's order.
// `ProbeInfo.asn` is the PROBE's ASN. It is never copied onto a hop. Hop ASNs come only from
// the network-info enrichment (an origin ASN of the prefix covering the hop address).
// RTTs are reported as measured. Nothing is reordered or smoothed.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { isGloballyRoutable } from './normalize/ip';
import { classifyTarget } from './normalize/target';
import { lookupAsnForIp, mapWithConcurrency } from './ripestatNetworkInfo';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Provenance, Result, TelemetryResult } from './types';

export interface TraceHop {
  /** 1-based, equals the TTL. */
  readonly index: number;
  readonly address: string | null;
  readonly hostname: string | null;
  readonly rttMs: readonly number[];
  readonly rttAvgMs: number | null;
  readonly rttMinMs: number | null;
  readonly rttMaxMs: number | null;
  /** '* * *': the router did not answer. */
  readonly timedOut: boolean;
  readonly asn: number | null;
  readonly asns: readonly number[];
  readonly asnStatus: 'resolved' | 'private' | 'unresolved';
  readonly asnProvenance?: Provenance;
}

export interface ProbeInfo {
  readonly continent: string;
  readonly country: string;
  readonly state: string | null;
  readonly city: string;
  /** The PROBE's ASN, not a hop's. */
  readonly asn: number;
  readonly network: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly tags: readonly string[];
}

export type ProbeStatus = 'finished' | 'failed' | 'offline' | 'in-progress';

/** One probe's traceroute. Floor 1 renders one corridor per ProbeTrace. */
export interface ProbeTrace {
  readonly probe: ProbeInfo;
  readonly status: ProbeStatus;
  readonly resolvedAddress: string | null;
  /** Empty when status is not 'finished'. */
  readonly hops: readonly TraceHop[];
  readonly rawOutput: string;
}

export interface TracerouteMeasurement {
  readonly measurementId: string;
  readonly target: string;
  readonly status: 'finished' | 'in-progress';
  readonly probesCount: number;
  readonly createdAt: string;
  /** ALL probes, in the API's order. */
  readonly results: readonly ProbeTrace[];
  readonly rateLimitRemaining: number | null;
}

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

const PROBE_STATUSES: readonly ProbeStatus[] = ['finished', 'failed', 'offline', 'in-progress'];

function parseProbe(v: unknown, path: string): Result<ProbeInfo, AdapterError> {
  if (!isRecord(v)) return schema(path, 'probe must be an object');
  const asn = v['asn'];
  if (typeof asn !== 'number' || !Number.isInteger(asn) || asn < 0) return schema(`${path}.asn`, 'probe asn must be an integer');
  const tags = Array.isArray(v['tags']) ? v['tags'].filter((t): t is string => typeof t === 'string') : [];
  return ok({
    continent: str(v['continent'], ''),
    country: str(v['country'], ''),
    state: typeof v['state'] === 'string' ? v['state'] : null,
    city: str(v['city'], ''),
    asn,
    network: str(v['network'], ''),
    latitude: num(v['latitude'], 0),
    longitude: num(v['longitude'], 0),
    tags,
  });
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

function parseHop(v: unknown, index: number, path: string): Result<TraceHop, AdapterError> {
  if (!isRecord(v)) return schema(path, 'hop must be an object');
  const timings = v['timings'];
  if (!Array.isArray(timings)) return schema(`${path}.timings`, 'timings must be an array');
  const rttMs: number[] = [];
  for (let i = 0; i < timings.length; i++) {
    const t: unknown = timings[i];
    const rtt = isRecord(t) ? t['rtt'] : undefined;
    if (typeof rtt !== 'number' || !Number.isFinite(rtt) || rtt < 0) return schema(`${path}.timings[${i}].rtt`, 'rtt must be a non-negative number');
    rttMs.push(rtt);
  }
  const address = typeof v['resolvedAddress'] === 'string' ? v['resolvedAddress'] : null;
  const timedOut = rttMs.length === 0;
  const sum = rttMs.reduce((a, b) => a + b, 0);
  // A private or special-purpose address gets no ASN lookup, and is marked as such here.
  const isPrivate = address !== null && !isGloballyRoutable(address);
  return ok({
    index,
    address,
    hostname: typeof v['resolvedHostname'] === 'string' ? v['resolvedHostname'] : null,
    rttMs,
    rttAvgMs: timedOut ? null : round1(sum / rttMs.length),
    rttMinMs: timedOut ? null : Math.min(...rttMs),
    rttMaxMs: timedOut ? null : Math.max(...rttMs),
    timedOut,
    asn: null,
    asns: [],
    asnStatus: isPrivate ? 'private' : 'unresolved',
  });
}

function parseProbeTrace(v: unknown, path: string): Result<ProbeTrace, AdapterError> {
  if (!isRecord(v)) return schema(path, 'result entry must be an object');
  const probe = parseProbe(v['probe'], `${path}.probe`);
  if (!probe.ok) return probe;
  const result = v['result'];
  if (!isRecord(result)) return schema(`${path}.result`, 'result must be an object');
  const status = PROBE_STATUSES.find((s) => s === result['status']);
  if (status === undefined) return schema(`${path}.result.status`, 'unexpected probe status');
  const hops: TraceHop[] = [];
  if (status === 'finished') {
    const rawHops = result['hops'];
    if (!Array.isArray(rawHops)) return schema(`${path}.result.hops`, 'hops must be an array');
    for (let i = 0; i < rawHops.length; i++) {
      const hop = parseHop(rawHops[i], i + 1, `${path}.result.hops[${i}]`);
      if (!hop.ok) return hop;
      hops.push(hop.value);
    }
  }
  return ok({
    probe: probe.value,
    status,
    resolvedAddress: typeof result['resolvedAddress'] === 'string' ? result['resolvedAddress'] : null,
    hops,
    rawOutput: str(result['rawOutput'], ''),
  });
}

/**
 * Maps the final measurement body to a TracerouteMeasurement. `rateLimitRemaining` is not part of
 * the body, so it is null here and set by the caller that saw the response headers.
 */
export function parseTraceroute(raw: unknown): Result<TracerouteMeasurement, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  const id = raw['id'];
  if (typeof id !== 'string' || id === '') return schema('id', 'id must be a non-empty string');
  if (raw['type'] !== 'traceroute') return schema('type', 'measurement is not a traceroute');
  const status = raw['status'];
  if (status !== 'finished' && status !== 'in-progress') return schema('status', 'unexpected measurement status');
  const target = raw['target'];
  if (typeof target !== 'string') return schema('target', 'target must be a string');
  const probesCount = raw['probesCount'];
  if (typeof probesCount !== 'number' || !Number.isInteger(probesCount) || probesCount < 0) {
    return schema('probesCount', 'probesCount must be a non-negative integer');
  }
  const createdAt = raw['createdAt'];
  if (typeof createdAt !== 'string') return schema('createdAt', 'createdAt must be a string');
  const rawResults = raw['results'];
  if (!Array.isArray(rawResults)) return schema('results', 'results must be an array');
  if (status === 'finished' && rawResults.length === 0) return schema('results', 'a finished measurement has no results');
  const results: ProbeTrace[] = [];
  for (let i = 0; i < rawResults.length; i++) {
    const t = parseProbeTrace(rawResults[i], `results[${i}]`);
    if (!t.ok) return t;
    results.push(t.value);
  }
  return ok({ measurementId: id, target, status, probesCount, createdAt, results, rateLimitRemaining: null });
}

// ---------------------------------------------------------------------------
// Live fetch: create, then poll.
// ---------------------------------------------------------------------------

export interface TracerouteQuery {
  /** A domain or an IP address, checked with classifyTarget. */
  readonly target: string;
  readonly locations?: readonly { country?: string; asn?: number; city?: string; magic?: string }[];
  /** Probes, 1 to 50 unauthenticated. */
  readonly limit?: number;
  readonly protocol?: 'ICMP' | 'TCP' | 'UDP';
  readonly ipVersion?: 4 | 6;
}

export const GLOBALPING_BASE = 'https://api.globalping.io/v1/measurements';
export const POLL_WAIT_MS = 500;

/** Sorted-key JSON, so the same locations in a different key order give the same text. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (isRecord(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** `target|protocol|ipVersion|limit|<locations, each encoded then sorted>`. A different probe set is a different key. */
export function tracerouteQueryKey(q: TracerouteQuery, target: string): string {
  const locations = (q.locations ?? []).map(stableJson).sort();
  return [target, q.protocol ?? '', q.ipVersion ?? '', q.limit ?? '', `[${locations.join(',')}]`].join('|');
}

/** Domain or IP address in the form Globalping accepts, or an invalid-input error. */
export function normalizeTracerouteTarget(input: string): Result<string, AdapterError> {
  const t = classifyTarget(input);
  if (!t.ok) return err(adapterError('invalid-input', `Target: ${t.error.message}`));
  if (t.value.kind === 'domain') return ok(t.value.domain);
  if (t.value.kind === 'ipv4-prefix' || t.value.kind === 'ipv6-prefix') {
    const c = t.value.cidr;
    if (!c.implicitHost) return err(adapterError('invalid-input', 'Target must be a host address, not a prefix'));
    return ok(c.canonical.replace(/\/(32|128)$/, ''));
  }
  return err(adapterError('invalid-input', 'Target must be a domain or an IP address, not an ASN'));
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Puts the API's own error message into an `http` error, when the body has one. */
function withApiMessage(e: AdapterError): AdapterError {
  if (e.kind !== 'http' || !isRecord(e.body)) return e;
  const inner = e.body['error'];
  const message = isRecord(inner) ? inner['message'] : undefined;
  return typeof message === 'string' && message !== ''
    ? { ...e, message: `Globalping HTTP ${String(e.status)}: ${message}` }
    : e;
}

function remainingFrom(headers: Readonly<Record<string, string>>): number | null {
  const v = headers['x-ratelimit-remaining'];
  return v !== undefined && /^\d+$/.test(v) ? Number(v) : null;
}

export interface LiveTraceroute {
  /** The final measurement body, untouched. */
  readonly raw: unknown;
  readonly receivedAt: string;
  readonly rateLimitRemaining: number | null;
}

/**
 * POST the measurement, then GET it until `status !== 'in-progress'`. The 500 ms wait happens
 * AFTER each response, so requests are never stacked. `signal` carries the total timeout.
 */
export async function fetchTracerouteLive(
  q: TracerouteQuery,
  target: string,
  ctx: AdapterContext,
  signal: AbortSignal,
): Promise<Result<LiveTraceroute, AdapterError>> {
  const body = {
    type: 'traceroute',
    target,
    ...(q.locations !== undefined && q.locations.length > 0 ? { locations: q.locations } : {}),
    ...(q.limit !== undefined ? { limit: q.limit } : {}),
    ...(q.protocol !== undefined || q.ipVersion !== undefined
      ? {
          measurementOptions: {
            ...(q.protocol !== undefined ? { protocol: q.protocol } : {}),
            ...(q.ipVersion !== undefined ? { ipVersion: q.ipVersion } : {}),
          },
        }
      : {}),
  };
  const created = await fetchJson(
    GLOBALPING_BASE,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    },
    { timeoutMs: TIMEOUTS.GLOBALPING_CREATE, signal, fetch: ctx.fetch },
  );
  if (!created.ok) return err(withApiMessage(created.error));
  const createdBody = created.value.json;
  const id = isRecord(createdBody) ? createdBody['id'] : undefined;
  if (created.value.status !== 202 || typeof id !== 'string' || id === '') {
    return err(adapterError('schema', 'Create response is not 202 with an id', { status: created.value.status }));
  }
  let remaining = remainingFrom(created.value.headers);

  const url = `${GLOBALPING_BASE}/${encodeURIComponent(id)}`;
  for (;;) {
    const polled = await fetchJson(
      url,
      { headers: { accept: 'application/json' } },
      { timeoutMs: TIMEOUTS.GLOBALPING_CREATE, signal, fetch: ctx.fetch },
    );
    if (!polled.ok) return err(withApiMessage(polled.error));
    remaining = remainingFrom(polled.value.headers) ?? remaining;
    const status = isRecord(polled.value.json) ? polled.value.json['status'] : undefined;
    if (status !== 'in-progress') {
      return ok({ raw: polled.value.json, receivedAt: ctx.now().toISOString(), rateLimitRemaining: remaining });
    }
    await sleep(POLL_WAIT_MS, signal);
    if (signal.aborted) return err(adapterError('timeout', 'Measurement did not finish before the time limit'));
  }
}

// ---------------------------------------------------------------------------
// getTraceroute: resolveTelemetry, then hop ASN enrichment on every path.
// ---------------------------------------------------------------------------

export const ADAPTER_ID = 'globalping-traceroute';
export const FRESH_TTL_MS = 15 * 60 * 1000;

let defaultContext: AdapterContext | undefined;

/** In-flight requests by query key. An entry is removed when its promise settles. */
const inflight = new Map<string, Promise<TelemetryResult<TracerouteMeasurement>>>();

/**
 * Adds `asn`, `asns`, `asnStatus` and `asnProvenance` to every public hop. Each distinct routable
 * address is looked up once for the whole measurement. A failed lookup leaves the hop `unresolved`.
 * The probe's own ASN is never used here.
 */
async function enrich(
  m: TracerouteMeasurement,
  opts: CommonOptions,
  ctx: AdapterContext,
): Promise<TracerouteMeasurement> {
  const addresses = new Set<string>();
  for (const trace of m.results) {
    for (const hop of trace.hops) {
      if (hop.address !== null && hop.asnStatus === 'unresolved' && isGloballyRoutable(hop.address)) {
        addresses.add(hop.address);
      }
    }
  }
  if (addresses.size === 0) return m;

  const lookupOpts: CommonOptions = {
    ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
  };
  const list = [...addresses];
  const found = await mapWithConcurrency(list, 4, async (ip) => {
    try {
      return await lookupAsnForIp(ip, lookupOpts, ctx);
    } catch {
      return null; // enrichment must never lose the trace
    }
  });
  const byIp = new Map<string, NonNullable<(typeof found)[number]>>();
  list.forEach((ip, i) => {
    const r = found[i];
    if (r !== undefined && r !== null) byIp.set(ip, r);
  });

  const enrichHop = (hop: TraceHop): TraceHop => {
    if (hop.address === null) return hop;
    const r = byIp.get(hop.address);
    if (r === undefined || !r.ok) return hop;
    const asns = r.telemetry.value.asns;
    if (asns.length === 0) return hop; // looked up, no origin reported: stays unresolved
    // `asn` is set only when there is exactly one origin. With several origins (MOAS) the UI reads `asns`.
    return { ...hop, asn: asns.length === 1 ? (asns[0] ?? null) : null, asns, asnStatus: 'resolved', asnProvenance: r.telemetry.provenance };
  };
  return {
    ...m,
    results: m.results.map((t) => ({ ...t, hops: t.hops.map(enrichHop) })),
  };
}

async function runTraceroute(
  q: TracerouteQuery,
  target: string,
  opts: CommonOptions,
  context: AdapterContext,
): Promise<TelemetryResult<TracerouteMeasurement>> {
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.GLOBALPING_TOTAL;
  const source = `${GLOBALPING_BASE} (traceroute ${target})`;
  let remaining: number | null = null;

  const resolved = await resolveTelemetry<TracerouteMeasurement>(
    {
      adapterId: ADAPTER_ID,
      queryKey: tracerouteQueryKey(q, target),
      snapshotName: `globalping-traceroute-${target.replace(/[^0-9a-zA-Z]+/g, '-')}`,
      freshTtlMs: FRESH_TTL_MS,
      source,
      timeoutMs,
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
      ...(opts.preferLive !== undefined ? { preferLive: opts.preferLive } : {}),
      fetchLive: async (signal) => {
        const live = await fetchTracerouteLive(q, target, context, signal);
        if (!live.ok) return live;
        remaining = live.value.rateLimitRemaining;
        return ok({ raw: live.value.raw, receivedAt: live.value.receivedAt });
      },
      parse: (raw) => {
        const m = parseTraceroute(raw);
        if (!m.ok) return m;
        // Cache and bundled lookups match by key and name only, so reject another target's payload.
        if (m.value.target.toLowerCase() !== target) {
          return schema('target', `payload is for ${m.value.target}, not ${target}`);
        }
        return m;
      },
    },
    context,
  );
  if (!resolved.ok) return resolved;

  const live = resolved.telemetry.provenance.badge === 'LIVE_STREAM';
  const base: TracerouteMeasurement = live
    ? { ...resolved.telemetry.value, rateLimitRemaining: remaining }
    : resolved.telemetry.value;
  // Enrichment runs after resolveTelemetry on the live, cached and bundled paths. A ghost trace is
  // not enriched: a present-day origin ASN must not be attached to a historical hop.
  // Failures inside it never lose the trace.
  let value = base;
  try {
    if (resolved.telemetry.provenance.badge !== 'HISTORICAL_GHOST') value = await enrich(base, opts, context);
  } catch {
    value = base;
  }
  return { ...resolved, telemetry: { ...resolved.telemetry, value } };
}

function start(q: TracerouteQuery, opts: CommonOptions, ctx?: AdapterContext): Promise<TelemetryResult<TracerouteMeasurement>> {
  const target = normalizeTracerouteTarget(q.target);
  if (!target.ok) return Promise.resolve({ ok: false, error: target.error, attempts: [] });
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const key = tracerouteQueryKey(q, target.value);
  const existing = inflight.get(key);
  if (existing !== undefined) return existing;
  const promise: Promise<TelemetryResult<TracerouteMeasurement>> = runTraceroute(q, target.value, opts, context).finally(() => {
    // Once settled, the local cache serves repeat calls, so a later call can honour `initiator`.
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

export function getTraceroute(
  q: TracerouteQuery,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<TracerouteMeasurement>> {
  return start(q, opts, ctx);
}

/**
 * Only the bundled snapshot of a target: no network, no local cache. Used when a live request took too long
 * (Floor 1 Judge Tour). Provenance is CACHED_SNAPSHOT with the snapshot's own `source` and `capturedAt`.
 * Hops are enriched like on every other path. `ok: false` (`unavailable`) when no matching snapshot exists.
 */
export async function getBundledTraceroute(
  q: TracerouteQuery,
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<TracerouteMeasurement>> {
  const target = normalizeTracerouteTarget(q.target);
  if (!target.ok) return { ok: false, error: target.error, attempts: [] };
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const name = `globalping-traceroute-${target.value.replace(/[^0-9a-zA-Z]+/g, '-')}`;
  const miss = (message: string, outcome: 'miss' | 'error'): TelemetryResult<TracerouteMeasurement> => {
    const error = adapterError('unavailable', message);
    return { ok: false, error, attempts: [{ step: 'bundled', outcome, error }] };
  };
  let file: Awaited<ReturnType<AdapterContext['bundled']['find']>>;
  try {
    file = await context.bundled.find(name);
  } catch {
    return miss(`Bundled snapshot ${name} could not be read`, 'error');
  }
  if (file === null || file.provenance !== 'CACHED_SNAPSHOT') return miss(`No bundled snapshot named ${name}`, 'miss');
  const m = parseTraceroute(file.raw);
  if (!m.ok) return miss(`Bundled snapshot ${name} is not a traceroute`, 'error');
  if (m.value.target.toLowerCase() !== target.value) return miss(`Bundled snapshot ${name} is for another target`, 'error');
  let value = m.value;
  try {
    value = await enrich(m.value, opts, context);
  } catch {
    value = m.value;
  }
  return {
    ok: true,
    attempts: [{ step: 'bundled', outcome: 'hit' }],
    telemetry: { value, provenance: { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt } },
  };
}

/** Starts a traceroute early. A `getTraceroute` with the same query joins it while it is in flight. */
export function prefetchTraceroute(q: TracerouteQuery, opts: CommonOptions = {}, ctx?: AdapterContext): void {
  void start(q, opts, ctx);
}
