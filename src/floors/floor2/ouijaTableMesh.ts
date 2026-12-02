// Procedural clay ouija table and planchette for Floor 2.
// Table local frame: the footprint is centred on the origin, the floor is y = 0 and the top is y = 0.9 (3 m by 2 m).
// The map plane (2.8 m by 1.8 m, y = 0.904) is laid over the board by the floor visuals, so the lettering stands
// above it. Planchette local frame: origin at its centre, the table top is at y = -0.04, the tip points to -Z.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';
import { addGlyph, addStroke, addWord } from './glyphs';

export const OUIJA_TABLE_SIZE = [3, 0.9, 2] as const;
export const TABLE_TOP = 0.9;
/** Raised lettering stands this far above the top. */
const RAISE = 0.013;
const STROKE = 0.014;
const LETTER_H = 0.12;

const LEG_X = 1.32;
const LEG_Z = 0.82;

/** Turned leg profile (radius, height), from the foot up to the shoulder under the top. */
const LEG_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.001, 0],
  [0.085, 0],
  [0.098, 0.03],
  [0.07, 0.07],
  [0.05, 0.11],
  [0.045, 0.2],
  [0.062, 0.25],
  [0.045, 0.3],
  [0.05, 0.38],
  [0.078, 0.46],
  [0.082, 0.52],
  [0.056, 0.58],
  [0.05, 0.64],
  [0.07, 0.7],
  [0.076, 0.82],
  [0.001, 0.82],
];

function addLeg(p: Parts, x: number, z: number): void {
  const pts = LEG_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  p.add(new THREE.LatheGeometry(pts, 8).translate(x, 0, z), KIT.wood, { wobble: 0.002 });
  // Carved knee: a clay face lump on the outside, and a ring of bone-coloured paint at the neck.
  const out = Math.sign(x) * 0.07;
  p.lump(0.04, 1, 1.2, 0.8, x + out, 0.49, z + Math.sign(z) * 0.03, KIT.boneDark);
  p.cyl(0.062, 0.062, 0.025, x, 0.745, z, KIT.goldDark, 8);
  // Three clay claws gripping the floor.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    p.lump(0.03, 1, 0.7, 1.5, x + Math.cos(a) * 0.09, 0.02, z + Math.sin(a) * 0.09, KIT.bloodDark, 0);
  }
}

/** Lettering, numbers and symbols, standing on the top at y = TABLE_TOP. */
function addBoard(p: Parts): void {
  const y0 = TABLE_TOP;
  const ink = KIT.bone;
  const arc = (x: number, base: number): number => base + 0.1 * (x / 1.02) ** 2;

  // Two arcs of letters, A to M and N to Z.
  [...'ABCDEFGHIJKLM'].forEach((ch, i) => {
    const x = -1.02 + i * 0.17;
    addGlyph(p, ch, x, arc(x, -0.43), LETTER_H, STROKE, y0, RAISE, ink);
  });
  [...'NOPQRSTUVWXYZ'].forEach((ch, i) => {
    const x = -1.02 + i * 0.17;
    addGlyph(p, ch, x, arc(x, -0.07), LETTER_H, STROKE, y0, RAISE, ink);
  });
  // Numbers 1 to 9 then 0, in a straight row.
  [...'1234567890'].forEach((ch, i) => addGlyph(p, ch, -0.765 + i * 0.17, 0.33, LETTER_H, STROKE, y0, RAISE, ink));
  // The way out.
  addWord(p, 'GOODBYE', 0, 0.7, 0.1, 0.13, STROKE, y0, RAISE, KIT.goldDark);
  // The two answers, with a sun and a moon beside them.
  addWord(p, 'YES', -0.92, -0.74, 0.13, 0.15, STROKE, y0, RAISE, KIT.gold);
  addWord(p, 'NO', 0.92, -0.74, 0.13, 0.15, STROKE, y0, RAISE, KIT.gold);

  // Sun: a disc with eight rays.
  p.add(new THREE.CylinderGeometry(0.04, 0.04, RAISE, 8).translate(-1.27, y0 + RAISE / 2, -0.74), KIT.gold, { wobble: 0.001 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addStroke(p, -1.27 + Math.cos(a) * 0.055, -0.74 + Math.sin(a) * 0.055, -1.27 + Math.cos(a) * 0.085, -0.74 + Math.sin(a) * 0.085, 0.012, y0, RAISE, KIT.gold);
  }
  // Moon: a thick open arc with a star.
  p.add(
    new THREE.TorusGeometry(0.055, 0.016, 4, 12, Math.PI * 1.4).rotateX(-Math.PI / 2).scale(1, 0.5, 1).rotateY(1.2).translate(1.27, y0 + 0.008, -0.74),
    KIT.gold,
    { wobble: 0.001 },
  );
  p.lump(0.012, 1, 0.6, 1, 1.27, y0 + 0.009, -0.74, KIT.gold, 0);

  // A bone-coloured planchette rest and two small stars beside the numbers.
  for (const sx of [-1.12, 1.12]) {
    addStroke(p, sx - 0.03, 0.33, sx + 0.03, 0.33, 0.012, y0, RAISE, KIT.goldDark);
    addStroke(p, sx, 0.3, sx, 0.36, 0.012, y0, RAISE, KIT.goldDark);
  }
}

/**
 * The raised lettering, numbers and symbols on their own. They stand on the bare wood until the world map loads. Then
 * the board shows the map with letters drawn around its edge (boardTop.ts) and this geometry is hidden.
 */
export function buildOuijaLetteringGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  addBoard(p);
  return p.build();
}

