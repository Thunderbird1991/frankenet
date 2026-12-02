// Procedural clay stone blocks for Floor 1. The walls are drawn as ONE InstancedMesh of hand-pressed blocks (a shared
// unit box, scaled and tilted a little per block, with a stone colour per instance) laid in running bond on the
// wall faces, plus the backing wall the mortar shows through. Block size, tilt, depth and colour are pure functions of
// the block position (no Math.random), so the walls look the same on every visit.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../shared/clayKit';
import type { WallFace } from './shellPlan';

const ROW = 0.53;
const MORTAR = 0.03;
const PLINTH = 0.16;
const CORNICE = 0.14;

export interface BlockPlacement {
  readonly matrix: THREE.Matrix4;
  readonly color: THREE.Color;
}

/** Stone colour: bruised purple clay, lighter and darker blocks, some verdigris moss and the odd old stain. */
export function stoneColor(a: number, b: number, c: number): THREE.Color {
  const col = new THREE.Color(KIT.purple).multiplyScalar(0.85 + 0.85 * a);
  if (b > 0.88) col.lerp(new THREE.Color(KIT.verdigrisDark), 0.45);
  else if (c > 0.94) col.lerp(new THREE.Color(KIT.bloodDark), 0.5);
  return col;
}

/** Lays blocks on one face in running bond, from just above the plinth to just below the cornice. */
export function layBlocks(face: WallFace, wallHeight: number, out: BlockPlacement[]): void {
  const y0 = PLINTH;
  const y1 = wallHeight - CORNICE;
  const rows = Math.max(1, Math.round((y1 - y0) / ROW));
  const rowH = (y1 - y0) / rows;
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const axis = face.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  for (let r = 0; r < rows; r++) {
    let cursor = face.from;
    // Every other row starts half a block in, so the joints do not line up.
    let first = r % 2 === 1 ? 0.35 + 0.3 * hash3(face.at, r, face.from) : 0;
    while (cursor < face.to - 1e-4) {
      const h = hash3(face.at * 1.3 + cursor, r + 0.5, face.axis === 'x' ? 1 : 2);
      let len = first > 0 ? first : 0.85 + 0.65 * h;
      first = 0;
      if (face.to - (cursor + len) < 0.35) len = face.to - cursor;
      const mid = cursor + len / 2;
      const h2 = hash3(mid, r * 1.7, face.at);
      const h3 = hash3(mid * 2.1, r, face.at + 3);
      const proud = 0.035 + 0.04 * h2;
      const l = Math.max(0.05, len - MORTAR);
      const hgt = rowH - MORTAR + (h3 - 0.5) * 0.03;
      const y = y0 + (r + 0.5) * rowH;
      const depth = proud * face.normal;
      if (face.axis === 'x') p.set(face.at + depth / 2 - 0.005 * face.normal, y, mid);
      else p.set(mid, y, face.at + depth / 2 - 0.005 * face.normal);
      // A slight tilt about the wall normal, like a block pressed in by hand.
      q.setFromAxisAngle(axis, (h3 - 0.5) * 0.03);
      if (face.axis === 'x') s.set(proud, hgt, l);
      else s.set(l, hgt, proud);
      out.push({ matrix: new THREE.Matrix4().compose(p, q, s), color: stoneColor(h2, h3, hash3(mid, y, face.at)) });
      cursor += len;
    }
  }
}

/** All the blocks of a set of faces. */
export function layWall(faces: readonly WallFace[], wallHeight: number): BlockPlacement[] {
  const out: BlockPlacement[] = [];
  for (const f of faces) layBlocks(f, wallHeight, out);
  return out;
}

/** The shared block: a plain unit box. Each instance scales it. */
export function buildUnitBlockGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1);
}

/** Writes placements into an InstancedMesh (matrices and colours). */
export function fillInstances(mesh: THREE.InstancedMesh, placements: readonly BlockPlacement[]): void {
  placements.forEach((b, i) => {
    mesh.setMatrixAt(i, b.matrix);
    mesh.setColorAt(i, b.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** Wall height facts the shell and the closure share. */
export const WALL_TRIM = Object.freeze({ plinth: PLINTH, cornice: CORNICE });

/**
 * A stone plug for an archway nobody can enter: a recessed slab with blocks on its hall side.
 * Local frame: the layout's closure box (centre of a width x height x 0.27 box). The front stays 2.5 cm behind the
 * archway's header, so the arch frames the plug instead of fighting it.
 */
export function buildClosureGeometry(width: number, height: number): THREE.BufferGeometry {
  const p = new Parts();
  const slabFront = 0.085;
  p.flat(width, height, 0.22, 0, 0, slabFront - 0.11, new THREE.Color(KIT.purple).multiplyScalar(0.5).getHex());
  const rows = Math.round((height - PLINTH - CORNICE) / ROW);
  const rowH = (height - PLINTH - CORNICE) / rows;
  for (let r = 0; r < rows; r++) {
    let x = -width / 2;
    let first = r % 2 === 1 ? 0.4 : 0;
    while (x < width / 2 - 1e-4) {
      const h = hash3(x * 3, r, 9.1);
      let len = first > 0 ? first : 0.85 + 0.6 * h;
      first = 0;
      if (width / 2 - (x + len) < 0.35) len = width / 2 - x;
      const col = stoneColor(h, hash3(x, r, 1), hash3(r, x, 5)).getHex();
      p.flat(len - MORTAR, rowH - MORTAR, 0.045, x + len / 2, -height / 2 + PLINTH + (r + 0.5) * rowH, slabFront + 0.0225 - 0.005, col);
      x += len;
    }
  }
  return p.build();
}
