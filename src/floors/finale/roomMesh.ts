// Procedural clay shell of the Operating Theater: a tiled floor, tiled wainscot under plastered walls, a ceiling,
// skirting, a chair rail, crown trim, corner posts, ceiling beams, sagging ceiling cables and a surgical lamp.
// Everything is merged into two geometries with vertex colours: the shell, and the walls (grout, tiled wainscot and
// plaster), which take tile-theater.webp once it has loaded. The floor panel with the flagstone is laid over the floor tiles.
// Surfaces face inward. The room is centred on the origin, the floor at y = 0 (the layout's ROOM).
// Variation is a pure function of position: no Math.random, so the room looks the same on every visit.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../shared/clayKit';

export interface RoomSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const TILE = 0.5;
const GAP = 0.03;
const WAINSCOT = 1.5;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Slow, smooth 0..1 noise for stains and patches. */
function patch(x: number, y: number, z: number): number {
  return 0.5 + 0.25 * Math.sin(x * 1.3 + Math.sin(z * 0.9 + y)) + 0.25 * Math.sin(z * 1.7 - Math.sin(x * 0.8) + y * 0.6);
}

/** Collects indexed quads with per-vertex colours. */
class Mesher {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  private vertex(p: THREE.Vector3, c: THREE.Color): number {
    const i = this.positions.length / 3;
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(c.r, c.g, c.b);
    return i;
  }

  /** One flat quad with its own four vertices, wound so the front faces `normal`. */
  tile(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, normal: THREE.Vector3): void {
    const ia = this.vertex(a, color);
    const ib = this.vertex(b, color);
    const ic = this.vertex(c, color);
    const id = this.vertex(d, color);
    this.tri(ia, ib, ic, a, b, c, normal);
    this.tri(ia, ic, id, a, c, d, normal);
  }

  private tri(i: number, j: number, k: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3): void {
    const cross = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (cross.dot(n) >= 0) this.indices.push(i, j, k);
    else this.indices.push(i, k, j);
  }

  /**
   * A shared-vertex grid (smooth normals) of nu by nv quads from `o` along `u` and `v`.
   * Each vertex is pushed along `normal` by `push(x, y, z)` metres and coloured by `shade`.
   */
  grid(
    o: THREE.Vector3,
    u: THREE.Vector3,
    v: THREE.Vector3,
    nu: number,
    nv: number,
    normal: THREE.Vector3,
    push: (x: number, y: number, z: number) => number,
    shade: (x: number, y: number, z: number) => THREE.Color,
  ): void {
    const base = this.positions.length / 3;
    const p = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        p.copy(o).addScaledVector(u, i / nu).addScaledVector(v, j / nv);
        p.addScaledVector(normal, push(p.x, p.y, p.z));
        const c = shade(p.x, p.y, p.z);
        this.positions.push(p.x, p.y, p.z);
        this.colors.push(c.r, c.g, c.b);
      }
    }
    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    const pc = new THREE.Vector3();
    const at = (i: number, j: number, out: THREE.Vector3): THREE.Vector3 => {
      const k = (base + j * (nu + 1) + i) * 3;
      return out.set(this.positions[k] as number, this.positions[k + 1] as number, this.positions[k + 2] as number);
    };
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        const b = a + 1;
        const c = a + nu + 1;
        const d = c + 1;
        this.tri(a, b, d, at(i, j, pa), at(i + 1, j, pb), at(i + 1, j + 1, pc), normal);
        this.tri(a, d, c, at(i, j, pa), at(i + 1, j + 1, pb), at(i, j + 1, pc), normal);
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

