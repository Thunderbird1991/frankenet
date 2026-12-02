// Procedural clay crypt door for the Prologue: a plank door bound in iron, with studs and a big iron lock box. It plugs the
// doorway in the north wall and rises into the ceiling when the heart wakes up (the Door state machine moves it).
// Local frame: origin at the middle of the layout's `crypt-door` box, 1.6 (x) by 2.2 (y) by 0.6 (z), so the
// bounds equal the placeholder box and a loaded crypt-door.glb fits the same way.
// The rear 0.3 m (z -0.3 .. -0.15) sits inside the wall opening. The front stands in the room, its front at z 0.3.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../shared/clayKit';

export const DOOR_MODEL_SIZE = [1.6, 2.2, 0.6] as const;

export function buildDoorGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const [W, H] = DOOR_MODEL_SIZE;
  const hw = W / 2;
  const hh = H / 2;

  // Core slab, narrower than the opening so it never fights the jambs.
  p.box(W - 0.04, H - 0.04, 0.3, 0, 0, -0.15, KIT.black, 0.02);
  // Front layer: eight vertical planks, each a different shade of old wood.
  const n = 8;
  const pw = (W - 0.16) / n;
  for (let i = 0; i < n; i++) {
    const x = -hw + 0.08 + pw * (i + 0.5);
    const h = hash3(i, 3, 5);
    const color = new THREE.Color(KIT.wood).multiplyScalar(0.7 + 0.5 * h).getHex();
    p.box(pw - 0.012, H - 0.12, 0.12, x, 0, 0.0, color, 0.03);
  }
  // Frame: two stiles, a head rail and a threshold, flush with the opening.
  for (const s of [-1, 1]) p.box(0.1, H, 0.2, s * (hw - 0.05), 0, 0.0, KIT.ironLight, 0.03);
  p.box(W - 0.16, 0.1, 0.2, 0, hh - 0.05, 0, KIT.ironLight, 0.03);
  p.box(W - 0.16, 0.08, 0.2, 0, -hh + 0.04, 0, KIT.ironLight, 0.03);

  // Iron straps across the planks, with studs.
  const strapYs = [-0.72, 0.1, 0.82];
  for (const y of strapYs) {
    p.box(W - 0.2, 0.14, 0.05, 0, y, 0.085, KIT.iron, 0.012);
    for (let i = 0; i < 6; i++) {
      const x = -hw + 0.22 + i * ((W - 0.44) / 5);
      // A stud is a short cone standing out of the strap, along +Z.
      p.add(new THREE.CylinderGeometry(0.012, 0.026, 0.03, 6, 1).rotateX(Math.PI / 2).translate(x, y, 0.125), KIT.goldDark);
    }
  }

  // The lock box in the middle, with a gold keyhole plate. Its face is at z 0.3, the front of the model.
  p.box(0.4, 0.46, 0.14, 0, -0.08, 0.2, KIT.iron, 0.03);
  p.box(0.3, 0.36, 0.03, 0, -0.08, 0.275, KIT.ironLight, 0.012);
  p.flat(0.08, 0.1, 0.01, 0, -0.04, 0.295, KIT.gold);
  p.flat(0.026, 0.06, 0.008, 0, -0.14, 0.296, KIT.black);
  return p.build();
}
