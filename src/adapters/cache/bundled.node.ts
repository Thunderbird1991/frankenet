// Node loader for bundled snapshots (scripts, tests, MCP server). Not imported by browser code.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeEventId, parseGhostManifest, pickNewest } from './bundled';
import type { BundledLoader, GhostManifest } from './bundled';
import { parseSnapshotFile } from './snapshot';
import type { SnapshotFile } from './snapshot';

const DEFAULT_ROOT = join('data', 'cache');

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

async function readSnapshot(path: string): Promise<SnapshotFile | null> {
  const json = await readJson(path);
  if (json === undefined) return null;
  const r = parseSnapshotFile(json, path);
  return r.ok ? r.value : null;
}

/** All `.json` files under `dir`, recursively. A missing folder is an empty list. */
async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile() && e.name.endsWith('.json')) out.push(p);
  }
  return out;
}

export function createNodeBundledLoader(root: string = DEFAULT_ROOT): BundledLoader {
  const ghostsDir = join(root, 'ghosts');

  async function readManifest(eventId: string): Promise<GhostManifest | null> {
    if (!isSafeEventId(eventId)) return null;
    const json = await readJson(join(ghostsDir, eventId, 'manifest.json'));
    if (json === undefined) return null;
    const r = parseGhostManifest(json);
    // The folder name is the identity. A manifest that says otherwise is rejected.
    return r.ok && r.value.id === eventId ? r.value : null;
  }

  return {
    async find(name) {
      const files = await walk(root);
      const found: SnapshotFile[] = [];
      for (const p of files) {
        if (p.endsWith('manifest.json')) continue;
        const s = await readSnapshot(p);
        if (s !== null && s.name === name && s.provenance === 'CACHED_SNAPSHOT') found.push(s);
      }
      return pickNewest(found);
    },

    async listGhostEvents() {
      let entries;
      try {
        entries = await readdir(ghostsDir, { withFileTypes: true });
      } catch {
        return [];
      }
      const out: GhostManifest[] = [];
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const m = await readManifest(e.name);
        if (m !== null) out.push(m);
      }
      return out;
    },

    async findGhost(eventId, name) {
      const manifest = await readManifest(eventId);
      if (manifest === null || !manifest.snapshots.includes(name)) return null;
      const files = await walk(join(ghostsDir, eventId));
      const found: SnapshotFile[] = [];
      for (const p of files) {
        if (p.endsWith('manifest.json')) continue;
        const s = await readSnapshot(p);
        if (s !== null && s.name === name && s.provenance === 'HISTORICAL_GHOST') found.push(s);
      }
      return pickNewest(found);
    },
  };
}
