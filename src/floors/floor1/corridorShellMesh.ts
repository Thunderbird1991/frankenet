// Procedural clay shell of Floor 1: flagstone floor, plaster ceiling, the backing wall under the stone blocks,
// plinth and cornice trim, the plaques around the door text, and the stone surround of every door.
// Merged into ONE geometry with vertex colours, so all of it is one draw call.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../finale/clayKit';
import { CORRIDOR_X, CORRIDORS, END_Z } from './layout';
import { DOOR_OPENING, DOOR_PLATE, TRIM_FACES, WALKABLE, WALL_HEIGHT } from './shellPlan';
import type { Rect, WallFace } from './shellPlan';
import { WALL_TRIM } from './stoneWallMesh';

const TILE = 0.5;
const GAP = 0.03;

/** Flat quads with their own vertices (flat shading), collected into one indexed geometry. */
class Quads {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** Corners go round the quad. `up` is true for a quad that faces +Y, false for -Y (the ceiling). */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, up: boolean): void {
    const i = this.pos.length / 3;
    for (const p of [a, b, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(color.r, color.g, color.b);
    }
    // The corners are given counter-clockwise seen from above (+Y). Flip them for a ceiling.
    if (up) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Distance from a point to the nearest edge of a rectangle (inside it). */
function edgeDistance(r: Rect, x: number, z: number): number {
  return Math.min(x - r.minX, r.maxX - x, z - r.minZ, r.maxZ - z);
}

function floorAndCeiling(q: Quads): void {
  const tint = new THREE.Color();
  for (const r of WALKABLE) {
    // Grout under the flagstones, one dark quad per area. Corners go counter-clockwise seen from above.
    q.quad(V(r.minX, 0, r.maxZ), V(r.maxX, 0, r.maxZ), V(r.maxX, 0, r.minZ), V(r.minX, 0, r.minZ), new THREE.Color(KIT.black), true);
    const nx = Math.round((r.maxX - r.minX) / TILE);
    const nz = Math.round((r.maxZ - r.minZ) / TILE);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x0 = r.minX + i * TILE + GAP / 2;
        const x1 = x0 + TILE - GAP;
        const z0 = r.minZ + j * TILE + GAP / 2;
        const z1 = z0 + TILE - GAP;
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;
        const h = hash3(cx * 3.1, 0.5, cz * 2.7);
        const y = 0.004 + h * 0.008;
        const edge = edgeDistance(r, cx, cz);
        const k = (0.7 + 0.45 * h) * (1 - 0.3 * Math.exp(-edge * 1.8));
        tint.set(KIT.purple).lerp(new THREE.Color(KIT.boneDark), 0.35).multiplyScalar(k);
        if (hash3(cx, 7, cz) > 0.93) tint.lerp(new THREE.Color(KIT.verdigrisDark), 0.4);
        // Counter-clockwise seen from above: (x0,z1) -> (x1,z1) -> (x1,z0) -> (x0,z0).
        q.quad(V(x0, y, z1), V(x1, y + h * 0.004, z1), V(x1, y, z0), V(x0, y + h * 0.004, z0), tint.clone(), true);
      }
    }
    // Ceiling: 1 m plaster cells, a little darker toward the walls.
    const cnx = Math.round(r.maxX - r.minX);
    const cnz = Math.max(1, Math.round(r.maxZ - r.minZ));
    const cw = (r.maxX - r.minX) / cnx;
    const cd = (r.maxZ - r.minZ) / cnz;
    for (let i = 0; i < cnx; i++) {
      for (let j = 0; j < cnz; j++) {
        const x0 = r.minX + i * cw;
        const z0 = r.minZ + j * cd;
        const h = hash3(x0 * 1.9, 3.3, z0 * 1.7);
        const k = (0.38 + 0.2 * h) * (1 - 0.25 * Math.exp(-edgeDistance(r, x0 + cw / 2, z0 + cd / 2) * 1.5));
        tint.set(KIT.purple).multiplyScalar(k);
        q.quad(V(x0, WALL_HEIGHT, z0 + cd), V(x0 + cw, WALL_HEIGHT, z0 + cd), V(x0 + cw, WALL_HEIGHT, z0), V(x0, WALL_HEIGHT, z0), tint.clone(), false);
      }
    }
  }
}

/** A box along a wall face: `proud` metres out from the face, `height` tall, centred at height `y`. */
function trimBox(p: Parts, f: WallFace, y: number, height: number, proud: number, color: number): void {
  const len = f.to - f.from;
  const mid = (f.from + f.to) / 2;
  const off = f.at + (f.normal * proud) / 2 - 0.005 * f.normal;
  if (f.axis === 'x') p.flat(proud, height, len, off, y, mid, color);
  else p.flat(len, height, proud, mid, y, off, color);
}

/** Floor, ceiling, backing walls, trim and door surrounds. `walls` are the visible collider boxes (not the end walls). */
export function buildCorridorShellGeometry(walls: readonly Rect[]): THREE.BufferGeometry {
  const q = new Quads();
  floorAndCeiling(q);
  const p = new Parts();
  p.addPainted(q.geometry());

  // Backing wall: the mortar that shows between the blocks. Same boxes as the colliders.
  const mortar = new THREE.Color(KIT.purple).multiplyScalar(0.5).getHex();
  for (const w of walls) {
    p.flat(w.maxX - w.minX, WALL_HEIGHT, w.maxZ - w.minZ, (w.minX + w.maxX) / 2, WALL_HEIGHT / 2, (w.minZ + w.maxZ) / 2, mortar);
  }

  // Plinth and cornice along every face.
  for (const f of TRIM_FACES) {
    trimBox(p, f, WALL_TRIM.plinth / 2, WALL_TRIM.plinth, 0.08, KIT.ironLight);
    trimBox(p, f, WALL_HEIGHT - WALL_TRIM.cornice / 2, WALL_TRIM.cornice, 0.09, KIT.wood);
  }

  for (const c of CORRIDORS) {
    const x = CORRIDOR_X[c];
    // Frame around the door text plate on the end wall: four stone rails, proud of the wall. The plate sits inside.
    const pw = DOOR_PLATE.w / 2 + 0.04;
    const ph = DOOR_PLATE.h / 2 + 0.04;
    const rz = END_Z + 0.025;
    p.flat(pw * 2 + 0.1, 0.06, 0.05, x, DOOR_PLATE.y + ph, rz, KIT.ironLight);
    p.flat(pw * 2 + 0.1, 0.06, 0.05, x, DOOR_PLATE.y - ph, rz, KIT.ironLight);
    p.flat(0.06, ph * 2, 0.05, x - pw, DOOR_PLATE.y, rz, KIT.ironLight);
    p.flat(0.06, ph * 2, 0.05, x + pw, DOOR_PLATE.y, rz, KIT.ironLight);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) p.flat(0.08, 0.08, 0.06, x + sx * pw, DOOR_PLATE.y + sy * ph, rz, KIT.gold);
    // The wall above the door: a plaster panel the plate hangs on, a little lighter than the stone.
    p.flat(DOOR_OPENING + 0.5, WALL_HEIGHT - 2.55 - WALL_TRIM.cornice, 0.01, x, (WALL_HEIGHT - WALL_TRIM.cornice + 2.55) / 2, END_Z + 0.005, KIT.boneDark);
  }
  return p.build();
}
