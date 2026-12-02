// Optional .glb art for Floor 2. If `public/assets/models/<file>` exists, the floor loads it with the engine's
// ModelSource and uses it instead of the procedural clay model. If the file is missing, the procedural model stays.
// Same pattern as the Finale (finale/finaleModels.ts); the fit and clay helpers live in shared/glbFit.ts.
//
// glTF convention: a model faces +Z. `fitModel` turns it to face the player, scales it uniformly to fit inside the
// box of the existing collider, and stands it on the floor.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';
import { clayify, fitModel } from '../shared/glbFit';

export type { ModelSource };
export { clayify, fitModel };

export const FLOOR2_MODEL_DIR = '/assets/models/';

export type Floor2ModelKey = 'ouijaTable' | 'sideTable' | 'candle' | 'fireplace';

export const FLOOR2_MODEL_FILES: Readonly<Record<Floor2ModelKey, string>> = Object.freeze({
  // The ouija table and side table have no baked art yet, so these two names stay for when they arrive.
  ouijaTable: 'floor2-ouija-table.glb',
  sideTable: 'floor2-side-table.glb',
  // The candle is shared with every floor except the Prologue (see shared-candle.glb).
  candle: 'shared-candle.glb',
  fireplace: 'floor2-fireplace.glb',
});

/** The browser source for Floor 2's folder, or null outside a browser. */
export function createFloor2ModelSource(): ModelSource | null {
  return createBrowserModelSource(FLOOR2_MODEL_DIR);
}

/** Box the fireplace model is fitted into: `FIREPLACE_COLLIDER` in layout.ts, reaching from the floor to the mantel top. */
export const FIREPLACE_MODEL_SIZE = [2.5, 1.7, 0.7] as const;

export interface CandlePlacement {
  x: number;
  z: number;
}

/**
 * Draws one loaded candle model at every placement: ONE InstancedMesh per mesh inside the model, all sharing its
 * geometry and material. The model is fitted once (facing +Z, inside `size`, standing on the floor), then placed.
 * Returns the new objects, already added to the floor scope.
 */
export function instanceCandleModel(
  model: THREE.Object3D,
  placements: readonly CandlePlacement[],
  size: readonly [number, number, number],
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  fitModel(model, { x: 0, z: 0, bottomY: 0, size, facing: [0, 1] });
  const out: THREE.InstancedMesh[] = [];
  const at = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = `floor2-candle-${out.length + 1}`;
    placements.forEach((p, i) => {
      at.makeTranslation(p.x, 0, p.z);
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
