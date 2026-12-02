// Procedural clay monster for the Finale: cables stitched into lumpy clay flesh, lying on the table.
// Local frame: origin at the middle of the monster's box (the layout's `monster` prop), the head toward -Z.
// Size 0.7 (x) by 0.6 (y) by 2.0 (z). The chest, eyes and straps are separate meshes, because the visuals
// scale, light and drop them. All of them use local frames relative to the layout position of the same prop.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const MONSTER_MODEL_SIZE = [0.7, 0.6, 2.0] as const;

/** Height of the torso ellipsoid top at a z, local. Used to seat the stitches on the surface. */
function torsoTop(z: number): number {
  const cz = 0.1;
  const sz = 0.55;
  const k = 1 - ((z - cz) / sz) ** 2;
  return k <= 0 ? 0.02 : 0.02 + 0.27 * Math.sqrt(k);
}

/** Body, head, limbs, stitches and the cables that run into the flesh. One geometry. */
export function buildMonsterGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const skin = KIT.verdigris;
  // Torso, pelvis, legs, arms, neck and head.
  p.lump(1, 0.33, 0.27, 0.55, 0, 0.02, 0.1, skin, 2);
  p.lump(1, 0.29, 0.23, 0.28, 0, 0.0, 0.64, skin, 2);
  for (const x of [-0.12, 0.12]) p.lump(1, 0.11, 0.11, 0.24, x, -0.06, 0.82, skin, 1);
  for (const x of [-0.27, 0.27]) p.lump(1, 0.075, 0.09, 0.34, x, -0.04, -0.02, KIT.verdigrisDark, 1);
  p.lump(1, 0.14, 0.13, 0.2, 0, 0.06, -0.5, skin, 1);
  p.lump(1, 0.23, 0.22, 0.25, 0, 0.08, -0.74, skin, 2);
  // Brow ridge, two dark sockets and a jaw lump.
  p.lump(1, 0.2, 0.05, 0.08, 0, 0.19, -0.93, KIT.verdigrisDark, 1);
  for (const x of [-0.15, 0.15]) p.lump(0.065, 1, 1, 0.7, x, 0.12, -0.945, KIT.black, 1);
  p.lump(1, 0.15, 0.07, 0.12, 0, -0.04, -0.9, KIT.verdigrisDark, 1);
  // Raw patches where cables enter the flesh.
  for (const [x, z] of [[-0.22, 0.3], [0.2, 0.0], [-0.15, -0.2]] as const) p.lump(0.07, 1, 0.35, 1, x, torsoTop(z) - 0.05, z, KIT.bloodDark, 1);
  // Stitches: a row of small bone boxes down the middle, and two across the pelvis.
  for (let i = 0; i < 9; i++) {
    const z = -0.3 + i * 0.1;
    p.flat(0.09, 0.012, 0.016, 0, torsoTop(z) - 0.004, z, KIT.bone);
  }
  for (const z of [0.52, 0.64, 0.76]) p.flat(0.1, 0.012, 0.014, 0, 0.17 - Math.abs(z - 0.64) * 0.2, z, KIT.bone);
  // Cables stitched into the flesh, trailing off both sides toward the table.
  const side = (s: number): void => {
    p.tube(
      [new THREE.Vector3(s * 0.12, torsoTop(0.2) - 0.02, 0.2), new THREE.Vector3(s * 0.28, 0.2, 0.18), new THREE.Vector3(s * 0.4, -0.1, 0.3), new THREE.Vector3(s * 0.48, -0.31, 0.5)],
      0.022,
      KIT.blood,
      14,
      5,
    );
  };
  side(-1);
  side(1);
  return p.build();
}

/** The chest piece. Origin at its middle. The visuals scale it with the RIS Live breathing. */
export function buildChestGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.lump(1, 0.3, 0.1, 0.25, 0, 0, 0, KIT.blood, 2);
  // Ribs: three raised ridges across, and a gold seal plate in the middle.
  for (const z of [-0.12, 0, 0.12]) p.box(0.46, 0.03, 0.035, 0, 0.065 - Math.abs(z) * 0.25, z, KIT.bloodDark, 0.01);
  p.add(new THREE.CylinderGeometry(0.07, 0.07, 0.025, 8, 1).translate(0, 0.085, 0), KIT.goldDark);
  return p.build();
}

/** One eye. The visuals give it a glowing material when the monster is possessed. */
export function buildEyeGeometry(): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(0.048, 1);
}

/**
 * A strap arching over the monster, from the table on one side to the table on the other.
 * Origin at the monster's middle height (the layout's strap position), 0.08 thick along Z.
 * The visuals tilt and drop the mesh when a strap breaks.
 */
export function buildStrapGeometry(): THREE.BufferGeometry {
  const w = 0.45;
  const top = 0.35;
  const bottom = -0.3;
  const r = 0.2;
  const belt = 0.045;
  const outer = new THREE.Shape();
  outer.moveTo(-w, bottom);
  outer.lineTo(-w, top - r);
  outer.absarc(-w + r, top - r, r, Math.PI, Math.PI / 2, true);
  outer.lineTo(w - r, top);
  outer.absarc(w - r, top - r, r, Math.PI / 2, 0, true);
  outer.lineTo(w, bottom);
  outer.lineTo(w - belt, bottom);
  outer.lineTo(w - belt, top - r);
  outer.absarc(w - r, top - r, r - belt, 0, Math.PI / 2, false);
  outer.lineTo(-w + r, top - belt);
  outer.absarc(-w + r, top - r, r - belt, Math.PI / 2, Math.PI, false);
  outer.lineTo(-w + belt, bottom);
  outer.closePath();
  const band = new THREE.ExtrudeGeometry(outer, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1, curveSegments: 5 });
  band.translate(0, 0, -0.04);
  const p = new Parts();
  p.add(band, KIT.amberDark, { wobble: 0.003 });
  // Buckle on top and a stitched seam.
  p.box(0.12, 0.03, 0.1, 0, top + 0.008, 0, KIT.gold, 0.008);
  p.flat(0.05, 0.034, 0.02, 0, top + 0.012, 0, KIT.black);
  for (const s of [-1, 1]) p.flat(0.012, 0.012, 0.09, s * (w - 0.025), bottom + 0.05, 0, KIT.goldDark);
  return p.build();
}
