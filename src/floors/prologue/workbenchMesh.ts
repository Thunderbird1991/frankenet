// Procedural clay workbench for the Prologue: the Doctor's cable bench. A plank top on thick legs, a lower shelf with a crate and
// a bucket, a pegboard with hanging tools and cable loops, and on top a cable spool, a crimping tool, a tray of plugs, a
// vise and a half-wired cable.
// Local frame: origin on the floor at the middle of the bench, the front toward +Z, the back against the wall at z -0.35.
// Size 2.0 (x) by 1.4 (y) by 0.7 (z): WORKBENCH.size in the layout, which is also the collider footprint.
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';
import { WORKBENCH } from './layout';

export const WORKBENCH_MODEL_SIZE = WORKBENCH.size;

const TOP_Y = 0.9;

export function buildWorkbenchGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const [W, , D] = WORKBENCH.size;
  const hw = W / 2;
  const hd = D / 2;

  // ---- frame: top, apron, legs, lower shelf, stretchers ----
  p.box(W, 0.08, D, 0, TOP_Y - 0.04, 0, KIT.wood, 0.03);
  for (const z of [-0.12, 0.12]) p.flat(W - 0.04, 0.006, 0.012, 0, TOP_Y + 0.001, z, KIT.black);
  p.box(W - 0.2, 0.12, 0.05, 0, TOP_Y - 0.14, hd - 0.1, KIT.wood, 0.015);
  p.box(W - 0.2, 0.12, 0.05, 0, TOP_Y - 0.14, -hd + 0.1, KIT.wood, 0.015);
  for (const x of [-hw + 0.1, hw - 0.1]) {
    for (const z of [-hd + 0.1, hd - 0.1]) p.box(0.1, TOP_Y - 0.08, 0.1, x, (TOP_Y - 0.08) / 2, z, KIT.wood, 0.03);
    p.box(0.06, 0.06, D - 0.2, x, 0.3, 0, KIT.wood, 0.02);
  }
  p.box(W - 0.2, 0.05, D - 0.12, 0, 0.3, 0, KIT.wood, 0.02);
  for (const x of [-hw + 0.1, hw - 0.1]) p.flat(0.11, 0.05, 0.11, x, 0.03, hd - 0.1, KIT.iron);

  // ---- under the top: a crate, a bucket and a coil of cable on the shelf ----
  p.box(0.5, 0.26, 0.4, -0.55, 0.45, 0.02, KIT.wood, 0.03);
  p.flat(0.52, 0.04, 0.06, -0.55, 0.52, 0.2, KIT.iron);
  p.add(new THREE.CylinderGeometry(0.17, 0.13, 0.28, 10, 1).translate(0.35, 0.45, 0.02), KIT.goldDark);
  p.add(new THREE.TorusGeometry(0.14, 0.03, 5, 12).rotateX(Math.PI / 2).translate(0.75, 0.355, 0.0), KIT.blood, { wobble: 0.003 });

  // ---- pegboard on the back, with hanging tools and cable loops ----
  const bz = -hd + 0.025;
  p.box(W - 0.1, 0.5, 0.05, 0, TOP_Y + 0.25, bz, KIT.wood, 0.02);
  for (const x of [-0.7, 0, 0.7]) p.flat(0.04, 0.5, 0.06, x, TOP_Y + 0.25, bz + 0.005, KIT.iron);
  // Pliers.
  p.flat(0.05, 0.22, 0.03, -0.8, 1.2, bz + 0.05, KIT.ironLight);
  p.flat(0.05, 0.22, 0.03, -0.74, 1.2, bz + 0.05, KIT.ironLight);
  p.flat(0.045, 0.1, 0.034, -0.77, 1.1, bz + 0.05, KIT.blood);
  // Hammer.
  p.flat(0.04, 0.28, 0.03, -0.35, 1.18, bz + 0.05, KIT.wood);
  p.flat(0.16, 0.07, 0.04, -0.35, 1.34, bz + 0.05, KIT.iron);
  // Loops of cable on pegs.
  const loopAt = (x: number, y: number, r: number, color: number): void => {
    p.add(new THREE.TorusGeometry(r, 0.018, 5, 12).translate(x, y, bz + 0.07), color, { wobble: 0.002 });
    p.cyl(0.012, 0.012, 0.08, x, y + r + 0.01, bz + 0.05, KIT.iron, 5);
  };
  loopAt(0.1, 1.2, 0.13, KIT.verdigris);
  loopAt(0.45, 1.18, 0.1, KIT.bloodDark);
  loopAt(0.8, 1.2, 0.12, KIT.bone);

  // ---- on the top ----
  // Cable spool on its side, left: two flanges, a core wound with cable.
  const sx = -0.7;
  const sy = TOP_Y + 0.14;
  p.add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 12, 1).rotateZ(Math.PI / 2).translate(sx - 0.1, sy, 0.05), KIT.wood);
  p.add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 12, 1).rotateZ(Math.PI / 2).translate(sx + 0.1, sy, 0.05), KIT.wood);
  p.add(new THREE.CylinderGeometry(0.1, 0.1, 0.17, 10, 1).rotateZ(Math.PI / 2).translate(sx, sy, 0.05), KIT.verdigrisDark, { wobble: 0.004 });
  // A cable leaves the spool, runs across the bench and ends in a bare, half-crimped end.
  p.tube(
    [
      new THREE.Vector3(sx + 0.1, sy - 0.06, 0.15),
      new THREE.Vector3(-0.3, TOP_Y + 0.02, 0.22),
      new THREE.Vector3(0.0, TOP_Y + 0.02, 0.08),
      new THREE.Vector3(0.28, TOP_Y + 0.02, 0.18),
    ],
    0.018,
    KIT.verdigrisDark,
    22,
    5,
  );
  // Eight thin strands fanned out at the end (the T568B order the player must fix).
  const strandColors = [KIT.amber, KIT.bone, KIT.verdigris, KIT.purple, KIT.bone, KIT.verdigrisDark, KIT.bloodDark, KIT.wood];
  strandColors.forEach((color, i) => {
    p.flat(0.1, 0.008, 0.008, 0.33, TOP_Y + 0.012, 0.1 + i * 0.02, color);
  });
  // Crimping tool: two long handles, a jaw head and a small bolt.
  const cx = 0.0;
  const cz = -0.15;
  p.box(0.06, 0.04, 0.28, cx - 0.04, TOP_Y + 0.02, cz, KIT.blood, 0.015);
  p.box(0.06, 0.04, 0.28, cx + 0.04, TOP_Y + 0.045, cz, KIT.blood, 0.015);
  p.box(0.16, 0.07, 0.08, cx, TOP_Y + 0.045, cz - 0.17, KIT.iron, 0.02);
  p.cyl(0.015, 0.015, 0.02, cx, TOP_Y + 0.1, cz - 0.17, KIT.goldDark, 6);
  // Tray of plugs, right of the middle: a shallow box with gold plugs in rows.
  const tx = 0.55;
  const tz = -0.05;
  p.box(0.3, 0.04, 0.2, tx, TOP_Y + 0.02, tz, KIT.iron, 0.012);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) p.box(0.06, 0.03, 0.05, tx - 0.09 + i * 0.09, TOP_Y + 0.055, tz - 0.04 + j * 0.08, j === 0 ? KIT.boneDark : KIT.bone, 0.01);
  }
  // Vise bolted to the right end: a body, a fixed jaw, a moving jaw and a screw with a handle.
  const vx = hw - 0.22;
  p.box(0.2, 0.12, 0.2, vx, TOP_Y + 0.06, 0.1, KIT.iron, 0.02);
  p.box(0.2, 0.1, 0.05, vx, TOP_Y + 0.17, 0.02, KIT.ironLight, 0.012);
  p.box(0.2, 0.1, 0.05, vx, TOP_Y + 0.17, 0.2, KIT.ironLight, 0.012);
  p.add(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6, 1).rotateX(Math.PI / 2).translate(vx, TOP_Y + 0.1, 0.22), KIT.goldDark);
  p.add(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 5, 1).rotateZ(Math.PI / 2).translate(vx, TOP_Y + 0.1, 0.31), KIT.goldDark);
  // A candle jar at the back left corner of the top: a stub of wax and a glass of old amber.
  p.add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8, 1).translate(-0.28, TOP_Y + 0.05, -0.25), KIT.amberDark, { wobble: 0.003 });
  p.lump(0.04, 1, 0.7, 1, -0.28, TOP_Y + 0.11, -0.25, KIT.bone, 1);

  return p.build();
}
