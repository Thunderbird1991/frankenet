// IODA v2 (Georgia Tech) adapter: outage events, outage summary and raw signals.
// Endpoints and fields confirmed against live responses on 2026-11-23, see docs/AGENT_CATCHES.md.
// Times are epoch SECONDS. Relative values like "-7d" are not parsed by the API.
// This layer only reports what IODA says. It decides no outage verdict and applies no thresholds:
// The Doctor's rules engine reads the signals and decides.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { normalizeAsn } from './normalize/asn';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export type IodaEntityType = 'country' | 'region' | 'asn';
export type IodaSignalDatasource = 'bgp' | 'ping-slash24' | 'merit-nt';

export interface OutageEvent {
  readonly entityType: string;
  readonly entityCode: string;
  readonly entityName: string | null;
  /** Epoch seconds, as IODA reports it. */
  readonly start: number;
  readonly durationSeconds: number;
  readonly datasource: string;
  readonly method: string | null;
  readonly status: number | null;
  readonly score: number | null;
  readonly fraction: number | null;
}

export interface OutageSummaryEntry {
  readonly entityType: string;
  readonly entityCode: string;
  readonly entityName: string | null;
  readonly eventCount: number;
  /** Score name to value, for example `bgp.median` or `overall`. Names are IODA's. */
  readonly scores: Readonly<Record<string, number>>;
}

export interface SignalSeries {
  readonly entityType: string;
  readonly entityCode: string;
  readonly entityName: string | null;
  readonly datasource: IodaSignalDatasource;
  /** Epoch seconds. These are the series bounds IODA returns, which can differ from the request. */
  readonly from: number;
  readonly until: number;
  readonly step: number;
  readonly nativeStep: number;
  /** `null` is a gap in the data and is kept as is. */
  readonly values: readonly (number | null)[];
}

export const EVENTS_ADAPTER_ID = 'ioda-outage-events';
export const SUMMARY_ADAPTER_ID = 'ioda-outage-summary';
export const SIGNALS_ADAPTER_ID = 'ioda-signals';
export const FRESH_TTL_MS = 5 * 60 * 1000;
const WINDOW_ROUND_S = 300;
const DAY_S = 86_400;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Shared envelope check: object, `error` null, `data` an array. */
function envelope(raw: unknown): Result<unknown[], AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  const e = raw['error'];
  if (e !== null && e !== undefined) {
    return err(adapterError('http', `IODA reported an error: ${typeof e === 'string' ? e : JSON.stringify(e)}`, { body: raw }));
  }
  const data = raw['data'];
  if (!Array.isArray(data)) return schema('data', 'data must be an array');
  return ok(data as unknown[]);
}

export function parseOutageEvents(raw: unknown): Result<OutageEvent[], AdapterError> {
  const env = envelope(raw);
  if (!env.ok) return env;
  const out: OutageEvent[] = [];
  for (let i = 0; i < env.value.length; i++) {
    const item = env.value[i];
    const path = `data[${i}]`;
    if (!isRecord(item)) return schema(path, 'event must be an object');
    const location = str(item['location']);
    const slash = location === null ? -1 : location.indexOf('/');
    if (location === null || slash <= 0 || slash === location.length - 1) {
      return schema(`${path}.location`, 'location must look like "country/GI"');
    }
    const start = num(item['start']);
    const duration = num(item['duration']);
    const datasource = str(item['datasource']);
    if (start === null) return schema(`${path}.start`, 'start must be a number');
    if (duration === null) return schema(`${path}.duration`, 'duration must be a number');
    if (datasource === null) return schema(`${path}.datasource`, 'datasource must be a string');
    out.push({
      entityType: location.slice(0, slash),
      entityCode: location.slice(slash + 1),
      entityName: str(item['location_name']),
      start,
      durationSeconds: duration,
      datasource,
      method: str(item['method']),
      status: num(item['status']),
      score: num(item['score']),
      fraction: num(item['fraction']),
    });
  }
  return ok(out);
}

export function parseOutageSummary(raw: unknown): Result<OutageSummaryEntry[], AdapterError> {
  const env = envelope(raw);
  if (!env.ok) return env;
  const out: OutageSummaryEntry[] = [];
  for (let i = 0; i < env.value.length; i++) {
    const item = env.value[i];
    const path = `data[${i}]`;
    if (!isRecord(item)) return schema(path, 'entry must be an object');
    const entity = item['entity'];
    if (!isRecord(entity)) return schema(`${path}.entity`, 'entity must be an object');
    const code = str(entity['code']);
    const type = str(entity['type']);
    if (code === null || type === null) return schema(`${path}.entity`, 'entity needs string code and type');
    const rawScores = item['scores'];
    if (!isRecord(rawScores)) return schema(`${path}.scores`, 'scores must be an object');
    const scores: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawScores)) {
      const n = num(v);
      if (n === null) return schema(`${path}.scores.${k}`, 'score must be a number');
      scores[k] = n;
    }
    const count = num(item['event_cnt']);
    if (count === null) return schema(`${path}.event_cnt`, 'event_cnt must be a number');
    out.push({ entityType: type, entityCode: code, entityName: str(entity['name']), eventCount: count, scores });
  }
  return ok(out);
}

