// Procedural clay operating table for the Finale: a padded top with a raised rim, side rails, a head rest,
// a drip tray with a spout at the foot, and a thick hydraulic column on a wide foot.
// Local frame: origin on the floor at the middle of the table, the head end toward -Z.
// Size 1.2 (x) by 1.0 (y) by 2.6 (z): the layout's `operating-table` box and collider. The top surface is at y = 1.0,
// where the monster lies.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const TABLE_MODEL_SIZE = [1.2, 1.0, 2.6] as const;

export function buildOperatingTableGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Steel slab, 0.1 thick, top surface at y = 1.0. Raised rim around it.
  p.box(1.2, 0.1, 2.6, 0, 0.95, 0, KIT.boneDark, 0.03);
  p.box(1.2, 0.03, 0.04, 0, 1.015, -1.28, KIT.bone, 0.01);
  p.box(1.2, 0.03, 0.04, 0, 1.015, 1.28, KIT.bone, 0.01);
  p.box(0.04, 0.03, 2.6, -0.58, 1.015, 0, KIT.bone, 0.01);
  p.box(0.04, 0.03, 2.6, 0.58, 1.015, 0, KIT.bone, 0.01);
  // Padding: a long clay mattress, slightly dented, and a head rest.
  p.box(0.92, 0.07, 2.2, 0, 1.035, 0.05, KIT.verdigrisDark, 0.03);
  p.lump(0.3, 1.0, 0.32, 0.55, 0, 1.06, -1.0, KIT.verdigris, 1);
  // Side rails with small posts.
  for (const x of [-0.62, 0.62]) {
    p.box(0.04, 0.04, 2.3, x, 0.84, 0, KIT.ironLight, 0.015);
    for (const z of [-1.0, 0, 1.0]) p.box(0.04, 0.1, 0.05, x * 0.97, 0.89, z, KIT.iron, 0.01);
  }
  // Drip tray at the foot, with a spout and a bucket under it.
  p.box(0.7, 0.05, 0.36, 0, 0.82, 1.05, KIT.iron, 0.015);
  p.add(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 7, 1).translate(0, 0.72, 1.18), KIT.ironLight);
  p.add(new THREE.CylinderGeometry(0.17, 0.13, 0.2, 10, 1).translate(0, 0.12, 1.2), KIT.goldDark);
  // Hydraulic column with collars, on a wide foot with two pedals.
  p.cyl(0.14, 0.17, 0.62, 0, 0.45, 0, KIT.ironLight, 10);
  p.cyl(0.2, 0.2, 0.05, 0, 0.8, 0, KIT.iron, 10);
  p.cyl(0.19, 0.19, 0.05, 0, 0.2, 0, KIT.iron, 10);
  p.box(1.0, 0.1, 1.5, 0, 0.05, 0, KIT.iron, 0.03);
  for (const x of [-0.2, 0.2]) p.box(0.12, 0.03, 0.2, x, 0.12, 0.62, KIT.blood, 0.01);
  // Casters at the four corners of the foot.
  for (const x of [-0.45, 0.45]) for (const z of [-0.7, 0.7]) p.cyl(0.05, 0.05, 0.05, x, 0.025, z, KIT.black, 7);
  return p.build();
}
