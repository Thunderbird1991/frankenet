// Browser loader for bundled snapshots. Each JSON file under data/cache becomes its own lazy chunk,
// so nothing is downloaded until a snapshot is asked for.
//
// Files must follow the naming convention `<stamp>__<name>.json`: the loader picks candidates by the
// name in the file name, then checks the parsed snapshot's own name.

import { isSafeEventId, parseGhostManifest, pickNewest } from './bundled';
import type { BundledLoader, GhostManifest } from './bundled';
import { nameFromFileName, parseSnapshotFile } from './snapshot';
import type { SnapshotFile } from './snapshot';

export type SnapshotModules = Readonly<Record<string, () => Promise<unknown>>>;

// One dynamic import per file. `import: 'default'` returns the parsed JSON itself.
const globbed = (): SnapshotModules =>
  import.meta.glob('../../../data/cache/**/*.json', { import: 'default' }) as SnapshotModules;

const GHOST_MARK = '/ghosts/';

/** `ghosts/<eventId>/...` -> eventId, else null. */
function ghostEventOf(path: string): string | null {
  const i = path.indexOf(GHOST_MARK);
  if (i < 0) return null;
  const rest = path.slice(i + GHOST_MARK.length).split('/');
  return rest.length >= 2 && rest[0] !== undefined ? rest[0] : null;
}

async function load(modules: SnapshotModules, path: string): Promise<SnapshotFile | null> {
  const loader = modules[path];
  if (loader === undefined) return null;
  try {
    const r = parseSnapshotFile(await loader(), path);
    return r.ok ? r.value : null;
  } catch {
    return null;
  }
}

export function createViteBundledLoader(modules: SnapshotModules = globbed()): BundledLoader {
  const paths = Object.keys(modules);

  async function readManifest(eventId: string): Promise<GhostManifest | null> {
    if (!isSafeEventId(eventId)) return null;
    const path = paths.find((p) => p.endsWith(`${GHOST_MARK}${eventId}/manifest.json`));
    const loader = path === undefined ? undefined : modules[path];
    if (loader === undefined) return null;
    try {
      const r = parseGhostManifest(await loader());
      return r.ok && r.value.id === eventId ? r.value : null;
    } catch {
      return null;
    }
  }

  return {
    async find(name) {
      // Ghost event files are HISTORICAL_GHOST and are filtered out below by provenance.
      const candidates = paths.filter((p) => !p.endsWith('/manifest.json') && nameFromFileName(p) === name);
      const loaded = await Promise.all(candidates.map((p) => load(modules, p)));
      return pickNewest(loaded.filter((s): s is SnapshotFile => s !== null && s.name === name && s.provenance === 'CACHED_SNAPSHOT'));
    },

    async listGhostEvents() {
      const ids = new Set<string>();
      for (const p of paths) {
        if (!p.endsWith('/manifest.json')) continue;
        const id = ghostEventOf(p);
        if (id !== null) ids.add(id);
      }
      const manifests = await Promise.all([...ids].map(readManifest));
      return manifests.filter((m): m is GhostManifest => m !== null);
    },

    async findGhost(eventId, name) {
      const manifest = await readManifest(eventId);
      if (manifest === null || !manifest.snapshots.includes(name)) return null;
      const candidates = paths.filter(
        (p) => ghostEventOf(p) === eventId && !p.endsWith('/manifest.json') && nameFromFileName(p) === name,
      );
      const loaded = await Promise.all(candidates.map((p) => load(modules, p)));
      return pickNewest(loaded.filter((s): s is SnapshotFile => s !== null && s.name === name && s.provenance === 'HISTORICAL_GHOST'));
    },
  };
}
