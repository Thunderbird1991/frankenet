// Procedural clay wall sconce for the Floor 1 hall: an iron plate on the wall, a curled arm, a dish and a wax stub.
// The lighting rig puts a flame at each hall sconce position (0.4 m out from the wall, 2.2 m up).
// Local frame: origin at the flame. The wall is toward -X, 0.4 m away. Turn the instance by PI for the east wall.
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';

/** Distance from the wall to the flame. */
export const SCONCE_WALL_DISTANCE = 0.4;

export function buildSconceGeometry(): THREE.BufferGeometry {
  const d = SCONCE_WALL_DISTANCE;
  const p = new Parts();
  // Wall plate and a boss.
  p.flat(0.04, 0.34, 0.2, -d + 0.02, -0.18, 0, KIT.iron);
  p.add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 8, 1).rotateZ(Math.PI / 2).translate(-d + 0.06, -0.18, 0), KIT.goldDark);
  // Curled arm: a tube out from the boss that rises under the dish.
  p.tube(
    [new THREE.Vector3(-d + 0.06, -0.18, 0), new THREE.Vector3(-d + 0.2, -0.3, 0), new THREE.Vector3(-0.1, -0.24, 0), new THREE.Vector3(-0.02, -0.14, 0)],
    0.016,
    KIT.ironLight,
    12,
    5,
  );
  // Dish and wax stub with a drip. The candle top sits just under the flame.
  p.add(new THREE.CylinderGeometry(0.075, 0.035, 0.04, 8, 1).translate(0, -0.12, 0), KIT.iron);
  p.add(new THREE.CylinderGeometry(0.026, 0.03, 0.09, 7, 1).translate(0, -0.055, 0), KIT.bone, { wobble: 0.002 });
  p.lump(0.014, 0.8, 1.6, 0.8, 0.022, -0.07, 0, KIT.boneDark, 1);
  return p.build();
}
