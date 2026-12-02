// Optional .glb art for Floor 1. If `public/assets/models/floor1-archway.glb` exists, the floor loads it (through the
// engine's model source, the same one the Finale uses) and draws it instead of the procedural archways, once per
// corridor, from ONE loaded copy. If the file is missing, the procedural archway stays. The plaque board and the
// sign text stay procedural on top.
// The model is turned to face the hall (+Z, the player), scaled uniformly to fit the opening box, and stood on the floor.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';
import { clayify, fitModel } from '../finale/finaleModels';
import { ARCHWAY_SIZE } from './archwayMesh';

export type { ModelSource };

export const FLOOR1_MODEL_DIR = '/assets/models/';
export const FLOOR1_ARCHWAY_FILE = 'floor1-archway.glb';

/** The browser source for Floor 1's folder, or null outside a browser (tests, node). */
export function createFloor1ModelSource(): ModelSource | null {
  return createBrowserModelSource(FLOOR1_MODEL_DIR);
}

export interface ArchwayPlacement {
  /** Middle of the opening. */
  x: number;
  /** The hall face of the north wall. The model's footprint is centred on the wall thickness behind it. */
  z: number;
}

/**
 * One InstancedMesh per mesh inside the loaded archway, all sharing its geometry and material. Returns them, already
 * added to the floor scope.
 */
export function instanceArchways(model: THREE.Object3D, placements: readonly ArchwayPlacement[], ctx: Pick<FloorContext, 'clay' | 'scope'>): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  fitModel(model, { x: 0, z: 0, bottomY: 0, size: ARCHWAY_SIZE, facing: [0, 1] });
  const out: THREE.InstancedMesh[] = [];
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = `floor1-archway-${out.length + 1}`;
    placements.forEach((p, i) => {
      // Centre the footprint on the wall thickness (0.15 m behind the hall face).
      m.makeTranslation(p.x, 0, p.z - ARCHWAY_SIZE[2] / 2).multiply(mesh.matrixWorld);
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