/** The table, standing on the floor at the origin: top, apron, legs and stretchers. One geometry, one draw call. */
export function buildOuijaTableGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Top and its inlaid border (the border sits in the 0.1 m margin around the 2.8 m map).
  p.box(3, 0.08, 2, 0, 0.86, 0, KIT.wood, 0.03);
  for (const sx of [-1, 1]) p.flat(0.05, 0.007, 1.9, sx * 1.46, 0.9, 0, KIT.goldDark);
  for (const sz of [-1, 1]) p.flat(2.9, 0.007, 0.05, 0, 0.9, sz * 0.96, KIT.goldDark);
  // Apron under the top.
  for (const sz of [-1, 1]) p.box(2.6, 0.11, 0.04, 0, 0.765, sz * LEG_Z, KIT.bloodDark, 0.012);
  for (const sx of [-1, 1]) p.box(0.04, 0.11, 1.6, sx * LEG_X, 0.765, 0, KIT.bloodDark, 0.012);
  // Carved legs and the stretchers that tie them.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addLeg(p, sx * LEG_X, sz * LEG_Z);
  for (const sz of [-1, 1]) p.box(2.5, 0.05, 0.05, 0, 0.2, sz * LEG_Z, KIT.wood, 0.01);
  for (const sx of [-1, 1]) p.box(0.05, 0.05, 1.5, sx * LEG_X, 0.2, 0, KIT.wood, 0.01);
  return p.build();
}

/** Size of the planchette box in the layout: 0.4 by 0.08 by 0.5. */
export const PLANCHETTE_SIZE = [0.4, 0.08, 0.5] as const;

/** A heart shaped planchette with a window, a brass rim and three felt feet. Tip toward -Z. */
export function buildPlanchetteGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.25);
  shape.bezierCurveTo(0.12, 0.12, 0.22, 0.02, 0.2, -0.1);
  shape.bezierCurveTo(0.19, -0.25, 0.05, -0.27, 0, -0.18);
  shape.bezierCurveTo(-0.05, -0.27, -0.19, -0.25, -0.2, -0.1);
  shape.bezierCurveTo(-0.22, 0.02, -0.12, 0.12, 0, 0.25);
  const hole = new THREE.Path();
  hole.absarc(0, 0.04, 0.07, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const p = new Parts();
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, curveSegments: 6 });
  // Lay it flat (the shape's +Y becomes -Z) with its underside at y = -0.025.
  plate.rotateX(-Math.PI / 2).translate(0, -0.025 + 0.005, 0);
  p.add(plate, KIT.wood, { wobble: 0.001 });
  // Brass rim around the window.
  p.add(new THREE.TorusGeometry(0.075, 0.008, 4, 12).rotateX(Math.PI / 2).translate(0, -0.004, -0.04), KIT.gold, { wobble: 0.001 });
  for (const [fx, fz] of [[0, -0.2], [-0.14, 0.1], [0.14, 0.1]] as const) p.cyl(0.02, 0.02, 0.015, fx, -0.0325, fz, KIT.boneDark, 6);
  return p.build();
}
