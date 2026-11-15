// Public ghost loader. Floors use these two functions to find historical ghost events.
// Both never throw: a loader problem is an empty list or `null`.

import type { GhostManifest } from './cache/bundled';
import type { SnapshotFile } from './cache/snapshot';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';

let defaultContext: AdapterContext | undefined;

function contextOrDefault(ctx: AdapterContext | undefined): AdapterContext {
  return ctx ?? (defaultContext ??= createDefaultContext());
}

/** Every ghost event that has a valid `manifest.json` under `data/cache/ghosts/`. */
export async function listGhostEvents(ctx?: AdapterContext): Promise<readonly GhostManifest[]> {
  try {
    return await contextOrDefault(ctx).bundled.listGhostEvents();
  } catch {
    return [];
  }
}

/** The newest HISTORICAL_GHOST snapshot with this `name` listed by the event's manifest, or `null`. */
export async function findGhost(eventId: string, name: string, ctx?: AdapterContext): Promise<SnapshotFile | null> {
  try {
    return await contextOrDefault(ctx).bundled.findGhost(eventId, name);
  } catch {
    return null;
  }
}
