import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../../engine/config';
import { EngineEvents } from '../../engine/events';
import { Registry } from '../../engine/registry';
import { SceneManager, type FloorId } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { FLOORS } from '../index';
import { FLOOR1_LAYOUT } from '../floor1/layout';
import { FLOOR2_LAYOUT } from '../floor2/layout';
import { FINALE_LAYOUT } from '../finale/layout';
import { PROLOGUE_LAYOUT } from '../prologue/layout';
import { allColliders, circleOverlapsBox, zoneBounds } from '../shared/layoutColliders';
import type { FloorLayout } from '../types';

const R = CONFIG.player.radius;
const STEP = 0.1;

/** Grid flood fill from the spawn. Returns a reachable point inside the zone, or null. */
function reachableInZone(layout: FloorLayout, zoneName: string): { x: number; z: number } | null {
  const zone = layout.zones.find((z) => z.name === zoneName);
  if (!zone) return null;
  const zb = zoneBounds(zone);
  const cols = allColliders(layout);
  const blocked = (x: number, z: number) => cols.some((c) => circleOverlapsBox(x, z, R, c));

  const minX = Math.min(...cols.map((c) => c.minX)) - 1;
  const maxX = Math.max(...cols.map((c) => c.maxX)) + 1;
  const minZ = Math.min(...cols.map((c) => c.minZ)) - 1;
  const maxZ = Math.max(...cols.map((c) => c.maxZ)) + 1;
  const key = (i: number, j: number) => `${i},${j}`;
  const toX = (i: number) => minX + i * STEP;
  const toZ = (j: number) => minZ + j * STEP;
  const si = Math.round((layout.spawn.position[0] - minX) / STEP);
  const sj = Math.round((layout.spawn.position[2] - minZ) / STEP);

  const seen = new Set<string>([key(si, sj)]);
  const queue: Array<[number, number]> = [[si, sj]];
  while (queue.length > 0) {
    const [i, j] = queue.pop() as [number, number];
    const x = toX(i);
    const z = toZ(j);
    if (x >= zb.minX && x <= zb.maxX && z >= zb.minZ && z <= zb.maxZ) return { x, z };
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ni = i + di;
      const nj = j + dj;
      const k = key(ni, nj);
      if (seen.has(k)) continue;
      const nx = toX(ni);
      const nz = toZ(nj);
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
      if (blocked(nx, nz)) continue;
      seen.add(k);
      queue.push([ni, nj]);
    }
  }
  return null;
}

const EXITS: Array<{ id: FloorId; layout: FloorLayout; zone: string; next: FloorId }> = [
  { id: 'prologue', layout: PROLOGUE_LAYOUT, zone: 'crypt-door-zone', next: 'floor1' },
  { id: 'floor1', layout: FLOOR1_LAYOUT, zone: 'target-zone-b', next: 'floor2' },
  { id: 'floor2', layout: FLOOR2_LAYOUT, zone: 'finale-door-zone', next: 'finale' },
];

function build(events = new EngineEvents()) {
  const camera = new THREE.PerspectiveCamera();
  const precompile = vi.fn();
  const manager = new SceneManager({
    scene: new THREE.Scene(),
    camera,
    clock: new StopMotionClock(),
    registry: new Registry(),
    events,
    floors: FLOORS,
    dev: true,
    precompile,
  });
  return { manager, camera, events, precompile };
}

afterEach(() => vi.unstubAllGlobals());

describe('exit zones are reachable from the spawn', () => {
  it.each(EXITS)('$id: a point of $zone can be walked to', ({ layout, zone }) => {
    expect(reachableInZone(layout, zone)).not.toBeNull();
  });

  it('every Floor 1 target zone is reachable', () => {
    for (const c of ['a', 'b', 'c']) expect(reachableInZone(FLOOR1_LAYOUT, `target-zone-${c}`)).not.toBeNull();
  });
});

describe('full chain', () => {
  it('with ?unlock=1 the player walks Prologue, Floor 1, Floor 2, Finale in one run', async () => {
    vi.stubGlobal('location', { search: '?unlock=1' });
    const { manager, camera, precompile } = build();

    expect((await manager.goTo('prologue')).ok).toBe(true);
    const visited: Array<FloorId | null> = [manager.current];

    for (const step of EXITS) {
      expect(manager.current).toBe(step.id);
      const spot = reachableInZone(step.layout, step.zone);
      expect(spot).not.toBeNull();
      camera.position.set(spot!.x, CONFIG.player.eyeHeight, spot!.z);
      manager.update(); // the zone check fires trigger-enter, the unlocked door starts the transition
      await vi.waitUntil(() => manager.current === step.next && !manager.isTransitioning);
      visited.push(manager.current);
    }

    expect(visited).toEqual(['prologue', 'floor1', 'floor2', 'finale']);
    // The Finale has no exit door.
    expect(await manager.startExitTransition()).toBeNull();
    expect(manager.current).toBe('finale');
    // One shader precompile per mount.
    expect(precompile).toHaveBeenCalledTimes(4);
  });

  it('without the flag, the Prologue and Floor 2 doors stay locked and block the transition', async () => {
    vi.stubGlobal('location', { search: '' });
    for (const step of EXITS.filter((s) => s.id !== 'floor1')) {
      const { manager, camera } = build();
      await manager.goTo(step.id);
      const spot = reachableInZone(step.layout, step.zone)!;
      camera.position.set(spot.x, CONFIG.player.eyeHeight, spot.z);
      manager.update();
      expect(manager.isTransitioning).toBe(false);
      expect(manager.current).toBe(step.id);
    }
  });

  it('Floor 1 exit doors are unlocked without the flag', async () => {
    vi.stubGlobal('location', { search: '' });
    const { manager, camera } = build();
    await manager.goTo('floor1');
    const spot = reachableInZone(FLOOR1_LAYOUT, 'target-zone-a')!;
    camera.position.set(spot.x, CONFIG.player.eyeHeight, spot.z);
    manager.update();
    await vi.waitUntil(() => manager.current === 'floor2' && !manager.isTransitioning);
  });

  it('the finale layout has no exit zone', () => {
    expect(FINALE_LAYOUT.zones.some((z) => /door/.test(z.name))).toBe(false);
  });
});
