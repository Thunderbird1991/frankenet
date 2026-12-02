// Optional .glb art for Floor 1: the archways, the corridor end doors, the hall sconces and the packet ghost. Each file is
// loaded through the engine's model source (the same one the Finale uses) and replaces its procedural model when it exists.
// A missing or broken file keeps the procedural model, with no message. The plaque board and the sign text stay procedural
// on top of the archways, the sconce lights stay the rig's, and the ghost keeps bobbing.
// Every model faces +Z (the hall, the player). Repeated props (three archways, four sconces, three doors) are drawn from ONE
// loaded copy each.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';
import { clayify } from '../shared/glbFit';
import { ARCHWAY_SIZE } from './archwayMesh';

export type { ModelSource };

export const FLOOR1_MODEL_DIR = '/assets/models/';
export const FLOOR1_ARCHWAY_FILE = 'floor1-archway.glb';
export const FLOOR1_DOOR_FILE = 'floor1-door.glb';
export const FLOOR1_SCONCE_FILE = 'floor1-wall-sconce.glb';
export const FLOOR1_GHOST_FILE = 'floor1-packet-ghost.glb';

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
 * Size of the archway model in metres: a little wider than the opening, so its posts overlap the wall pieces on each side,
 * nearly as high as the wall, and only as deep as the wall. The file is 0.87 wide, 1 high and 0.35 deep, so it is
 * stretched in x and y and flattened in z: a relief on the wall, with the sign plate in front of it.
 */
export const ARCHWAY_MODEL = { width: 2.87, height: 3.1, depth: ARCHWAY_SIZE[2] } as const;
/** Measured on floor1-archway.glb (model units). */
const ARCHWAY_FILE_SIZE = { width: 0.8652, height: 1, depth: 0.3512 } as const;

/**
 * One InstancedMesh per mesh inside the loaded archway, all sharing its geometry and material. Returns them, already
 * added to the floor scope.
 */
export function instanceArchways(model: THREE.Object3D, placements: readonly ArchwayPlacement[], ctx: Pick<FloorContext, 'clay' | 'scope'>): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  // Scale per axis, then stand the footprint on the floor, centred on the origin.
  model.scale.set(ARCHWAY_MODEL.width / ARCHWAY_FILE_SIZE.width, ARCHWAY_MODEL.height / ARCHWAY_FILE_SIZE.height, ARCHWAY_MODEL.depth / ARCHWAY_FILE_SIZE.depth);
  model.rotation.set(0, 0, 0);
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const centre = box.getCenter(new THREE.Vector3());
  model.position.set(-centre.x, -box.min.y, -centre.z);
  model.updateMatrixWorld(true);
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

/**
 * The end door: the file is 0.57 wide, 1 high and 0.27 deep. The leaf is `DOOR_LEAF_WIDTH` wide (the surround fills the rest
 * of the 2.0 m opening), 2.4 high and as deep as the old door.
 */
export const DOOR_LEAF_WIDTH = 1.5;
export const DOOR_FILE_SIZE = { width: 0.573, height: 1, depth: 0.2692 } as const;

/** Scale per axis that turns the door file into the door leaf: 2.4 high, DOOR_LEAF_WIDTH wide, 0.3 deep. */
export function doorScale(size: readonly [number, number, number]): [number, number, number] {
  return [DOOR_LEAF_WIDTH / DOOR_FILE_SIZE.width, size[1] / DOOR_FILE_SIZE.height, size[2] / DOOR_FILE_SIZE.depth];
}

/** The ghost: the file is 0.76 wide, 1 high and 1 deep (the packet reaches forward). It is `GHOST_HEIGHT` high. */
export const GHOST_HEIGHT = 0.8;

/** The hall sconce: the file is 0.35 wide, 1 high and 0.79 deep, its wall plate at the back (-Z) and the candle forward. */
export const SCONCE_FILE = { halfDepth: 0.3935, candleTopY: 0.74 } as const;
/** Height of the whole sconce model in metres. The candle top is then at about the flame of the rig. */
export const SCONCE_HEIGHT = 0.7;

export interface SconcePlacement {
  /** The flame of the rig: 0.4 m out from the wall, 2.2 m up. */
  x: number;
  y: number;
  z: number;
}

/**
 * One InstancedMesh per mesh inside the loaded sconce, all sharing its geometry and material. The wall plate touches the
 * wall (x = +-`wallX`) and the candle top is under the rig's flame. The side is read from the sign of x.
 */
export function instanceSconces(
  model: THREE.Object3D,
  placements: readonly SconcePlacement[],
  wallX: number,
  ctx: Pick<FloorContext, 'clay' | 'scope'>,
): THREE.InstancedMesh[] {
  clayify(model, ctx, false);
  const s = SCONCE_HEIGHT;
  model.scale.setScalar(s);
  model.rotation.set(0, 0, 0);
  // Origin on the wall plate, centred across, standing on the floor.
  model.position.set(0, 0, SCONCE_FILE.halfDepth * s);
  model.updateMatrixWorld(true);
  const out: THREE.InstancedMesh[] = [];
  const at = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
    inst.name = `floor1-sconce-${out.length + 1}`;
    placements.forEach((p, i) => {
      const west = p.x < 0;
      // +Z of the model turns to +X on the west wall and to -X on the east wall.
      at.makeRotationY(west ? Math.PI / 2 : -Math.PI / 2).setPosition(west ? -wallX : wallX, p.y - SCONCE_FILE.candleTopY * s, p.z);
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
