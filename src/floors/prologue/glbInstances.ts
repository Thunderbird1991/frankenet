// Helpers for the Prologue's existing .glb art (public/assets/props/candles.glb and hanging-cables.glb): the model is loaded
// ONCE and drawn many times, one InstancedMesh per mesh inside it, all sharing its geometry and its (clay) material.
// Same fit rules as the Finale's models (see ../finale/finaleModels.ts): a glTF model faces +Z, is scaled uniformly to fit a
// box and stands on its own bottom. These models are Tripo scans with thousands of triangles each, so they are simplified
// once at load to a triangle budget before they are drawn.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import type { FloorContext } from '../../engine/floorContext';
import { triangleCount } from '../finale/clayKit';
import { clayify, fitModel } from '../finale/finaleModels';

/** One copy of a model: where its bottom centre stands, and a turn about Y. */
export interface InstancePlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/**
 * Cuts every mesh of `model` down to about `maxTriangles` triangles with meshoptimizer. It is called the way three's
 * SimplifyModifier calls it, with two changes: seams in the uv may collapse ("Permissive") and small loose pieces may go
 * ("Prune"), and the error limit is lifted so the budget decides. With the default limit the braided cable stops at 1.7k triangles. Normals and uv still count in the error, so the texture
 * does not swim. Meshes without an index are left alone.
 */
export async function simplifyModel(model: THREE.Object3D, maxTriangles: number): Promise<void> {
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  await MeshoptSimplifier.ready;
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const index = g.getIndex();
    if (!index || triangleCount(g) <= maxTriangles) continue;
    mesh.geometry = simplified(g, index, maxTriangles);
    g.dispose();
  }
}

function simplified(g: THREE.BufferGeometry, index: THREE.BufferAttribute, maxTriangles: number): THREE.BufferGeometry {
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const positions = new Float32Array(position.count * 3);
  const stride = (normal ? 3 : 0) + (uv ? 2 : 0);
  const attributes = new Float32Array(position.count * stride);
  const weights: number[] = [];
  if (normal) weights.push(0.25, 0.25, 0.25);
  if (uv) weights.push(0.5, 0.5);
  for (let i = 0, o = 0; i < position.count; i++) {
    positions[i * 3] = position.getX(i);
    positions[i * 3 + 1] = position.getY(i);
    positions[i * 3 + 2] = position.getZ(i);
    if (normal) {
      attributes[o++] = normal.getX(i);
      attributes[o++] = normal.getY(i);
      attributes[o++] = normal.getZ(i);
    }
    if (uv) {
      attributes[o++] = uv.getX(i);
      attributes[o++] = uv.getY(i);
    }
  }
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(
    index.array as Uint16Array | Uint32Array,
    positions,
    3,
    attributes,
    stride,
    weights,
    null,
    Math.max(3, Math.floor(maxTriangles) * 3),
    1e6, // no error limit: the triangle budget decides
    ['Permissive', 'Prune'],
  );
  const [remap, unique] = MeshoptSimplifier.compactMesh(indices); // rewrites `indices` in place
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name);
    const dst = new THREE.BufferAttribute(new (src.array.constructor as new (n: number) => THREE.TypedArray)(unique * src.itemSize), src.itemSize, src.normalized);
    for (let i = 0; i < remap.length; i++) {
      const to = remap[i] as number;
      if (to === 0xffffffff) continue; // dropped vertex
      for (let k = 0; k < src.itemSize; k++) dst.setComponent(to, k, src.getComponent(i, k));
    }
    out.setAttribute(name, dst);
  }
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

/**
 * Draws `model` once per placement. The model is turned to face +Z, scaled to fit `size` and stood on y = 0, then copied.
 * Materials become clay materials that keep the model's own base colour texture (as for every other .glb), and stay
 * double sided like the files. Returns the new objects, already in the floor scope.
 */
export function instanceModel(
  model: THREE.Object3D,
  placements: readonly InstancePlacement[],
  size: readonly [number, number, number],
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
  name: string,
): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.side = THREE.DoubleSide;
  });
  fitModel(model, { x: 0, z: 0, bottomY: 0, size, facing: [0, 1] });
  const out: THREE.InstancedMesh[] = [];
  const place = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = out.length === 0 ? name : `${name}-${out.length + 1}`;
    placements.forEach((p, i) => {
      place.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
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
