// Procedural clay ceiling beams for Floor 1: heavy wooden beams under the plaster, one InstancedMesh of a shared
// unit box. Each instance is scaled to its length, set a little crooked and given its own wood colour.
import * as THREE from 'three';
import { hash3, KIT } from '../finale/clayKit';
import { BEAMS, WALL_HEIGHT } from './shellPlan';
import type { BeamSpec } from './shellPlan';

const BEAM_HEIGHT = 0.28;
const BEAM_DEPTH = 0.24;

export function buildBeamGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1);
}

/** Matrix and colour of each beam, in the order of `BEAMS`. */
export function beamPlacements(beams: readonly BeamSpec[] = BEAMS): Array<{ matrix: THREE.Matrix4; color: THREE.Color }> {
  return beams.map((b, i) => {
    const h = hash3(b.x + i, b.z, 4.2);
    const y = WALL_HEIGHT - BEAM_HEIGHT / 2 + 0.01;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (h - 0.5) * 0.03);
    const scale = b.along === 'x' ? new THREE.Vector3(b.length, BEAM_HEIGHT * (0.95 + 0.1 * h), BEAM_DEPTH) : new THREE.Vector3(BEAM_DEPTH, BEAM_HEIGHT, b.length);
    return {
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(b.x, y, b.z), q, scale),
      color: new THREE.Color(KIT.wood).multiplyScalar(0.8 + 0.5 * h),
    };
  });
}
