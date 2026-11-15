import { describe, expect, it, vi } from 'vitest';
import { createViteBundledLoader } from '../bundled.vite';
import type { SnapshotModules } from '../bundled.vite';

const snap = (name: string, capturedAt: string, provenance = 'CACHED_SNAPSHOT') => ({
  name,
  source: 'mechanics-src',
  capturedAt,
  provenance,
  raw: { tag: capturedAt },
});
const P = '../../../data/cache';

describe('vite bundled loader (injected modules)', () => {
  it('newest wins and only candidates with the right file name are imported', async () => {
    const other = vi.fn(async () => snap('mechanics-other', '2026-05-01T00:00:00.000Z'));
    const modules: SnapshotModules = {
      [`${P}/a/2026-01-01T00-00-00Z__mechanics-x.json`]: async () => snap('mechanics-x', '2026-01-01T00:00:00.000Z'),
      [`${P}/a/2026-03-01T00-00-00Z__mechanics-x.json`]: async () => snap('mechanics-x', '2026-03-01T00:00:00.000Z'),
      [`${P}/a/2026-05-01T00-00-00Z__mechanics-other.json`]: other,
    };
    const s = await createViteBundledLoader(modules).find('mechanics-x');
    expect(s?.capturedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(other).not.toHaveBeenCalled();
  });

  it('skips malformed and throwing modules', async () => {
    const modules: SnapshotModules = {
      [`${P}/a/1__mechanics-x.json`]: async () => ({ nope: true }),
      [`${P}/a/2__mechanics-x.json`]: async () => {
        throw new Error('chunk failed');
      },
    };
    expect(await createViteBundledLoader(modules).find('mechanics-x')).toBeNull();
  });

  it('lists and finds ghosts through the manifest', async () => {
    const modules: SnapshotModules = {
      [`${P}/ghosts/mechanics-event/manifest.json`]: async () => ({
        id: 'mechanics-event',
        title: 'T',
        occurredAt: '2021-10-04T15:40:00.000Z',
        snapshots: ['mechanics-g'],
      }),
      [`${P}/ghosts/mechanics-event/1__mechanics-g.json`]: async () => snap('mechanics-g', '2026-01-01T00:00:00.000Z', 'HISTORICAL_GHOST'),
    };
    const loader = createViteBundledLoader(modules);
    expect((await loader.listGhostEvents()).map((m) => m.id)).toEqual(['mechanics-event']);
    expect((await loader.findGhost('mechanics-event', 'mechanics-g'))?.provenance).toBe('HISTORICAL_GHOST');
    expect(await loader.find('mechanics-g')).toBeNull();
    expect(await loader.findGhost('mechanics-event', 'mechanics-missing')).toBeNull();
  });

  it('the real glob builds without throwing on an empty cache', async () => {
    expect(await createViteBundledLoader().find('mechanics-none')).toBeNull();
  });
});
