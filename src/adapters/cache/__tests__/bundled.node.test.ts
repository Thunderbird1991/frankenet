import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeBundledLoader } from '../bundled.node';
import { parseGhostManifest } from '../bundled';

let root: string;

function snap(name: string, capturedAt: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ name, source: 'mechanics-src', capturedAt, provenance: 'CACHED_SNAPSHOT', raw: { tag: capturedAt }, ...extra });
}
function put(rel: string, text: string): void {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'frankenet-bundled-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('node bundled loader: find', () => {
  it('newest capturedAt wins across folders', async () => {
    put('a/1.json', snap('mechanics-x', '2026-01-01T00:00:00.000Z'));
    put('b/2.json', snap('mechanics-x', '2026-03-01T00:00:00.000Z'));
    put('c/3.json', snap('mechanics-x', '2026-02-01T00:00:00.000Z'));
    const s = await createNodeBundledLoader(root).find('mechanics-x');
    expect(s?.capturedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('skips a malformed file and still finds a good one', async () => {
    put('a/bad.json', '{ not json');
    put('a/worse.json', JSON.stringify({ name: 'mechanics-x' }));
    put('a/good.json', snap('mechanics-x', '2026-01-01T00:00:00.000Z'));
    expect((await createNodeBundledLoader(root).find('mechanics-x'))?.capturedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('only malformed files is a miss', async () => {
    put('a/bad.json', 'nope');
    expect(await createNodeBundledLoader(root).find('mechanics-x')).toBeNull();
  });

  it('a missing folder is a miss', async () => {
    const loader = createNodeBundledLoader(join(root, 'does-not-exist'));
    expect(await loader.find('mechanics-x')).toBeNull();
    expect(await loader.listGhostEvents()).toEqual([]);
    expect(await loader.findGhost('mechanics-event', 'mechanics-x')).toBeNull();
  });

  it('never returns a different name', async () => {
    put('a/1.json', snap('mechanics-other', '2026-01-01T00:00:00.000Z'));
    expect(await createNodeBundledLoader(root).find('mechanics-x')).toBeNull();
  });

  it('takes the name from the file name when the file has none (capture-ghosts shape)', async () => {
    put(
      'ghosts/nightly/2026-11-15T12-00-00-000Z__mechanics-nightly.json',
      JSON.stringify({ source: 's', capturedAt: '2026-11-15T12:00:00.000Z', provenance: 'CACHED_SNAPSHOT', raw: {} }),
    );
    expect((await createNodeBundledLoader(root).find('mechanics-nightly'))?.name).toBe('mechanics-nightly');
  });

  it('does not return ghost-event snapshots from find', async () => {
    put('ghosts/mechanics-event/1.json', snap('mechanics-x', '2026-01-01T00:00:00.000Z', { provenance: 'HISTORICAL_GHOST' }));
    expect(await createNodeBundledLoader(root).find('mechanics-x')).toBeNull();
  });
});

describe('node bundled loader: ghosts', () => {
  const manifest = {
    id: 'mechanics-event',
    title: 'Mechanics event',
    occurredAt: '2021-10-04T15:40:00.000Z',
    snapshots: ['mechanics-ghost-a'],
  };

  it('lists events from manifests', async () => {
    put('ghosts/mechanics-event/manifest.json', JSON.stringify(manifest));
    put('ghosts/nightly/ignored.json', '{}');
    expect(await createNodeBundledLoader(root).listGhostEvents()).toEqual([manifest]);
  });

  it('skips a manifest whose id differs from its folder or is malformed', async () => {
    put('ghosts/folder-a/manifest.json', JSON.stringify({ ...manifest, id: 'other' }));
    put('ghosts/folder-b/manifest.json', '{ broken');
    expect(await createNodeBundledLoader(root).listGhostEvents()).toEqual([]);
  });

  it('findGhost returns the newest listed ghost snapshot', async () => {
    put('ghosts/mechanics-event/manifest.json', JSON.stringify(manifest));
    put('ghosts/mechanics-event/1.json', snap('mechanics-ghost-a', '2026-01-01T00:00:00.000Z', { provenance: 'HISTORICAL_GHOST' }));
    put('ghosts/mechanics-event/2.json', snap('mechanics-ghost-a', '2026-02-01T00:00:00.000Z', { provenance: 'HISTORICAL_GHOST' }));
    const g = await createNodeBundledLoader(root).findGhost('mechanics-event', 'mechanics-ghost-a');
    expect(g?.capturedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(g?.provenance).toBe('HISTORICAL_GHOST');
  });

  it('findGhost ignores names the manifest does not list and unsafe ids', async () => {
    put('ghosts/mechanics-event/manifest.json', JSON.stringify(manifest));
    put('ghosts/mechanics-event/1.json', snap('mechanics-unlisted', '2026-01-01T00:00:00.000Z', { provenance: 'HISTORICAL_GHOST' }));
    const loader = createNodeBundledLoader(root);
    expect(await loader.findGhost('mechanics-event', 'mechanics-unlisted')).toBeNull();
    expect(await loader.findGhost('../mechanics-event', 'mechanics-ghost-a')).toBeNull();
  });
});

describe('parseGhostManifest', () => {
  it('rejects bad shapes', () => {
    expect(parseGhostManifest(null).ok).toBe(false);
    expect(parseGhostManifest({ id: 'a', title: 't', occurredAt: 'x', snapshots: [] }).ok).toBe(false);
    expect(parseGhostManifest({ id: 'a', title: 't', occurredAt: '2021-10-04T15:40:00Z', snapshots: [1] }).ok).toBe(false);
    expect(parseGhostManifest({ id: '../a', title: 't', occurredAt: '2021-10-04T15:40:00Z', snapshots: [] }).ok).toBe(false);
  });
});
