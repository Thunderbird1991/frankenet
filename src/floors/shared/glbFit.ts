// Shared helpers for fitting loaded .glb models into a floor: turn, scale and place a model (`fitModel`), and swap its
// materials for clay (`clayify`). glTF convention: a model faces +Z.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';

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
