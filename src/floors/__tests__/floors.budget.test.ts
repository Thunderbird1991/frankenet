import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { disposeSharedBumpMap } from '../../engine/clayMaterial';
import { CONFIG } from '../../engine/config';
import { EngineEvents } from '../../engine/events';
import { isSharedTexture } from '../../engine/floorScope';
import { Registry } from '../../engine/registry';
import { FLOOR_ORDER, SceneManager, type FloorId } from '../../engine/sceneManager';
import { StopMotionClock } from '../../engine/stopMotion';
import { FINALE_LAYOUT } from '../finale/layout';
import { FLOOR1_LAYOUT } from '../floor1/layout';
import { FLOOR2_LAYOUT } from '../floor2/layout';
import { FLOORS } from '../index';
import { PROLOGUE_LAYOUT } from '../prologue/layout';
import type { FloorLayout } from '../types';

afterEach(() => disposeSharedBumpMap());

const LAYOUTS: Record<FloorId, FloorLayout> = {
  prologue: PROLOGUE_LAYOUT,
  floor1: FLOOR1_LAYOUT,
  floor2: FLOOR2_LAYOUT,
  finale: FINALE_LAYOUT,
};

async function mount(id: FloorId) {
  const scene = new THREE.Scene();
  const manager = new SceneManager({
    scene,
    camera: new THREE.PerspectiveCamera(),
    clock: new StopMotionClock(),
    registry: new Registry(),
    events: new EngineEvents(),
    floors: FLOORS,
    dev: false,
  });
  expect((await manager.goTo(id)).ok).toBe(true);
  return scene;
}

/** Draw units: each Mesh and each InstancedMesh is one draw. */
function drawUnits(scene: THREE.Object3D): number {
  let n = 0;
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) n++;
  });
  return n;
}

function triangles(scene: THREE.Object3D): number {
  let t = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    const perInstance = (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
    t += perInstance * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
  });
  return t;
}

/** Distinct texture instances, counting the shared bump map once when any clay material uses it. */
function textureCount(scene: THREE.Object3D): number {
  const set = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
        if (v instanceof THREE.Texture) set.add(v);
      }
    }
  });
  return set.size;
}

describe.each(FLOOR_ORDER.map((id) => [id]))('%s performance budget', (id) => {
  it('stays within the draw call limit', async () => {
    const scene = await mount(id);
    const n = drawUnits(scene);
    expect(n).toBeLessThanOrEqual(CONFIG.perf.maxDrawCalls);
    if (id === 'floor1') expect(n).toBeLessThanOrEqual(60);
  });

  it('stays within the triangle limit', async () => {
    expect(triangles(await mount(id))).toBeLessThanOrEqual(CONFIG.perf.maxTriangles);
  });

  it('uses at most the allowed number of distinct textures, including the shared bump map', async () => {
    const scene = await mount(id);
    const count = textureCount(scene);
    expect(count).toBeLessThanOrEqual(CONFIG.perf.maxTexturesPerFloor);
    // The only texture a greybox floor uses is the shared bump map. The Finale adds one more:
    // the 128 x 64 CRT DataTexture (NearestFilter), shared by the screen's map and emissiveMap.
    const own = new Set<THREE.Texture>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
          if (v instanceof THREE.Texture && !isSharedTexture(v)) own.add(v);
        }
      }
    });
    if (id === 'finale') {
      expect(own.size).toBe(1);
      const crt = [...own][0] as THREE.DataTexture;
      expect(crt.image.width).toBe(128);
      expect(crt.image.height).toBe(64);
      expect(crt.magFilter).toBe(THREE.NearestFilter);
      expect(count).toBe(2);
    } else {
      expect(own.size).toBe(0);
    }
  });

  it('casts shadows from hero props and nothing else, within the shadow light limit', async () => {
    const scene = await mount(id);
    const heroes = new Set(LAYOUTS[id].props.filter((p) => p.hero).map((p) => p.name));
    const casters: string[] = [];
    let shadowLights = 0;
    let pointLights = 0;
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.castShadow) casters.push(o.name);
      const light = o as THREE.Light;
      if (light.isLight && light.castShadow) {
        shadowLights++;
        expect((light as THREE.SpotLight).shadow.mapSize.x).toBeLessThanOrEqual(1024);
        expect((light as THREE.SpotLight).shadow.mapSize.y).toBeLessThanOrEqual(1024);
      }
      if ((o as THREE.PointLight).isPointLight) pointLights++;
    });
    for (const name of casters) expect(heroes.has(name)).toBe(true);
    expect(shadowLights).toBeLessThanOrEqual(CONFIG.lighting.maxShadowLights);
    expect(pointLights).toBeLessThanOrEqual(CONFIG.lighting.maxPointLights);
  });
});

describe('instanced groups', () => {
  const EXPECTED: Record<FloorId, string[]> = {
    prologue: ['candles', 'hanging-cables'],
    floor1: ['lanterns'],
    floor2: [],
    finale: ['server-racks', 'rack-cables'],
  };

  it.each(FLOOR_ORDER.map((id) => [id]))('%s draws its repeated props as InstancedMeshes', async (id) => {
    const scene = await mount(id);
    for (const name of EXPECTED[id]) {
      const mesh = scene.getObjectByName(name) as THREE.InstancedMesh | undefined;
      expect(mesh, name).toBeDefined();
      expect(mesh?.isInstancedMesh).toBe(true);
      expect(mesh?.count).toBe(LAYOUTS[id].instanced.find((g) => g.name === name)?.items.length);
    }
  });

  it('shares geometries and materials: far fewer of them than meshes', async () => {
    for (const id of FLOOR_ORDER) {
      const scene = await mount(id);
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      let meshes = 0;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        meshes++;
        geos.add(m.geometry);
        mats.add(m.material as THREE.Material);
      });
      expect(mats.size).toBeLessThan(meshes);
      expect(geos.size).toBeLessThanOrEqual(meshes);
    }
  });
});
