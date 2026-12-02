// Optional .glb art for the Finale. If `public/assets/models/<file>` exists, the floor loads it with GLTFLoader and
// uses it instead of the procedural clay model. If the file is missing or broken, the procedural model stays, with no
// message. Nothing here runs a request in tests (no `location`) and the procedural models work on their own.
//
// glTF convention: a model faces +Z. `fitModel` turns it to face the player, scales it uniformly to fit inside the
// box of the existing collider or interactable, and stands it on the floor.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';
import { clayify, fitModel } from '../shared/glbFit';

export type { ModelSource };

export const FINALE_MODEL_DIR = '/assets/models/';

export type FinaleModelKey = 'leverMachine' | 'serverRack' | 'crtMonitor' | 'grimoirePedestal' | 'monster' | 'operatingTable' | 'candle';

export const FINALE_MODEL_FILES: Readonly<Record<FinaleModelKey, string>> = Object.freeze({
  leverMachine: 'finale-lever-machine.glb',
  serverRack: 'finale-server-rack.glb',
  crtMonitor: 'finale-crt-monitor.glb',
  grimoirePedestal: 'finale-grimoire-pedestal.glb',
  monster: 'finale-monster.glb',
  operatingTable: 'finale-operating-table.glb',
  candle: 'shared-candle.glb',
});

/** The browser source for the Finale's folder, or null outside a browser. */
export function createFinaleModelSource(): ModelSource | null {
  return createBrowserModelSource(FINALE_MODEL_DIR);
}

export interface RackPlacement {
  x: number;
  z: number;
  /** Extra yaw on top of facing +X. 0 for the west wall, PI for the east wall. */
  yaw: number;
}

/**
 * Triangles per rack copy. The baked file has about 6k, and the Finale draws ten copies, so each copy is cut to this at
 * load (see `simplifyModel`). Ten copies at this size are about 30k triangles.
 */
export const RACK_MODEL_TRIANGLES = 3000;

/**
 * Draws one loaded rack model many times: ONE InstancedMesh per mesh inside the model, all sharing its geometry and
 * material. The model is fitted once (facing +X, inside `size`, standing on the floor), then placed per rack.
 * Returns the new objects and the fitted model, which keeps its world matrix, so a caller can find real surface points
 * on it (the LED panel) with `surfaceHit`.
 */
export function instanceModel(
  model: THREE.Object3D,
  placements: readonly RackPlacement[],
  size: readonly [number, number, number],
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
): { meshes: THREE.InstancedMesh[]; fitted: THREE.Object3D } {
  clayify(model, ctx, false);
  fitModel(model, { x: 0, z: 0, bottomY: 0, size, facing: [1, 0] });
  const out: THREE.InstancedMesh[] = [];
  const place = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = `finale-server-rack-${out.length + 1}`;
    placements.forEach((p, i) => {
      place.makeRotationY(p.yaw).setPosition(p.x, 0, p.z);
      m.multiplyMatrices(place, mesh.matrixWorld);
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    ctx.scope.object(inst);
    out.push(inst);
  });
  return { meshes: out, fitted: model };
}

/** Where a candle stands: the middle of the dish, and the height of the dish's top. */
export interface CandlePlacement {
  x: number;
  y: number;
  z: number;
}

/**
 * Draws one loaded candle model on every stand: ONE InstancedMesh per mesh inside the model. Each candle is `height`
 * tall (the model is about as wide as it is tall) and rests on `y`. Yaw varies a little from candle to candle, from the
 * stand index, so the copies do not look stamped. Returns the new objects, already in the floor scope.
 */
export function instanceCandles(
  model: THREE.Object3D,
  placements: readonly CandlePlacement[],
  height: number,
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
  name: string,
): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  fitModel(model, { x: 0, z: 0, bottomY: 0, size: [height, height, height], facing: [0, 1] });
  const out: THREE.InstancedMesh[] = [];
  const at = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = out.length === 0 ? name : `${name}-${out.length + 1}`;
    placements.forEach((p, i) => {
      at.makeRotationY(i * 2.1).setPosition(p.x, p.y, p.z);
      m.multiplyMatrices(at, mesh.matrixWorld);
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    ctx.scope.object(inst);
    out.push(inst);
  });
  return out;
}