const col = (hex: number, k = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(k);

/** The room as two geometries. `walls` is the part that takes the wall texture. */
export interface RoomGeometries {
  readonly shell: THREE.BufferGeometry;
  readonly walls: THREE.BufferGeometry;
}

/** Builds floor, wainscot, walls, ceiling and everything fixed to them. */
export function buildRoomGeometry(room: RoomSize): RoomGeometries {
  const { width: W, depth: D, height: H } = room;
  const hw = W / 2;
  const hd = D / 2;
  const m = new Mesher();
  const wm = new Mesher(); // the walls
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const UP = V(0, 1, 0);
  const DOWN = V(0, -1, 0);

  // ---- floor: dark grout plane under bone tiles, with a few blood stains around the table ----
  m.tile(V(-hw, 0, -hd), V(-hw, 0, hd), V(hw, 0, hd), V(hw, 0, -hd), col(KIT.bloodDark, 0.35), UP);
  const nx = Math.round(W / TILE);
  const nz = Math.round(D / TILE);
  const tint = new THREE.Color();
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = -hw + i * TILE + GAP / 2;
      const x1 = x0 + TILE - GAP;
      const z0 = -hd + j * TILE + GAP / 2;
      const z1 = z0 + TILE - GAP;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const h = hash3(i, 0.5, j);
      const y = 0.003 + h * 0.006;
      const edge = Math.min(hw - Math.abs(cx), hd - Math.abs(cz));
      let k = (0.82 + 0.28 * h) * (1 - 0.35 * Math.exp(-edge * 1.6)) * (0.9 + 0.2 * patch(cx, 0, cz));
      if ((i + j) % 2 === 0) k *= 0.9;
      tint.set(KIT.bone).multiplyScalar(k);
      // Blood around the table: only where a slow noise is high, so it reads as stains, not a circle.
      const nearTable = Math.hypot(cx * 0.8, cz * 0.45);
      const stain = smooth(0.62, 0.8, patch(cx * 1.7, 3, cz * 1.7)) * smooth(2.4, 0.6, nearTable);
      tint.lerp(col(KIT.blood, 0.8), stain * 0.85);
      m.tile(V(x0, y + h * 0.004, z0), V(x0, y, z1), V(x1, y + h * 0.004, z1), V(x1, y, z0), tint.clone(), UP);
    }
  }

  // ---- walls: grout plane and tiles up to the chair rail, plastered above ----
  interface Wall {
    o: THREE.Vector3; // start of the wall at floor level
    u: THREE.Vector3; // along the wall, full length
    n: THREE.Vector3; // inward normal
  }
  const walls: Wall[] = [
    { o: V(-hw, 0, -hd), u: V(W, 0, 0), n: V(0, 0, 1) }, // north
    { o: V(hw, 0, hd), u: V(-W, 0, 0), n: V(0, 0, -1) }, // south
    { o: V(-hw, 0, hd), u: V(0, 0, -D), n: V(1, 0, 0) }, // west
    { o: V(hw, 0, -hd), u: V(0, 0, D), n: V(-1, 0, 0) }, // east
  ];
  for (const w of walls) {
    const len = w.u.length();
    const dir = w.u.clone().normalize();
    // Grout.
    wm.tile(w.o.clone(), w.o.clone().addScaledVector(w.u, 1), w.o.clone().addScaledVector(w.u, 1).setY(WAINSCOT), w.o.clone().setY(WAINSCOT), col(KIT.bloodDark, 0.3), w.n);
    // Tiles.
    const cols = Math.round(len / TILE);
    const rows = Math.round(WAINSCOT / TILE);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const a = w.o.clone().addScaledVector(dir, c * TILE + GAP / 2).setY(r * TILE + GAP / 2);
        const b = a.clone().addScaledVector(dir, TILE - GAP);
        const d = a.clone().setY(a.y + TILE - GAP);
        const cc = b.clone().setY(d.y);
        const off = h3(a, 7) * 0.006;
        for (const q of [a, b, cc, d]) q.addScaledVector(w.n, 0.004 + off);
        const h = hash3(c, r + 0.5, len);
        tint.set(KIT.bone).lerp(col(KIT.verdigris), 0.5).multiplyScalar(0.7 + 0.25 * h);
        const bottom = Math.exp(-(r * TILE) * 1.2);
        tint.multiplyScalar(1 - 0.25 * bottom);
        if (h > 0.94) tint.lerp(col(KIT.bloodDark), 0.4); // a cracked, stained tile
        wm.tile(a, b, cc, d, tint.clone(), w.n);
      }
    }
    // Plaster above, a smooth grid with soft bumps and colour that darkens toward the ceiling.
    const plasterH = H - WAINSCOT;
    wm.grid(
      w.o.clone().setY(WAINSCOT),
      w.u.clone(),
      V(0, plasterH, 0),
      Math.round(len / 0.5),
      Math.round(plasterH / 0.5),
      w.n,
      (x, y, z) => 0.016 * (patch(x * 2.3, y * 2.1, z * 2.3) - 0.5) + 0.006 * (hash3(x, y, z) - 0.5),
      (x, y, z) => {
        const k = (0.85 + 0.3 * patch(x * 0.7, y * 0.5, z * 0.7)) * (1 - 0.35 * smooth(2.4, H, y)) * (0.94 + 0.12 * hash3(x, y, z));
        return col(KIT.verdigris, k);
      },
    );
  }

  // ---- ceiling: a grid of dull plaster ----
  m.grid(
    V(-hw, H, -hd),
    V(W, 0, 0),
    V(0, 0, D),
    Math.round(W),
    Math.round(D),
    DOWN,
    (x, y, z) => 0.02 * (patch(x * 1.9, y, z * 1.9) - 0.5),
    (x, _y, z) => col(KIT.verdigris, (0.5 + 0.2 * patch(x * 0.6, 1, z * 0.6)) * (0.93 + 0.14 * hash3(x, 9, z))),
  );

  const p = new Parts();
  p.addPainted(m.geometry());

  // ---- trim ----
  const sk = 0.14;
  // Skirting and chair rail on the four walls, then crown trim under the ceiling.
  for (const z of [-hd, hd]) {
    const s = z < 0 ? 1 : -1;
    p.box(W, sk, 0.05, 0, sk / 2, z + s * 0.025, KIT.wood, 0.01);
    p.box(W, 0.06, 0.07, 0, WAINSCOT + 0.03, z + s * 0.035, KIT.wood, 0.012);
    p.box(W, 0.12, 0.1, 0, H - 0.06, z + s * 0.05, KIT.wood, 0.015);
  }
  for (const x of [-hw, hw]) {
    const s = x < 0 ? 1 : -1;
    p.box(0.05, sk, D, x + s * 0.025, sk / 2, 0, KIT.wood, 0.01);
    p.box(0.07, 0.06, D, x + s * 0.035, WAINSCOT + 0.03, 0, KIT.wood, 0.012);
    p.box(0.1, 0.12, D, x + s * 0.05, H - 0.06, 0, KIT.wood, 0.015);
  }
  // Corner posts.
  for (const x of [-hw + 0.1, hw - 0.1]) for (const z of [-hd + 0.1, hd - 0.1]) p.box(0.2, H, 0.2, x, H / 2, z, KIT.ironLight, 0.02);

  // ---- ceiling beams: five across, two along, bevelled and a little crooked ----
  const beamH = 0.32;
  const beamY = H - beamH / 2;
  for (const z of [-4.5, -2.25, 0, 2.25, 4.5]) p.box(W - 0.3, beamH, 0.28, 0, beamY, z, KIT.wood, 0.03);
  for (const x of [-3.5, 3.5]) p.box(0.28, beamH * 0.8, D - 0.3, x, H - (beamH * 0.8) / 2 - 0.0, 0, KIT.wood, 0.03);
  // Iron straps where beams cross.
  for (const z of [-4.5, -2.25, 0, 2.25, 4.5]) for (const x of [-3.5, 3.5]) p.box(0.34, 0.05, 0.34, x, H - beamH - 0.01, z, KIT.iron, 0.01);

  // ---- cables and a pipe along the ceiling, sagging between the beams ----
  const sagRun = (x: number, y: number, r: number, color: number): void => {
    const pts: THREE.Vector3[] = [];
    const stops = [-5.8, -4.5, -2.25, 0, 2.25, 4.5, 5.8];
    stops.forEach((z, i) => {
      pts.push(V(x + 0.04 * Math.sin(i * 2.1), y, z));
      if (i < stops.length - 1) pts.push(V(x + 0.05 * Math.sin(i * 1.3 + 1), y - 0.17, (z + (stops[i + 1] as number)) / 2));
    });
    p.tube(pts, r, color, 36, 4);
  };
  sagRun(-1.2, H - beamH - 0.06, 0.03, KIT.blood);
  sagRun(-1.45, H - beamH - 0.05, 0.022, KIT.verdigris);
  sagRun(1.6, H - beamH - 0.06, 0.03, KIT.bloodDark);
  sagRun(5.4, H - beamH - 0.03, 0.04, KIT.ironLight);
  sagRun(-5.4, H - beamH - 0.03, 0.04, KIT.ironLight);
  // A cross run of pipe along the north wall with brackets.
  p.add(new THREE.CylinderGeometry(0.05, 0.05, W - 0.4, 8, 1).rotateZ(Math.PI / 2).translate(0, H - 0.5, -hd + 0.12), KIT.ironLight, { wobble: 0.002 });
  for (const x of [-5, -2.5, 0, 2.5, 5]) p.box(0.05, 0.1, 0.1, x, H - 0.5, -hd + 0.07, KIT.iron, 0.008);

  // ---- surgical lamp over the table: a chain, an arm and a dished shade ----
  p.add(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 5, 1).translate(0, H - 0.65, 0), KIT.ironLight, { wobble: 0 });
  p.add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 8, 1).translate(0, H - 0.3, 0), KIT.iron);
  p.add(new THREE.CylinderGeometry(0.2, 0.5, 0.16, 14, 1).translate(0, H - 0.98, 0), KIT.boneDark, { wobble: 0.003 });
  p.lump(0.09, 1, 0.6, 1, 0, H - 1.08, 0, KIT.amber, 1);

  const pw = new Parts();
  pw.addPainted(wm.geometry());
  return { shell: p.build(), walls: pw.build() };
}

function h3(v: THREE.Vector3, k: number): number {
  return hash3(v.x * k, v.y * k, v.z * k);
}
