// Optional .glb art for the Finale. If `public/assets/models/<file>` exists, the floor loads it with GLTFLoader and
// uses it instead of the procedural clay model. If the file is missing, the procedural model stays. No .glb files
// exist yet, so nothing here runs a request in tests (no `location`) and the procedural models work on their own.
//
// glTF convention: a model faces +Z. `fitModel` turns it to face the player, scales it uniformly to fit inside the
// box of the existing collider or interactable, and stands it on the floor.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';

export type { ModelSource };

export const FINALE_MODEL_DIR = '/assets/models/';

export type FinaleModelKey = 'leverMachine' | 'serverRack' | 'crtMonitor' | 'grimoirePedestal';

export const FINALE_MODEL_FILES: Readonly<Record<FinaleModelKey, string>> = Object.freeze({
  leverMachine: 'finale-lever-machine.glb',
  serverRack: 'finale-server-rack.glb',
  crtMonitor: 'finale-crt-monitor.glb',
  grimoirePedestal: 'finale-grimoire-pedestal.glb',
});

/** The browser source for the Finale's folder, or null outside a browser. */
export function createFinaleModelSource(): ModelSource | null {
  return createBrowserModelSource(FINALE_MODEL_DIR);
}

/** Where a model must stand: footprint centre, floor height, the box it must fit in, and the way it must face. */
export interface FitTarget {
  readonly x: number;
  readonly z: number;
  readonly bottomY: number;
  /** Box the model must fit inside (the collider or interactable size). */
  readonly size: readonly [number, number, number];
  /** Horizontal direction the front must face, as [x, z]. [0, 1] faces +Z. */
  readonly facing: readonly [number, number];
}

/** Yaw that turns a glTF front (+Z) to the given horizontal direction. */
export function yawFor(facing: readonly [number, number]): number {
  return Math.atan2(facing[0], facing[1]);
}

/** Turns, scales and places `model` (which must have no parent). Returns the uniform scale used. */
export function fitModel(model: THREE.Object3D, t: FitTarget): number {
  model.scale.setScalar(1);
  model.position.set(0, 0, 0);
  model.rotation.set(0, yawFor(t.facing), 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const ratios = [t.size[0] / size.x, t.size[1] / size.y, t.size[2] / size.z].filter((r) => Number.isFinite(r) && r > 0);
  const scale = ratios.length > 0 ? Math.min(...ratios) : 1;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(model);
  const centre = fitted.getCenter(new THREE.Vector3());
  model.position.set(t.x - centre.x, t.bottomY - fitted.min.y, t.z - centre.z);
  model.updateMatrixWorld(true);
  return scale;
}

/** Replaces every material of a loaded model with a clay material that keeps its base colour map, and tracks the rest. */
export function clayify(root: THREE.Object3D, ctx: Pick<FloorContext, 'clay' | 'scope'>, castShadow: boolean): void {
  const done = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    ctx.scope.geometry(mesh.geometry);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    const swap = (old: THREE.Material): THREE.Material => {
      let clay = done.get(old);
      if (!clay) {
        const o2 = old as THREE.MeshStandardMaterial;
        const map = o2.map ?? null;
        if (map) ctx.scope.texture(map);
        clay = ctx.clay({ map, color: map ? 0xffffff : (o2.color ?? 0xffffff) });
        old.dispose(); // the old material only: its map now belongs to the clay material
        done.set(old, clay);
      }
      return clay;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

export interface RackPlacement {
  x: number;
  z: number;
  /** Extra yaw on top of facing +X. 0 for the west wall, PI for the east wall. */
  yaw: number;
}

/**
 * Draws one loaded rack model many times: ONE InstancedMesh per mesh inside the model, all sharing its geometry and
 * material. The model is fitted once (facing +X, inside `size`, standing on the floor), then placed per rack.
 * Returns the new objects, already added to the floor scope.
 */
export function instanceModel(
  model: THREE.Object3D,
  placements: readonly RackPlacement[],
  size: readonly [number, number, number],
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
): THREE.InstancedMesh[] {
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
  return out;
}
