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

/**
 * Turns, scales and places `model` (which must have no parent) with a scale you choose, for models that must not be fitted
 * by a box (a monitor that is deeper than its collider, a monster that must lie on a table). `scale` is uniform or per axis
 * and is applied in the model's own frame, before the yaw. The footprint centre goes to (x, z) and the bottom to `bottomY`.
 */
export function placeModel(
  model: THREE.Object3D,
  t: { x: number; z: number; bottomY: number; scale: number | readonly [number, number, number]; yaw: number },
): void {
  if (typeof t.scale === 'number') model.scale.setScalar(t.scale);
  else model.scale.set(t.scale[0], t.scale[1], t.scale[2]);
  model.position.set(0, 0, 0);
  model.rotation.set(0, t.yaw, 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const centre = box.getCenter(new THREE.Vector3());
  model.position.set(t.x - centre.x, t.bottomY - box.min.y, t.z - centre.z);
  model.updateMatrixWorld(true);
}

/**
 * Bakes every mesh of a loaded model into ONE new float geometry, in the model's own frame, scaled by `scale` per axis
 * and centred on its bounding box. Needed for a prop whose mesh already exists and moves (a door that sinks, a ghost that
 * bobs): the existing mesh keeps its collider, interactable and animation and only takes the new geometry. The loaded
 * files are quantised (int16 positions), which `applyMatrix4` cannot write back, so the result is copied to floats.
 * Also returns the first clay material of the model, which carries its base colour map. Null when the model has no mesh.
 */
export function bakeModel(
  model: THREE.Object3D,
  scale: readonly [number, number, number],
): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
  model.updateMatrixWorld(true);
  const parts: Array<{ mesh: THREE.Mesh; geometry: THREE.BufferGeometry }> = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) parts.push({ mesh, geometry: mesh.geometry });
  });
  const first = parts[0];
  if (!first) return null;
  const toWorld = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const box = new THREE.Box3();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const { mesh, geometry } of parts) {
    toWorld.copy(mesh.matrixWorld);
    normalMatrix.getNormalMatrix(toWorld);
    const pos = geometry.getAttribute('position');
    const nor = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    const base = positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(toWorld);
      box.expandByPoint(point);
      positions.push(point.x, point.y, point.z);
      if (nor) {
        point.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
        normals.push(point.x, point.y, point.z);
      }
      if (uv) uvs.push(uv.getX(i), uv.getY(i));
    }
    const idx = geometry.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
    else for (let i = 0; i < pos.count; i++) index.push(base + i);
  }
  const centre = box.getCenter(new THREE.Vector3());
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = ((positions[i] as number) - centre.x) * scale[0];
    positions[i + 1] = ((positions[i + 1] as number) - centre.y) * scale[1];
    positions[i + 2] = ((positions[i + 2] as number) - centre.z) * scale[2];
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (normals.length > 0) out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (uvs.length > 0) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(index);
  if (normals.length === 0) out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  const material = Array.isArray(first.mesh.material) ? (first.mesh.material[0] as THREE.Material) : first.mesh.material;
  return { geometry: out, material };
}

const raycaster = new THREE.Raycaster();

/**
 * Where a ray from `origin` along `direction` first meets the model, in world space, or null. The model and its parents
 * need up to date world matrices. Used to put code built moving parts (a lever arm, a chart, LEDs, eyes) on the real
 * surface of a loaded model, so they never float in front of it or sink into it.
 */
export function surfaceHit(model: THREE.Object3D, origin: THREE.Vector3, direction: THREE.Vector3): THREE.Vector3 | null {
  raycaster.set(origin, direction.clone().normalize());
  raycaster.near = 0;
  raycaster.far = 100;
  const hit = raycaster.intersectObject(model, true)[0];
  return hit ? hit.point.clone() : null;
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
