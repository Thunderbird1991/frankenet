// Core data-layer types. See .kiro/specs/data-layer/design.md section 5.

export type ProvenanceBadge = 'LIVE_STREAM' | 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';

export interface GhostEventRef {
  readonly id: string; // 'facebook-2021-10-04'
  readonly title: string;
  readonly occurredAt: string; // ISO 8601 UTC
}

export interface Provenance {
  readonly badge: ProvenanceBadge;
  readonly source: string; // URL or API name
  readonly capturedAt: string; // ISO 8601 UTC, ends with 'Z'
  readonly ghostEvent?: GhostEventRef; // present iff badge === 'HISTORICAL_GHOST'
  /** Plain-text qualifier the UI should show next to the badge, for example that a replay is a sample. */
  readonly note?: string;
}

export interface Telemetry<T> {
  readonly value: T;
  readonly provenance: Provenance;
}

export type AdapterErrorKind =
  | 'invalid-input'
  | 'timeout'
  | 'network'
  | 'http'
  | 'rate-limited'
  | 'parse'
  | 'schema'
  | 'not-configured'
  | 'unavailable';

export interface AdapterError {
  readonly kind: AdapterErrorKind;
  readonly message: string;
  readonly source?: string;
  readonly status?: number;
  readonly retryAfterSeconds?: number;
  readonly path?: string; // field path for 'schema' errors, e.g. 'data.validating_roas[0].origin'
  readonly aborted?: boolean;
  /** Parsed JSON body of a non-2xx response, when there was one. Untrusted, narrow before use. */
  readonly body?: unknown;
}

/** Who asked. 'user' means a person typed or clicked (possessed-utility-mode, Finale live search). */
export type Initiator = 'user' | 'floor';

/** Options every adapter function accepts. */
export interface CommonOptions {
  readonly initiator?: Initiator; // default 'floor'
  readonly preferLive?: boolean; // default: true when initiator === 'user', else false
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly ghostEvent?: string;
}

export type AttemptStep = 'fresh-cache' | 'live' | 'stale-cache' | 'bundled' | 'ghost';

export interface Attempt {
  readonly step: AttemptStep;
  /** `superseded`: a usable result that lost to a newer one (stale cache vs bundled). */
  readonly outcome: 'hit' | 'miss' | 'error' | 'skipped' | 'superseded';
  readonly error?: AdapterError;
}

export type TelemetryResult<T> =
  | { readonly ok: true; readonly telemetry: Telemetry<T>; readonly attempts: readonly Attempt[] }
  | { readonly ok: false; readonly error: AdapterError; readonly attempts: readonly Attempt[] };

/** For pure parsers and normalizers. */
export type Result<T, E = { code: string; message: string }> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export function err<E>(error: E): { readonly ok: false; readonly error: E } {
  return { ok: false, error };
}

export function adapterError(
  kind: AdapterErrorKind,
  message: string,
  extra?: Partial<Omit<AdapterError, 'kind' | 'message'>>,
): AdapterError {
  return { ...extra, kind, message };
}

/** ISO 8601 UTC string, always ending in 'Z'. Throws RangeError on an invalid Date. */
export function isoUtc(date: Date): string {
  return date.toISOString();
}
