// Reads the real bundled ghosts in data/cache with the Node loader. No network.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createNodeBundledLoader } from '../bundled.node';

const loader = createNodeBundledLoader(join(process.cwd(), 'data', 'cache'));

describe('real ghost: facebook-2021-10-04', () => {
  it('listGhostEvents returns the Facebook event', async () => {
    const events = await loader.listGhostEvents();
    const fb = events.find((e) => e.id === 'facebook-2021-10-04');
    expect(fb?.title).toBe('Facebook outage, 4 October 2021');
    expect(fb?.occurredAt).toBe('2021-10-04T15:39:00Z');
  });

  it('every snapshot the manifest lists exists as a HISTORICAL_GHOST with source and capturedAt', async () => {
    const fb = (await loader.listGhostEvents()).find((e) => e.id === 'facebook-2021-10-04');
    expect(fb?.snapshots.length).toBeGreaterThan(0);
    for (const name of fb?.snapshots ?? []) {
      const s = await loader.findGhost('facebook-2021-10-04', name);
      expect(s, name).not.toBeNull();
      expect(s?.provenance).toBe('HISTORICAL_GHOST');
      expect(s?.source).toMatch(/^https:\/\/stat\.ripe\.net\/data\//);
      expect(Number.isNaN(Date.parse(s?.capturedAt ?? ''))).toBe(false);
    }
  });
});