/** Only `bgp`, `ping-slash24` and `merit-nt` series are kept. Values keep their `null` gaps. */
export function parseSignals(raw: unknown): Result<SignalSeries[], AdapterError> {
  const env = envelope(raw);
  if (!env.ok) return env;
  const out: SignalSeries[] = [];
  for (let i = 0; i < env.value.length; i++) {
    const group = env.value[i];
    if (!Array.isArray(group)) return schema(`data[${i}]`, 'data must be an array of arrays');
    for (let j = 0; j < group.length; j++) {
      const s: unknown = group[j];
      const path = `data[${i}][${j}]`;
      if (!isRecord(s)) return schema(path, 'series must be an object');
      const ds = s['datasource'];
      if (ds !== 'bgp' && ds !== 'ping-slash24' && ds !== 'merit-nt') continue;
      const type = str(s['entityType']);
      const code = str(s['entityCode']);
      const from = num(s['from']);
      const until = num(s['until']);
      const step = num(s['step']);
      const nativeStep = num(s['nativeStep']);
      if (type === null || code === null) return schema(path, 'series needs entityType and entityCode');
      if (from === null || until === null) return schema(path, 'series needs numeric from and until');
      if (step === null || nativeStep === null) return schema(path, 'series needs numeric step and nativeStep');
      const rawValues = s['values'];
      if (!Array.isArray(rawValues)) return schema(`${path}.values`, 'values must be an array');
      const values: (number | null)[] = [];
      for (let k = 0; k < rawValues.length; k++) {
        const v: unknown = rawValues[k];
        if (v === null) values.push(null);
        else if (typeof v === 'number' && Number.isFinite(v)) values.push(v);
        else return schema(`${path}.values[${k}]`, 'value must be a number or null');
      }
      out.push({ entityType: type, entityCode: code, entityName: str(s['entityName']), datasource: ds, from, until, step, nativeStep, values });
    }
  }
  return ok(out);
}

let defaultContext: AdapterContext | undefined;

export interface IodaWindowOptions extends CommonOptions {
  /** Epoch seconds. Default: the last 7 days, ending now rounded down to 5 minutes. */
  readonly fromSeconds?: number;
  readonly untilSeconds?: number;
}

function invalid(message: string): { ok: false; error: AdapterError; attempts: [] } {
  return { ok: false, error: adapterError('invalid-input', message), attempts: [] };
}

function windowOf(ctx: AdapterContext, opts: IodaWindowOptions, defaultSpanS: number): { from: number; until: number } {
  const until = opts.untilSeconds ?? Math.floor(ctx.now().getTime() / 1000 / WINDOW_ROUND_S) * WINDOW_ROUND_S;
  return { from: opts.fromSeconds ?? until - defaultSpanS, until };
}

async function run<T>(
  adapterId: string,
  snapshotName: string,
  queryKey: string,
  url: string,
  parse: (raw: unknown) => Result<T, AdapterError>,
  opts: CommonOptions,
  ctx: AdapterContext,
): Promise<TelemetryResult<T>> {
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.IODA;
  return resolveTelemetry<T>(
    {
      adapterId,
      queryKey,
      snapshotName,
      freshTtlMs: FRESH_TTL_MS,
      source: url,
      timeoutMs,
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
      ...(opts.preferLive !== undefined ? { preferLive: opts.preferLive } : {}),
      fetchLive: async (signal) => {
        const res = await fetchJson(url, { headers: { accept: 'application/json' } }, { timeoutMs, signal, fetch: ctx.fetch });
        if (!res.ok) return res;
        return ok({ raw: res.value.json, receivedAt: ctx.now().toISOString() });
      },
      parse,
    },
    ctx,
  );
}

