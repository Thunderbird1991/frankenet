// The fallback chain. See .kiro/specs/data-layer/design.md section 6.3.
//
// Order: fresh cache, live, stale cache and bundled (newest wins), ghost, unavailable.
// Every step is wrapped so an unexpected exception becomes an AdapterError and never reaches the caller.

import type { AdapterContext } from '../context';
import { withTimeout } from '../http/timeout';
import { adapterError } from '../types';
import type {
  AdapterError,
  Attempt,
  GhostEventRef,
  Initiator,
  Provenance,
  Result,
  Telemetry,
  TelemetryResult,
} from '../types';
import { isIsoUtc } from './snapshot';
import type { CacheEntry } from './localCache';

export interface ResolveSpec<T> {
  readonly adapterId: string;
  readonly queryKey: string;
  /** Name used to look the snapshot up in the bundled loader. */
  readonly snapshotName: string;
  readonly ghost?: { readonly eventId: string; readonly snapshotName: string };
  readonly freshTtlMs: number;
  /** URL or API name shown in provenance for live data. */
  readonly source: string;
  readonly fetchLive: (signal: AbortSignal) => Promise<Result<{ raw: unknown; receivedAt: string }, AdapterError>>;
  /**
   * Narrows an untrusted payload. It also rejects a payload that answers a different query,
   * since the cache and the loader match only by key and name.
   */
  readonly parse: (raw: unknown) => Result<T, AdapterError>;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  /** 'user' implies preferLive unless preferLive === false. */
  readonly initiator?: Initiator;
  readonly preferLive?: boolean;
}

interface Candidate<T> {
  readonly value: T;
  readonly source: string;
  readonly capturedAt: string;
  /** Index of this candidate's entry in `attempts`. */
  readonly attemptIndex: number;
}

function unexpected(e: unknown, kind: 'schema' | 'unavailable', where: string): AdapterError {
  const detail = e instanceof Error && e.message !== '' ? e.message : 'unknown error';
  return adapterError(kind, `Unexpected error in ${where}: ${detail}`);
}

function safeParse<T>(parse: (raw: unknown) => Result<T, AdapterError>, raw: unknown): Result<T, AdapterError> {
  try {
    return parse(raw);
  } catch (e) {
    return { ok: false, error: unexpected(e, 'schema', 'parse') };
  }
}

/** Clock skew tolerated when comparing a stored or claimed time with the local clock. */
const SKEW_MS = 60_000;

function futureError(what: string): AdapterError {
  return adapterError('schema', `${what} capturedAt is in the future, so it is not trusted`, { path: 'capturedAt' });
}

function telemetry<T>(value: T, provenance: Provenance): Telemetry<T> {
  return { value, provenance };
}

