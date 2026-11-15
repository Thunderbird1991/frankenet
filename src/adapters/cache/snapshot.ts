// Snapshot file schema and key helpers. See .kiro/specs/data-layer/design.md section 6.2.

import { err, ok } from '../types';
import type { Result } from '../types';

export interface SnapshotFile {
  readonly name: string; // adapter-defined, e.g. 'ripestat-rpki-AS13335'
  readonly source: string; // exact URL requested
  readonly capturedAt: string; // ISO 8601 UTC
  readonly provenance: 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';
  readonly raw: unknown; // untouched upstream body
  readonly schemaVersion?: 1;
  readonly httpStatus?: number;
}

export interface SnapshotParseError {
  readonly code: 'not-object' | 'name' | 'source' | 'captured-at' | 'provenance' | 'raw' | 'schema-version' | 'http-status';
  readonly message: string;
}

export const CACHE_KEY_PREFIX = 'frankenet:v1:';

/** localStorage key: `frankenet:v1:<adapterId>:<queryKey>`. */
export function snapshotKey(adapterId: string, queryKey: string): string {
  return `${CACHE_KEY_PREFIX}${adapterId}:${queryKey}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** True for an ISO 8601 UTC timestamp ending in 'Z' that Date can read. */
export function isIsoUtc(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.\-]+Z$/.test(v) && !Number.isNaN(Date.parse(v));
}

/** Name from `<stamp>__<name>.json`: the part after the first `__`, without the extension. */
export function nameFromFileName(fileName: string): string | null {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
  const i = base.indexOf('__');
  if (i < 0) return null;
  const name = base.slice(i + 2);
  return name === '' ? null : name;
}

/**
 * Parses an untrusted snapshot. Accepts the shape written by scripts/capture-ghosts.mjs, which has
 * no `name`: then the name comes from `fileName` (the part after `__`).
 */
export function parseSnapshotFile(input: unknown, fileName?: string): Result<SnapshotFile, SnapshotParseError> {
  if (!isRecord(input)) return err({ code: 'not-object', message: 'Snapshot is not an object' });

  let name: string | null = null;
  if (typeof input['name'] === 'string' && input['name'] !== '') name = input['name'];
  else if (input['name'] === undefined && fileName !== undefined) name = nameFromFileName(fileName);
  if (name === null) return err({ code: 'name', message: 'Snapshot has no usable name' });

  const source = input['source'];
  if (typeof source !== 'string' || source === '') return err({ code: 'source', message: 'Snapshot source missing' });

  const capturedAt = input['capturedAt'];
  if (!isIsoUtc(capturedAt)) return err({ code: 'captured-at', message: 'capturedAt missing or not ISO 8601 UTC' });

  const provenance = input['provenance'];
  if (provenance !== 'CACHED_SNAPSHOT' && provenance !== 'HISTORICAL_GHOST') {
    return err({ code: 'provenance', message: 'provenance must be CACHED_SNAPSHOT or HISTORICAL_GHOST' });
  }

  if (!('raw' in input)) return err({ code: 'raw', message: 'Snapshot has no raw body' });

  const schemaVersion = input['schemaVersion'];
  if (schemaVersion !== undefined && schemaVersion !== 1) {
    return err({ code: 'schema-version', message: 'Unsupported schemaVersion' });
  }
  const httpStatus = input['httpStatus'];
  if (httpStatus !== undefined && (typeof httpStatus !== 'number' || !Number.isInteger(httpStatus))) {
    return err({ code: 'http-status', message: 'httpStatus must be an integer' });
  }

  return ok({
    name,
    source,
    capturedAt,
    provenance,
    raw: input['raw'],
    ...(schemaVersion === 1 ? { schemaVersion: 1 as const } : {}),
    ...(typeof httpStatus === 'number' ? { httpStatus } : {}),
  });
}