export async function getOutageEvents(
  params: { entityType?: IodaEntityType; limit?: number } = {},
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<OutageEvent[]>> {
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const entityType = params.entityType ?? 'country';
  const limit = params.limit ?? 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid('limit must be an integer from 1 to 100');
  const w = windowOf(context, opts, 7 * DAY_S);
  const url = `${context.iodaBase}/v2/outages/events?entityType=${entityType}&from=${w.from}&until=${w.until}&limit=${limit}`;
  return run(EVENTS_ADAPTER_ID, `ioda-outages-events-${entityType}`, `${entityType}|${w.from}|${w.until}|${limit}`, url, parseOutageEvents, opts, context);
}

export async function getOutageSummary(
  params: { entityType?: IodaEntityType; limit?: number } = {},
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<OutageSummaryEntry[]>> {
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const entityType = params.entityType ?? 'country';
  const limit = params.limit ?? 3;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid('limit must be an integer from 1 to 100');
  const w = windowOf(context, opts, 7 * DAY_S);
  const url = `${context.iodaBase}/v2/outages/summary?entityType=${entityType}&from=${w.from}&until=${w.until}&orderBy=score/desc&limit=${limit}`;
  return run(SUMMARY_ADAPTER_ID, `ioda-outages-summary-${entityType}`, `${entityType}|${w.from}|${w.until}|${limit}`, url, parseOutageSummary, opts, context);
}

export interface SignalsParams {
  readonly entityType: 'asn' | 'country';
  /** ASN as `13335`, `as13335` or `AS13335`, or a two letter country code. */
  readonly entityCode: string | number;
  readonly datasource: IodaSignalDatasource;
  readonly maxPoints?: number;
}

export async function getSignals(
  params: SignalsParams,
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<SignalSeries[]>> {
  if (params.datasource !== 'bgp' && params.datasource !== 'ping-slash24' && params.datasource !== 'merit-nt') {
    return invalid('datasource must be bgp, ping-slash24 or merit-nt');
  }
  let code: string;
  if (params.entityType === 'asn') {
    const n = normalizeAsn(String(params.entityCode));
    if (!n.ok) return invalid(`ASN: ${n.error.message}`);
    code = String(n.value.asn);
  } else {
    code = String(params.entityCode).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return invalid('country code must be two letters');
  }
  const maxPoints = params.maxPoints ?? 6;
  if (!Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > 1000) return invalid('maxPoints must be an integer from 1 to 1000');
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const w = windowOf(context, opts, 6 * 3600);
  const url =
    `${context.iodaBase}/v2/signals/raw/${params.entityType}/${code}` +
    `?from=${w.from}&until=${w.until}&datasource=${params.datasource}&maxPoints=${maxPoints}`;
  return run(
    SIGNALS_ADAPTER_ID,
    `ioda-signals-${params.entityType}-${code}-${params.datasource}`,
    `${params.entityType}|${code}|${params.datasource}|${w.from}|${w.until}|${maxPoints}`,
    url,
    parseSignals,
    opts,
    context,
  );
}

/** Two signals (bgp, ping-slash24). Kept for the MCP server tool; Floor 2 uses `getOutageSignalTrio`. */
export async function getOutageSignalPair(
  params: { entityType: 'asn' | 'country'; entityCode: string | number; maxPoints?: number },
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]> }> {
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const w = windowOf(context, opts, 6 * 3600);
  const sameWindow: IodaWindowOptions = { ...opts, fromSeconds: w.from, untilSeconds: w.until };
  const base = { entityType: params.entityType, entityCode: params.entityCode, ...(params.maxPoints !== undefined ? { maxPoints: params.maxPoints } : {}) };
  const bgp = await getSignals({ ...base, datasource: 'bgp' }, sameWindow, context);
  const ping = await getSignals({ ...base, datasource: 'ping-slash24' }, sameWindow, context);
  return { bgp, ping };
}

/** The three signals The Doctor compares. Exactly three calls, sequential. No verdict is computed here. */
export async function getOutageSignalTrio(
  params: { entityType: 'asn' | 'country'; entityCode: string | number; maxPoints?: number },
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<{
  bgp: TelemetryResult<SignalSeries[]>;
  ping: TelemetryResult<SignalSeries[]>;
  telescope: TelemetryResult<SignalSeries[]>;
}> {
  const context = ctx ?? (defaultContext ??= createDefaultContext());
  // One window for all three calls, so The Doctor never compares series from different time ranges.
  const w = windowOf(context, opts, 6 * 3600);
  const sameWindow: IodaWindowOptions = { ...opts, fromSeconds: w.from, untilSeconds: w.until };
  const base = { entityType: params.entityType, entityCode: params.entityCode, ...(params.maxPoints !== undefined ? { maxPoints: params.maxPoints } : {}) };
  const bgp = await getSignals({ ...base, datasource: 'bgp' }, sameWindow, context);
  const ping = await getSignals({ ...base, datasource: 'ping-slash24' }, sameWindow, context);
  const telescope = await getSignals({ ...base, datasource: 'merit-nt' }, sameWindow, context);
  return { bgp, ping, telescope };
}