export async function resolveTelemetry<T>(spec: ResolveSpec<T>, ctx: AdapterContext): Promise<TelemetryResult<T>> {
  const attempts: Attempt[] = [];
  const done = (t: Telemetry<T>): TelemetryResult<T> => ({ ok: true, telemetry: t, attempts });
  const preferLive = spec.preferLive ?? spec.initiator === 'user';
  const startedAtMs = ctx.now().getTime();

  // The cache entry is read once and parsed once, and reused by the fresh and stale steps.
  let entry: CacheEntry | null = null;
  let entryRead = false;
  let entryParse: Result<T, AdapterError> | null = null;
  let entryError: AdapterError | null = null;

  const readEntry = (): void => {
    if (entryRead) return;
    entryRead = true;
    try {
      entry = ctx.cache.get(spec.adapterId, spec.queryKey);
    } catch (e) {
      entryError = unexpected(e, 'unavailable', 'cache read');
      return;
    }
    if (entry !== null) entryParse = safeParse(spec.parse, entry.raw);
  };

  // 1. Fresh cache
  if (preferLive) {
    attempts.push({ step: 'fresh-cache', outcome: 'skipped' });
  } else {
    readEntry();
    if (entryError !== null) {
      attempts.push({ step: 'fresh-cache', outcome: 'error', error: entryError });
    } else if (entry === null) {
      attempts.push({ step: 'fresh-cache', outcome: 'miss' });
    } else {
      const e: CacheEntry = entry;
      const age = ctx.now().getTime() - Date.parse(e.capturedAt);
      const fresh = age >= 0 && age < spec.freshTtlMs; // a capturedAt in the future is not trusted as fresh
      const parsed = entryParse as Result<T, AdapterError> | null;
      if (parsed !== null && !parsed.ok) {
        attempts.push({ step: 'fresh-cache', outcome: 'error', error: parsed.error });
      } else if (!fresh || parsed === null) {
        attempts.push({ step: 'fresh-cache', outcome: 'miss' });
      } else {
        attempts.push({ step: 'fresh-cache', outcome: 'hit' });
        return done(
          telemetry(parsed.value, { badge: 'CACHED_SNAPSHOT', source: e.source, capturedAt: e.capturedAt }),
        );
      }
    }
  }

  // 2. Live
  try {
    const wrapped = await withTimeout((signal) => spec.fetchLive(signal), spec.timeoutMs, spec.signal);
    const live = wrapped.ok ? wrapped.value : wrapped;
    if (!live.ok) {
      attempts.push({ step: 'live', outcome: 'error', error: live.error });
    } else {
      const parsed = safeParse(spec.parse, live.value.raw);
      if (!parsed.ok) {
        // A payload that fails parse is never cached.
        attempts.push({ step: 'live', outcome: 'error', error: parsed.error });
      } else {
        // LIVE_STREAM means "received during this call". An adapter-supplied time is trusted only
        // when it falls inside this call's window. Anything else (older, newer, unparseable) is
        // replaced by the local arrival time, so a live badge can never carry an old timestamp.
        const arrivedAt = ctx.now();
        const claimedMs = isIsoUtc(live.value.receivedAt) ? Date.parse(live.value.receivedAt) : Number.NaN;
        const inWindow = claimedMs >= startedAtMs - SKEW_MS && claimedMs <= arrivedAt.getTime() + SKEW_MS;
        const receivedAt = inWindow ? live.value.receivedAt : arrivedAt.toISOString();
        try {
          ctx.cache.set(spec.adapterId, spec.queryKey, { source: spec.source, capturedAt: receivedAt, raw: live.value.raw });
        } catch {
          // A failed cache write must not lose a good live result.
        }
        attempts.push({ step: 'live', outcome: 'hit' });
        return done(telemetry(parsed.value, { badge: 'LIVE_STREAM', source: spec.source, capturedAt: receivedAt }));
      }
    }
  } catch (e) {
    attempts.push({ step: 'live', outcome: 'error', error: unexpected(e, 'unavailable', 'live fetch') });
  }

  // 3. Stale cache and bundled snapshot: newest capturedAt wins.
  const candidates: Candidate<T>[] = [];

  readEntry();
  if (entryError !== null) {
    attempts.push({ step: 'stale-cache', outcome: 'error', error: entryError });
  } else if (entry === null) {
    attempts.push({ step: 'stale-cache', outcome: 'miss' });
  } else {
    const e: CacheEntry = entry;
    const parsed = entryParse as Result<T, AdapterError> | null;
    if (parsed !== null && parsed.ok && Date.parse(e.capturedAt) > ctx.now().getTime() + SKEW_MS) {
      attempts.push({ step: 'stale-cache', outcome: 'error', error: futureError('Cache entry') });
    } else if (parsed !== null && parsed.ok) {
      candidates.push({ value: parsed.value, source: e.source, capturedAt: e.capturedAt, attemptIndex: attempts.length });
      attempts.push({ step: 'stale-cache', outcome: 'hit' });
    } else {
      attempts.push({
        step: 'stale-cache',
        outcome: 'error',
        error: parsed !== null && !parsed.ok ? parsed.error : adapterError('schema', 'Cache entry could not be parsed'),
      });
    }
  }

  try {
    const snap = await ctx.bundled.find(spec.snapshotName);
    if (snap === null) {
      attempts.push({ step: 'bundled', outcome: 'miss' });
    } else {
      const parsed = safeParse(spec.parse, snap.raw);
      if (snap.provenance !== 'CACHED_SNAPSHOT') {
        attempts.push({
          step: 'bundled',
          outcome: 'error',
          error: adapterError('schema', `Bundled snapshot has provenance ${String(snap.provenance)}, expected CACHED_SNAPSHOT`),
        });
      } else if (!isIsoUtc(snap.capturedAt)) {
        attempts.push({ step: 'bundled', outcome: 'error', error: adapterError('schema', 'Bundled snapshot capturedAt is not ISO 8601 UTC', { path: 'capturedAt' }) });
      } else if (parsed.ok && Date.parse(snap.capturedAt) > ctx.now().getTime() + SKEW_MS) {
        attempts.push({ step: 'bundled', outcome: 'error', error: futureError('Bundled snapshot') });
      } else if (parsed.ok) {
        candidates.push({ value: parsed.value, source: snap.source, capturedAt: snap.capturedAt, attemptIndex: attempts.length });
        attempts.push({ step: 'bundled', outcome: 'hit' });
      } else {
        attempts.push({ step: 'bundled', outcome: 'error', error: parsed.error });
      }
    }
  } catch (e) {
    attempts.push({ step: 'bundled', outcome: 'error', error: unexpected(e, 'unavailable', 'bundled loader') });
  }

  let best: Candidate<T> | null = null;
  for (const c of candidates) {
    if (best === null || Date.parse(c.capturedAt) > Date.parse(best.capturedAt)) best = c;
  }
  if (best !== null) {
    // The loser stays visible in `attempts` as superseded, so the list shows which source was used.
    for (const c of candidates) {
      if (c !== best) {
        const a = attempts[c.attemptIndex] as Attempt;
        attempts[c.attemptIndex] = { ...a, outcome: 'superseded' };
      }
    }
    // The original capturedAt is kept. It is never replaced by the read time.
    return done(telemetry(best.value, { badge: 'CACHED_SNAPSHOT', source: best.source, capturedAt: best.capturedAt }));
  }

  // 4. Ghost
  if (spec.ghost !== undefined) {
    const { eventId, snapshotName } = spec.ghost;
    try {
      const snap = await ctx.bundled.findGhost(eventId, snapshotName);
      if (snap === null) {
        attempts.push({ step: 'ghost', outcome: 'miss' });
      } else {
        const manifests = await ctx.bundled.listGhostEvents();
        const manifest = manifests.find((m) => m.id === eventId);
        const parsed = safeParse(spec.parse, snap.raw);
        if (manifest === undefined) {
          attempts.push({
            step: 'ghost',
            outcome: 'error',
            error: adapterError('unavailable', `No manifest for ghost event ${eventId}`),
          });
        } else if (snap.provenance !== 'HISTORICAL_GHOST') {
          attempts.push({
            step: 'ghost',
            outcome: 'error',
            error: adapterError('schema', `Ghost snapshot has provenance ${String(snap.provenance)}, expected HISTORICAL_GHOST`),
          });
        } else if (!isIsoUtc(snap.capturedAt)) {
          attempts.push({ step: 'ghost', outcome: 'error', error: adapterError('schema', 'Ghost snapshot capturedAt is not ISO 8601 UTC', { path: 'capturedAt' }) });
        } else if (!parsed.ok) {
          attempts.push({ step: 'ghost', outcome: 'error', error: parsed.error });
        } else {
          const ghostEvent: GhostEventRef = { id: manifest.id, title: manifest.title, occurredAt: manifest.occurredAt };
          attempts.push({ step: 'ghost', outcome: 'hit' });
          return done(
            telemetry(parsed.value, {
              badge: 'HISTORICAL_GHOST',
              source: snap.source,
              capturedAt: snap.capturedAt,
              ghostEvent,
            }),
          );
        }
      }
    } catch (e) {
      attempts.push({ step: 'ghost', outcome: 'error', error: unexpected(e, 'unavailable', 'ghost loader') });
    }
  }

  // 5. Nothing worked. The per-step errors are in `attempts`.
  return {
    ok: false,
    error: adapterError('unavailable', `No live, cached or bundled data available for ${spec.adapterId}`, {
      source: spec.source,
    }),
    attempts,
  };
}
