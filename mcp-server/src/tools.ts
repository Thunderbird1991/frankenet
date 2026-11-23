// Tool handlers for the FRANKENET MCP server. Every handler is a thin wrapper over src/adapters.
// No network logic lives here. Handlers never throw: failures come back as { isError: true }.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRisLiveStream, getRpkiValidation, getTraceroute, isIsoUtc } from '../../src/adapters';
import { getOutageSignalPair } from '../../src/adapters/ioda';
import type { AdapterContext, Provenance } from '../../src/adapters';

export interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

function json(value: unknown, isError = false): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], ...(isError ? { isError } : {}) };
}

function failure(error: { kind: string; message: string }): ToolResult {
  return json({ ok: false, error: { kind: error.kind, message: error.message } }, true);
}

// ---------------------------------------------------------------------------
// check_rpki
// ---------------------------------------------------------------------------

export async function checkRpki(input: { asn: string | number; prefix: string }, ctx: AdapterContext): Promise<ToolResult> {
  const r = await getRpkiValidation(input, { initiator: 'user' }, ctx);
  if (!r.ok) return failure(r.error);
  const v = r.telemetry.value;
  return json({
    ok: true,
    asn: `AS${v.asn}`,
    prefix: v.prefix,
    state: v.state, // RFC 6811: Valid, Invalid, NotFound
    gameLabel: v.gameLabel,
    // Only set when state is Invalid. 'unspecified' means RIPEstat did not say which.
    cause: v.invalidCause ?? null,
    validatingRoas: v.roas.map((roa) => ({
      originAsn: `AS${roa.origin}`,
      prefix: roa.prefix,
      maxLength: roa.maxLength,
      verdict: roa.verdict,
    })),
    validator: v.validator,
    provenance: r.telemetry.provenance,
  });
}

// ---------------------------------------------------------------------------
// run_traceroute
// ---------------------------------------------------------------------------

export const TRACEROUTE_MAX_PROBES = 5;

/**
 * Globalping traceroute through getTraceroute. `probeAsn` is the ASN of the probe's own network.
 * A hop's `asn` is the origin ASN of the prefix that covers the hop address (RIPEstat network-info),
 * and is null for private hops, silent hops, or when a prefix has several origins (see `asns`).
 */
export async function runTraceroute(
  input: { target: string; country?: string; limit?: number },
  ctx: AdapterContext,
): Promise<ToolResult> {
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 1), 1), TRACEROUTE_MAX_PROBES);
  const country = input.country?.trim().toUpperCase();
  const r = await getTraceroute(
    {
      target: input.target,
      limit,
      ...(country !== undefined && country !== '' ? { locations: [{ country }] } : {}),
    },
    { initiator: 'user' },
    ctx,
  );
  if (!r.ok) return failure(r.error);
  const m = r.telemetry.value;
  return json({
    ok: true,
    target: m.target,
    measurementId: m.measurementId,
    status: m.status,
    rateLimitRemaining: m.rateLimitRemaining,
    probes: m.results.map((t) => ({
      country: t.probe.country,
      city: t.probe.city,
      probeAsn: `AS${t.probe.asn}`,
      probeNetwork: t.probe.network,
      status: t.status,
      resolvedAddress: t.resolvedAddress,
      hops: t.hops.map((h) => ({
        ttl: h.index,
        address: h.address,
        hostname: h.hostname,
        rttAvgMs: h.rttAvgMs,
        timedOut: h.timedOut,
        asn: h.asn === null ? null : `AS${h.asn}`,
        asns: h.asns.map((a) => `AS${a}`),
        asnStatus: h.asnStatus,
      })),
    })),
    provenance: r.telemetry.provenance,
  });
}

// ---------------------------------------------------------------------------
// get_outage_signals
// ---------------------------------------------------------------------------

export const SIGNALS_MAX_HOURS = 168;
export const SIGNALS_DEFAULT_HOURS = 24;

/**
 * IODA `bgp` and `ping-slash24` series through getOutageSignalPair, one window for both. The series
 * are IODA's values untouched (`null` is a gap). No outage verdict is computed here: The Doctor's
 * rules engine decides, not this tool. Each datasource carries its own provenance.
 */
export async function getOutageSignals(
  input: { entityType: 'country' | 'asn'; code: string | number; hours?: number },
  ctx: AdapterContext,
): Promise<ToolResult> {
  const hours = Math.min(Math.max(Math.trunc(input.hours ?? SIGNALS_DEFAULT_HOURS), 1), SIGNALS_MAX_HOURS);
  const untilSeconds = Math.floor(ctx.now().getTime() / 1000);
  const pair = await getOutageSignalPair(
    { entityType: input.entityType, entityCode: input.code, maxPoints: Math.min(hours, 48) },
    { initiator: 'user', fromSeconds: untilSeconds - hours * 3600, untilSeconds },
    ctx,
  );
  if (!pair.bgp.ok && !pair.ping.ok) return failure(pair.bgp.error);
  const part = (r: typeof pair.bgp) =>
    r.ok ? { ok: true, series: r.telemetry.value, provenance: r.telemetry.provenance } : { ok: false, error: { kind: r.error.kind, message: r.error.message } };
  return json({
    ok: true,
    entityType: input.entityType,
    code: String(input.code),
    windowHours: hours,
    bgp: part(pair.bgp),
    pingSlash24: part(pair.ping),
  });
}

