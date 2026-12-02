// Procedural clay red carpet runner for Floor 1: a thick woven strip with rounded, worn edges, gold border stripes,
// darker patches where feet wore it down, and a fringe at both ends.
// Local frame: centred on the layout prop (`corridor-a`..`c`), 1.25 m wide, 18 m long, 0.04 m thick, running along Z.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../finale/clayKit';

export const RUNNER_SIZE = [1.25, 0.04, 18] as const;

const COLS = 8;
const ROWS = 40;

/** Wear 0..1 at a point: more at the edges, patchy in the middle. */
function wear(x: number, z: number): number {
  const edge = Math.pow(Math.abs(x) / (RUNNER_SIZE[0] / 2), 3);
  const patch = 0.5 + 0.5 * Math.sin(z * 1.7 + Math.sin(x * 4)) * Math.sin(z * 0.43 + 1);
  return Math.min(1, edge * 0.8 + patch * 0.25 * hash3(x * 5, 1, z * 0.7));
}

export function buildRunnerGeometry(): THREE.BufferGeometry {
  const [w, t, len] = RUNNER_SIZE;
  const hw = w / 2;
  const top = t / 2;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const base = new THREE.Color(KIT.blood);
  const worn = new THREE.Color(KIT.boneDark);
  const gold = new THREE.Color(KIT.goldDark);
  const tmp = new THREE.Color();

  for (let j = 0; j <= ROWS; j++) {
    const z = -len / 2 + (j * len) / ROWS;
    for (let i = 0; i <= COLS; i++) {
      const u = i / COLS;
      let x = -hw + u * w;
      const onEdge = i === 0 || i === COLS;
      // The edges are not straight: they are chewed in by up to 4 cm, in short notches.
      if (onEdge) x -= Math.sign(x) * 0.04 * Math.pow(hash3(z * 3.1, i, 2.2), 2);
      // Rounded edge: the outer ring of vertices droops toward the floor.
      const droop = onEdge ? t * 0.7 : i === 1 || i === COLS - 1 ? t * 0.15 : 0;
      const y = top - droop + 0.003 * Math.sin(z * 9 + x * 7);
      pos.push(x, y, z);
      const wr = wear(x, z);
      tmp.copy(base).multiplyScalar(0.8 + 0.4 * hash3(x * 9, 4, z * 9)).lerp(worn, wr * 0.75);
      // Two gold stripes near each edge, and a darker border line outside them.
      const ax = Math.abs(x);
      if (ax > hw - 0.2 && ax < hw - 0.14) tmp.lerp(gold, 0.8 * (1 - wr));
      if (ax > hw - 0.1 && ax < hw - 0.05) tmp.lerp(gold, 0.6 * (1 - wr));
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const stride = COLS + 1;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Seen from above (+Y): a -> c -> d is counter-clockwise when z grows toward the viewer.
      idx.push(a, c, b, b, c, d);
    }
  }
  // Skirt: a strip from each edge down to the floor, so the runner has a visible thickness.
  const skirtStart = pos.length / 3;
  for (const i of [0, COLS]) {
    for (let j = 0; j <= ROWS; j++) {
      const k = (j * stride + i) * 3;
      pos.push(pos[k] as number, pos[k + 1] as number, pos[k + 2] as number);
      col.push(base.r * 0.5, base.g * 0.5, base.b * 0.5);
      pos.push(pos[k] as number, -top, pos[k + 2] as number);
      col.push(base.r * 0.35, base.g * 0.35, base.b * 0.35);
    }
  }
  for (let s = 0; s < 2; s++) {
    for (let j = 0; j < ROWS; j++) {
      const a = skirtStart + s * (ROWS + 1) * 2 + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Left edge faces -X, right edge faces +X.
      if (s === 0) idx.push(a, b, c, c, b, d);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  const p = new Parts();
  p.addPainted(g);
  // Fringe: short bone tassels along both ends.
  for (const end of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const x = -hw + 0.06 + (i * (w - 0.12)) / 11;
      const lenT = 0.1 + 0.05 * hash3(x * 7, end, 1);
      p.flat(0.018, 0.012, lenT, x, 0.002, end * (len / 2 + lenT / 2 - 0.01), KIT.bone);
    }
  }
  return p.build();
}
