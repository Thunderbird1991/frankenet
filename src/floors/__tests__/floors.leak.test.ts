import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { disposeSharedBumpMap } from '../../engine/clayMaterial';
import { EngineEvents } from '../../engine/events';
import { isSharedTexture } from '../../engine/floorScope';
import { GlbLoader } from '../../engine/glbLoader';
import { Registry } from '../../engine/registry';
import { FLOOR_ORDER, SceneManager, type FloorId } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { FLOORS } from '../index';

afterEach(() => disposeSharedBumpMap());

/**
 * The prop the swap test replaces on each floor, through the engine's generic `glb.swap`. Null where the
 * floor's hero prop is fitted by its own anchored pipeline instead (the Finale's monster, lever, CRT,
 * pedestal and racks all stand on surface ray casts the generic box-fit swap cannot reproduce; see
 * `finale/index.ts`'s `upgradeFromModels`), so that floor is only checked for a clean goTo/dispose cycle.
 */
const HERO: Record<FloorId, string | null> = {
  prologue: 'heart-machine',
  floor1: 'packet-ghost',
  floor2: 'ouija-table',
  finale: null,
};

interface Found {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
}

/** Every geometry, material and texture reachable from the scene (the shared bump map excluded). */
function collect(scene: THREE.Object3D): Found {
  const found: Found = { geometries: new Set(), materials: new Set(), textures: new Set() };
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    found.geometries.add(mesh.geometry);
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      found.materials.add(m);
      for (const v of Object.values(m as unknown as Record<string, unknown>)) {
        if (v instanceof THREE.Texture && !isSharedTexture(v)) found.textures.add(v);
      }
    }
  });
  return found;
}

const sizes = (f: Found) => [f.geometries.size, f.materials.size, f.textures.size];

function rig() {
  const scene = new THREE.Scene();
  const registry = new Registry();
  const glb = new GlbLoader({
    fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }),
    makeParser: () => ({ parse: async () => ({ scene: new THREE.Group() }) }),
    warn: () => {},
    registry,
  });
  const manager = new SceneManager({
    scene,
    camera: new THREE.PerspectiveCamera(),
    clock: new StopMotionClock(),
    registry,
    events: new EngineEvents(),
    floors: FLOORS,
    glb,
    dev: false,
  });
  return { scene, registry, glb, manager };
}

/** Counts dispose events per resource. */
function watch(found: Found, into: Map<object, number>): void {
  for (const r of [...found.geometries, ...found.materials, ...found.textures]) {
    if (into.has(r)) continue;
    into.set(r, 0);
    r.addEventListener('dispose', () => into.set(r, (into.get(r) ?? 0) + 1));
  }
}

describe('real floors do not leak', () => {
  it.each(FLOOR_ORDER.map((id) => [id]))('%s: mount, dispose and mount again gives the same counts', async (id) => {
    const { scene, manager } = rig();
    await manager.goTo(id);
    const first = sizes(collect(scene));
    manager.disposeCurrent();
    expect(scene.children.length).toBe(0);
    await manager.goTo(id);
    expect(sizes(collect(scene))).toEqual(first);
    manager.disposeCurrent();
  });

  it('24 goTo calls over the four floors, with glb swaps, end with the counts of one fresh mount', async () => {
    const a = rig();
    const disposeCounts = new Map<object, number>();
    const modelResources = new Set<object>();

    const sequence: FloorId[] = Array.from({ length: 6 }, () => [...FLOOR_ORDER]).flat();
    expect(sequence.length).toBeGreaterThanOrEqual(20);

    for (const [i, id] of sequence.entries()) {
      expect((await a.manager.goTo(id)).ok).toBe(true);
      const before = collect(a.scene);
      watch(before, disposeCounts);

      const hero = HERO[id];
      if (i < sequence.length - 1 && hero) {
        // Swap in a model for the hero prop, as a dropped-in .glb would.
        const map = new THREE.Texture();
        const model = new THREE.Group();
        model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map })));
        expect(a.glb.swap(hero, model)).toBe(true);
        const after = collect(a.scene);
        watch(after, disposeCounts);
        for (const r of [...after.geometries, ...after.materials, ...after.textures]) {
          if (![...before.geometries, ...before.materials, ...before.textures].includes(r as never)) modelResources.add(r);
        }
      }
    }

    const last = sequence[sequence.length - 1] as FloorId;
    const fresh = rig();
    await fresh.manager.goTo(last);
    expect(sizes(collect(a.scene))).toEqual(sizes(collect(fresh.scene)));
    expect(a.scene.children.length).toBe(fresh.scene.children.length);
    expect(a.registry.counts()).toEqual(fresh.registry.counts());

    // Dispose the last floor: everything every floor created has been disposed.
    a.manager.disposeCurrent();
    expect(a.scene.children.length).toBe(0);
    expect(a.registry.counts()).toEqual({ colliders: 0, interactables: 0, zones: 0 });
    for (const [resource, n] of disposeCounts) {
      expect(n).toBeGreaterThanOrEqual(1);
      // Resources of swapped-in models are disposed exactly once.
      if (modelResources.has(resource)) expect(n).toBe(1);
    }
    expect(modelResources.size).toBeGreaterThan(0);
  });

  it('disposing twice is harmless for every floor', async () => {
    for (const id of FLOOR_ORDER) {
      const { scene, manager } = rig();
      await manager.goTo(id);
      manager.disposeCurrent();
      expect(() => manager.disposeCurrent()).not.toThrow();
      expect(scene.children.length).toBe(0);
    }
  });
});
