// Bundled snapshot loader interface and ghost manifest parser.
// See .kiro/specs/data-layer/design.md section 6.2.

import { err, ok } from '../types';
import type { GhostEventRef, Result } from '../types';
import { isIsoUtc } from './snapshot';
import type { SnapshotFile } from './snapshot';

export interface GhostManifest extends GhostEventRef {
  /** Snapshot names (not file names) that belong to this event. */
  readonly snapshots: readonly string[];
}

export interface BundledLoader {
  /** Newest `capturedAt` wins among CACHED_SNAPSHOT files with this name. Any problem is `null`. */
  find(name: string): Promise<SnapshotFile | null>;
  listGhostEvents(): Promise<readonly GhostManifest[]>;
  /** Newest HISTORICAL_GHOST snapshot `name` that the event's manifest lists, else `null`. */
  findGhost(eventId: string, name: string): Promise<SnapshotFile | null>;
}

export interface ManifestParseError {
  readonly code: 'not-object' | 'id' | 'title' | 'occurred-at' | 'snapshots';
  readonly message: string;
}

/** Ghost event ids are folder names. Restricting them blocks path traversal. */
export function isSafeEventId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && !id.includes('..');
}

export function parseGhostManifest(input: unknown): Result<GhostManifest, ManifestParseError> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return err({ code: 'not-object', message: 'Manifest is not an object' });
  }
  const o = input as Record<string, unknown>;
  const id = o['id'];
  if (typeof id !== 'string' || !isSafeEventId(id)) return err({ code: 'id', message: 'Manifest id missing or unsafe' });
  const title = o['title'];
  if (typeof title !== 'string' || title === '') return err({ code: 'title', message: 'Manifest title missing' });
  const occurredAt = o['occurredAt'];
  if (!isIsoUtc(occurredAt)) return err({ code: 'occurred-at', message: 'occurredAt missing or not ISO 8601 UTC' });
  const snapshots = o['snapshots'];
  if (!Array.isArray(snapshots) || !snapshots.every((s): s is string => typeof s === 'string' && s !== '')) {
    return err({ code: 'snapshots', message: 'snapshots must be an array of names' });
  }
  return ok({ id, title, occurredAt, snapshots });
}

/** Newest `capturedAt` first. Ties keep the earlier element. */
export function pickNewest(files: readonly SnapshotFile[]): SnapshotFile | null {
  let best: SnapshotFile | null = null;
  for (const f of files) {
    if (best === null || Date.parse(f.capturedAt) > Date.parse(best.capturedAt)) best = f;
  }
  return best;
}