// ---------------------------------------------------------------------------
// capture_ghost_snapshot
// ---------------------------------------------------------------------------

export const CAPTURE_KINDS = ['ripestat-rpki'] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export interface CaptureDeps {
  /** Builds a fresh context per capture, so an earlier cache entry can never stand in for a live response. */
  readonly makeContext: () => AdapterContext;
  /** Folder that holds the snapshot files, normally data/cache. */
  readonly cacheRoot: string;
}

/**
 * Writes one real upstream response to `<cacheRoot>/rpki/<stamp>__<name>.json` in the same shape as
 * scripts/capture-ghosts.mjs: { source, capturedAt, provenance: 'CACHED_SNAPSHOT', raw }.
 * It refuses to write unless the adapter got the response live during this call, and `raw` is the
 * untouched body the adapter fetched.
 */
export async function captureGhostSnapshot(
  input: { kind: CaptureKind; params: { asn: string | number; prefix: string } },
  deps: CaptureDeps,
): Promise<ToolResult> {
  const base = deps.makeContext();
  let recorded: { url: string; body: unknown } | null = null;
  const ctx: AdapterContext = {
    ...base,
    fetch: async (url, init) => {
      const res = await base.fetch(url, init);
      if (res.ok) {
        try {
          recorded = { url: String(url), body: await res.clone().json() };
        } catch {
          recorded = null;
        }
      }
      return res;
    },
  };

  const r = await getRpkiValidation(input.params, { initiator: 'user', preferLive: true }, ctx);
  if (!r.ok) return failure(r.error);
  const { provenance, value } = r.telemetry;
  const got = recorded as { url: string; body: unknown } | null;
  if (provenance.badge !== 'LIVE_STREAM' || got === null || got.url !== provenance.source || !isIsoUtc(provenance.capturedAt)) {
    return failure({ kind: 'unavailable', message: 'No live response was received, so nothing was written.' });
  }

  const name = `ripestat-rpki-AS${value.asn}`;
  const dir = join(deps.cacheRoot, 'rpki');
  const file = join(dir, `${provenance.capturedAt.replace(/[:.]/g, '-')}__${name}.json`);
  const snapshot = { source: provenance.source, capturedAt: provenance.capturedAt, provenance: 'CACHED_SNAPSHOT', raw: got.body };
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(snapshot, null, 2), 'utf8');
  } catch (e) {
    return failure({ kind: 'unavailable', message: `Could not write ${file}: ${e instanceof Error ? e.message : 'unknown error'}` });
  }
  return json({ ok: true, kind: input.kind, name, file, source: snapshot.source, capturedAt: snapshot.capturedAt, state: value.state });
}

// ---------------------------------------------------------------------------
// ris_live_sample
// ---------------------------------------------------------------------------

export const RIS_MAX_SECONDS = 10;
const SAMPLE_POLL_MS = 250;
const MAX_LISTED = 10;

export interface RisSampleDeps {
  readonly sleep: (ms: number) => Promise<void>;
  readonly nowMs: () => number;
}

export const realClock: RisSampleDeps = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  nowMs: () => Date.now(),
};

export async function risLiveSample(
  input: { seconds: number },
  ctx: AdapterContext,
  clock: RisSampleDeps = realClock,
): Promise<ToolResult> {
  const seconds = Math.min(Math.max(input.seconds, 1), RIS_MAX_SECONDS);
  const stream = createRisLiveStream({}, ctx);
  const origins = new Set<number>();
  const prefixes = new Set<string>();
  let pulses = 0;
  let provenance: Provenance | null = null;
  try {
    stream.start();
    const startedAt = clock.nowMs();
    while (clock.nowMs() - startedAt < seconds * 1000) {
      await clock.sleep(SAMPLE_POLL_MS);
      const pulse = stream.readPulse(clock.nowMs());
      if (pulse === null) continue;
      pulses++;
      provenance = pulse.provenance;
      if (pulse.update.originAsn !== null && origins.size < MAX_LISTED) origins.add(pulse.update.originAsn);
      const first = pulse.update.announced[0];
      if (first !== undefined && prefixes.size < MAX_LISTED) prefixes.add(first);
    }
    const stats = stream.stats();
    const live = stream.status() === 'live';
    return json({
      ok: true,
      host: 'rrc00',
      windowSeconds: seconds,
      status: stream.status(),
      // Counts come from the live socket only. In replay there is no live count to report.
      updatesReceived: live ? stats.received : null,
      updatesPerSecond: live ? Math.round((stats.received / seconds) * 10) / 10 : null,
      sampledPulses: pulses,
      sampleOriginAsns: [...origins].map((a) => `AS${a}`),
      samplePrefixes: [...prefixes],
      provenance,
      note: live ? null : (stream.lastError() ?? 'RIS Live was not connected, sampled pulses (if any) are replayed data.'),
    });
  } finally {
    stream.close();
  }
}
