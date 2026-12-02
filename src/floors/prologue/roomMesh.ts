// Procedural clay shell of the Cable Crypt (Prologue): pillowy flagstones, wood panelling under stone block walls,
// a plank ceiling on beams, trim, pipes, cable runs, cables lying on the floor and the dark corridor behind the
// crypt door. The room is three meshes with vertex colours: the shell (panels, ceiling, trim, pipes, corridor), the
// stone walls and the floor. The walls and the floor are separate so each can carry its own texture.
// Without textures they are rounded stones. With brick-crypt.webp and floor-flagstone.webp they become smooth lumpy
// surfaces that the textures draw their own bricks and flagstones on, tinted by the vertex colours.
// Surfaces face inward. The room is centred on the origin with the floor at y = 0 (the layout's ROOM).
// Stones and planks are small grids pushed outwards in the middle, so each one reads as a lump of pressed clay.
// Variation is a pure function of position and index: no Math.random, so the room looks the same on every visit.
import * as THREE from 'three';
import { TILE_METRES } from '../shared/artTextures';
import { hash3, KIT, Parts, triplanarUv } from '../shared/clayKit';

export interface RoomSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** The doorway in the north wall, in world x, with its height. */
export interface DoorOpening {
  readonly x0: number;
  readonly x1: number;
  readonly height: number;
}

/** Length of the dark corridor behind the north wall, from the room's inner face. */
export const PASSAGE_LENGTH = 4.3;

/** Bump-map uv per metre in clayKit's box projection. The textures are tiled relative to it. */
const UV_PER_METRE = 1.1;
/** One brick texture tile covers this many metres. All room textures repeat once every 2 m. */
export const BRICK_TILE_M = TILE_METRES;
/** One floor texture tile covers this many metres. */
export const FLOOR_TILE_M = TILE_METRES;
/** Value for `texture.repeat` so one tile covers `metres`. */
export const tileRepeat = (metres: number): number => 1 / (metres * UV_PER_METRE);

const GAP = 0.03;
const PANEL_TOP = 1.0;
const RAIL_Y = 1.03;
const STONE_FROM = 1.06;
/** Course edges of the stone wall. The third edge is the top of the doorway. */
const COURSES = [STONE_FROM, 1.44, 1.82, 2.2, 2.7] as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Slow, smooth 0..1 noise for stains and patches. */
function patch(x: number, y: number, z: number): number {
  return 0.5 + 0.25 * Math.sin(x * 1.3 + Math.sin(z * 0.9 + y)) + 0.25 * Math.sin(z * 1.7 - Math.sin(x * 0.8) + y * 0.6);
}

const col = (hex: number, k = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Stone and plank base colours, all derived from the Palette through the kit. */
const STONE = new THREE.Color(KIT.blood).lerp(new THREE.Color(KIT.purple), 0.4).multiplyScalar(1.15);
const FLAG = new THREE.Color(KIT.purple).lerp(new THREE.Color(KIT.bone), 0.16);
const GROUT = col(KIT.black, 1);
/**
 * Tints for the textured surfaces. The textures carry the colour (red clay bricks, grey flagstones), so these stay close to
 * white and only lean toward the palette. They multiply the texture.
 */
const WALL_TINT = new THREE.Color(0xffffff).lerp(new THREE.Color(KIT.purple), 0.18);
const MOSS_TINT = new THREE.Color(0xffffff).lerp(new THREE.Color(KIT.verdigris), 0.7).multiplyScalar(0.7);
const FLOOR_TINT = new THREE.Color(0xffffff).lerp(new THREE.Color(KIT.purple), 0.55).multiplyScalar(1.5);

/** Splits [0, len] into blocks of 0.7..1.3 m, the first one starting off the edge, so rows break joints. */
function courseRun(len: number, seed: number, min = 0.7, spread = 0.6): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  let s = -hash3(seed, 1, 2) * min;
  for (let k = 0; s < len - 0.05; k++) {
    let e = s + min + spread * hash3(seed, k, 7);
    if (len - e < 0.4) e = len;
    const a = Math.max(0, s);
    const b = Math.min(len, e);
    if (b - a > 0.15) out.push([a, b]);
    s = e;
  }
  return out;
}

/** The parts of [0, len] left after cutting out [h0, h1]. Pieces shorter than `min` are dropped. */
function without(a: number, b: number, h0: number, h1: number, min = 0.12): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  if (b <= h0 || a >= h1) return [[a, b]];
  if (h0 - a > min) out.push([a, h0]);
  if (b - h1 > min) out.push([h1, b]);
  return out;
}

/** Collects indexed grids with per-vertex colours. */
class Mesher {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  /**
   * A grid of nu by nv quads from `o` along `u` and `v`, facing `n`. Each vertex is pushed along `n` by
   * `push(s, t)` metres and coloured by `shade(s, t, point)`. (s, t) run 0..1 across the grid.
   */
  surface(
    o: THREE.Vector3,
    u: THREE.Vector3,
    v: THREE.Vector3,
    n: THREE.Vector3,
    nu: number,
    nv: number,
    push: (s: number, t: number, p: THREE.Vector3) => number,
    shade: (s: number, t: number, p: THREE.Vector3) => THREE.Color,
  ): void {
    const base = this.positions.length / 3;
    const p = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const s = i / nu;
        const t = j / nv;
        p.copy(o).addScaledVector(u, s).addScaledVector(v, t);
        p.addScaledVector(n, push(s, t, p));
        const c = shade(s, t, p);
        this.positions.push(p.x, p.y, p.z);
        this.colors.push(c.r, c.g, c.b);
      }
    }
    // (b - a) x (d - a) points along u x v, so the winding follows the side that faces `n`.
    const forward = new THREE.Vector3().crossVectors(u, v).dot(n) > 0;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        const b = a + 1;
        const c = a + nu + 1;
        const d = c + 1;
        if (forward) this.indices.push(a, b, d, a, d, c);
        else this.indices.push(a, d, b, a, c, d);
      }
    }
  }

  /** One flat quad. */
  flat(o: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, color: THREE.Color): void {
    this.surface(o, u, v, n, 1, 1, () => 0, () => color);
  }

  /**
   * One stone, plank or flagstone: a grid inset by half a joint, pushed out in the middle (a pillow) and
   * shaded darker toward its edges, so the joints read as shadow.
   */
  pillow(o: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, bulge: number, color: THREE.Color): void {
    const nu = Math.min(4, Math.max(2, Math.round(u.length() / 0.45)));
    const nv = Math.min(4, Math.max(2, Math.round(v.length() / 0.45)));
    const tint = new THREE.Color();
    this.surface(
      o,
      u,
      v,
      n,
      nu,
      nv,
      (s, t) => 0.006 + bulge * Math.pow(Math.sin(Math.PI * s) * Math.sin(Math.PI * t), 0.6),
      (s, t, p) => {
        const k = (0.78 + 0.3 * Math.sin(Math.PI * s) * Math.sin(Math.PI * t)) * (0.95 + 0.1 * hash3(p.x, p.y, p.z));
        return tint.copy(color).multiplyScalar(k).clone();
      },
    );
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

interface Wall {
  /** Start of the wall at floor level. */
  readonly o: THREE.Vector3;
  /** Along the wall, full length. */
  readonly u: THREE.Vector3;
  /** Inward normal. */
  readonly n: THREE.Vector3;
  readonly id: number;
}

/** The four wall frames, with the doorway in the north wall (id 1). */
function roomWalls(room: RoomSize): Wall[] {
  const { width: W, depth: D } = room;
  const hw = W / 2;
  const hd = D / 2;
  return [
    { o: V(-hw, 0, -hd), u: V(W, 0, 0), n: V(0, 0, 1), id: 1 }, // north, with the doorway
    { o: V(hw, 0, hd), u: V(-W, 0, 0), n: V(0, 0, -1), id: 2 }, // south
    { o: V(-hw, 0, hd), u: V(0, 0, -D), n: V(1, 0, 0), id: 3 }, // west
    { o: V(hw, 0, -hd), u: V(0, 0, D), n: V(-1, 0, 0), id: 4 }, // east
  ];
}

/** The doorway as a hole in wall-local metres: [from, to, height], or null for the other walls. */
const holeOf = (w: Wall, room: RoomSize, door: DoorOpening): readonly [number, number, number] | null =>
  w.id === 1 ? [door.x0 + room.width / 2, door.x1 + room.width / 2, door.height] : null;

const wallAt = (w: Wall, s: number, y: number): THREE.Vector3 => w.o.clone().addScaledVector(w.u.clone().normalize(), s).setY(y);

/** The grout plane behind the walls and the wood panelling below the chair rail. These are part of the shell. */
function wallShell(m: Mesher, w: Wall, H: number, hole: readonly [number, number, number] | null): void {
  const len = w.u.length();
  const dir = w.u.clone().normalize();

  // Grout plane behind everything, with the doorway left open so the corridor behind it can be seen.
  const grout = GROUT.clone().multiplyScalar(0.8);
  const rects: Array<readonly [number, number, number]> = hole ? [[0, hole[0], 0], [hole[1], len, 0], [hole[0], hole[1], hole[2]]] : [[0, len, 0]];
  for (const [s0, s1, y0] of rects) m.flat(wallAt(w, s0, y0), dir.clone().multiplyScalar(s1 - s0), V(0, H - y0, 0), w.n, grout);

  // Wood panelling below the chair rail: vertical planks, one per 0.2 m so the doorway edges fall between planks.
  const planks = Math.round(len / 0.2);
  for (let i = 0; i < planks; i++) {
    const s0 = i * 0.2 + GAP / 2;
    const s1 = (i + 1) * 0.2 - GAP / 2;
    if (hole && s1 > hole[0] && s0 < hole[1]) continue;
    const h = hash3(i, w.id, 3);
    const base = col(KIT.wood, 0.75 + 0.5 * h);
    const a = wallAt(w, s0, 0.02);
    m.pillow(a, dir.clone().multiplyScalar(s1 - s0), V(0, PANEL_TOP - 0.02, 0), w.n, 0.018 + 0.012 * h, base);
  }
}

/** Stone blocks above the panelling, in staggered courses (the look without a brick texture). */
function wallBlocks(m: Mesher, w: Wall, H: number, hole: readonly [number, number, number] | null): void {
  const len = w.u.length();
  const dir = w.u.clone().normalize();
  const edges = [...COURSES, H];
  for (let r = 0; r < edges.length - 1; r++) {
    const y0 = edges[r] as number;
    const y1 = edges[r + 1] as number;
    const underHole = hole !== null && y1 <= hole[2] + 1e-6;
    for (const [a, b] of courseRun(len, r * 11 + w.id)) {
      const pieces = underHole && hole ? without(a, b, hole[0], hole[1]) : [[a, b] as const];
      for (const [pa, pb] of pieces) {
        const s0 = pa + GAP / 2;
        const s1 = pb - GAP / 2;
        const mid = wallAt(w, (s0 + s1) / 2, (y0 + y1) / 2);
        const h = hash3(mid.x, mid.y, mid.z);
        const base = STONE.clone().multiplyScalar(0.78 + 0.45 * h);
        // Moss in damp patches low on the wall.
        const moss = smooth(0.6, 0.85, patch(mid.x * 1.5, mid.y, mid.z * 1.5)) * (1 - smooth(1.2, 2.4, mid.y));
        base.lerp(col(KIT.verdigrisDark, 0.9), moss * 0.7);
        m.pillow(wallAt(w, s0, y0 + GAP / 2), dir.clone().multiplyScalar(s1 - s0), V(0, y1 - y0 - GAP, 0), w.n, 0.03 + 0.025 * h, base);
      }
    }
  }
}

/**
 * The same wall area as smooth, softly lumpy grids, for the brick texture to draw on. The vertex colour is a near-white
 * tint: brighter and duller patches, a cooler purple wash and damp, darker patches low on the wall.
 */
function wallPlain(m: Mesher, w: Wall, H: number, hole: readonly [number, number, number] | null): void {
  const len = w.u.length();
  const dir = w.u.clone().normalize();
  const rects: Array<readonly [number, number, number, number]> = hole
    ? [[0, hole[0], STONE_FROM, H], [hole[1], len, STONE_FROM, H], [hole[0], hole[1], hole[2], H]]
    : [[0, len, STONE_FROM, H]];
  const tint = new THREE.Color();
  for (const [s0, s1, y0, y1] of rects) {
    m.surface(
      wallAt(w, s0, y0),
      dir.clone().multiplyScalar(s1 - s0),
      V(0, y1 - y0, 0),
      w.n,
      Math.max(1, Math.round((s1 - s0) / 0.4)),
      Math.max(1, Math.round((y1 - y0) / 0.4)),
      (_s, _t, p) => 0.012 + 0.02 * (patch(p.x * 2.1, p.y * 1.9, p.z * 2.1) - 0.5) + 0.008 * (hash3(p.x, p.y, p.z) - 0.5),
      (_s, _t, p) => {
        const k = (0.85 + 0.35 * patch(p.x * 0.8, p.y * 0.6, p.z * 0.8)) * (0.94 + 0.12 * hash3(p.x, p.y, p.z));
        tint.copy(WALL_TINT).multiplyScalar(k);
        const moss = smooth(0.6, 0.85, patch(p.x * 1.5, p.y, p.z * 1.5)) * (1 - smooth(1.2, 2.4, p.y));
        tint.lerp(MOSS_TINT, moss * 0.6);
        return tint.clone();
      },
    );
  }
}

/** The shell: floor grout, wall grout and panelling, ceiling, the corridor behind the door and everything fixed to the room. */
export function buildRoomShellGeometry(room: RoomSize, door: DoorOpening): THREE.BufferGeometry {
  const { width: W, depth: D, height: H } = room;
  const hw = W / 2;
  const hd = D / 2;
  const m = new Mesher();
  const UP = V(0, 1, 0);
  const DOWN = V(0, -1, 0);

  // ---- floor: the dark grout the stones (or the floor texture) lie on ----
  m.flat(V(-hw, 0, -hd), V(W, 0, 0), V(0, 0, D), UP, GROUT.clone().multiplyScalar(0.7));

  // ---- wall grout and panelling ----
  const walls = roomWalls(room);
  for (const w of walls) wallShell(m, w, H, holeOf(w, room, door));

  // ---- ceiling: dark planks running north to south ----
  m.flat(V(-hw, H, -hd), V(W, 0, 0), V(0, 0, D), DOWN, GROUT.clone().multiplyScalar(0.7));
  const boards = Math.round(W / 0.5);
  for (let i = 0; i < boards; i++) {
    const h = hash3(i, 9, 4);
    const base = col(KIT.wood, 0.5 + 0.35 * h);
    m.pillow(V(-hw + i * 0.5 + GAP / 2, H, -hd), V(0.5 - GAP, 0, 0), V(0, 0, D), DOWN, 0.016, base);
  }

  // ---- corridor behind the doorway: dark floor, sides, roof and an end wall ----
  const pw = door.x1 - door.x0;
  const zIn = -hd;
  const zEnd = -hd - PASSAGE_LENGTH;
  const pc = (door.x0 + door.x1) / 2;
  const dark = (k: number): THREE.Color => col(KIT.purple, k);
  m.flat(V(door.x0, 0, zEnd), V(pw, 0, 0), V(0, 0, PASSAGE_LENGTH), UP, dark(0.35));
  m.flat(V(door.x0, door.height, zIn), V(pw, 0, 0), V(0, 0, -PASSAGE_LENGTH), DOWN, dark(0.3));
  m.flat(V(door.x0, 0, zIn), V(0, 0, -PASSAGE_LENGTH), V(0, door.height, 0), V(1, 0, 0), dark(0.4));
  m.flat(V(door.x1, 0, zEnd), V(0, 0, PASSAGE_LENGTH), V(0, door.height, 0), V(-1, 0, 0), dark(0.4));
  m.flat(V(door.x0, 0, zEnd), V(pw, 0, 0), V(0, door.height, 0), V(0, 0, 1), dark(0.28));

  const p = new Parts();
  p.addPainted(m.geometry());

  // ---- corridor ribs: three wooden frames, so the dark space has depth ----
  for (const z of [zIn - 1.2, zIn - 2.4, zIn - 3.6]) {
    p.box(0.1, door.height, 0.12, door.x0 + 0.05, door.height / 2, z, KIT.wood, 0.02);
    p.box(0.1, door.height, 0.12, door.x1 - 0.05, door.height / 2, z, KIT.wood, 0.02);
    p.box(pw, 0.1, 0.12, pc, door.height - 0.05, z, KIT.wood, 0.02);
  }

  // ---- trim: skirting, chair rail and crown. On the north wall they stop at the doorway ----
  const sk = 0.12;
  const run = (len: number, hole: boolean): Array<readonly [number, number]> =>
    hole ? [...without(0, len, door.x0 + hw, door.x1 + hw, 0.01)] : [[0, len]];
  for (const w of walls) {
    const len = w.u.length();
    const dir = w.u.clone().normalize();
    for (const [a, b] of run(len, w.id === 1)) {
      const c = w.o.clone().addScaledVector(dir, (a + b) / 2);
      const l = b - a;
      const across = Math.abs(dir.x) > 0.5; // runs along X
      const put = (depth: number, h: number, y: number, color: number): void => {
        const cx = c.x + w.n.x * depth / 2;
        const cz = c.z + w.n.z * depth / 2;
        if (across) p.box(l, h, depth, cx, y, cz, color, 0.012);
        else p.box(depth, h, l, cx, y, cz, color, 0.012);
      };
      put(0.06, sk, sk / 2, KIT.wood);
      put(0.08, 0.06, RAIL_Y, KIT.wood);
      put(0.1, 0.12, H - 0.06, KIT.wood);
    }
  }
  // Doorway posts, flush with the door on both sides.
  for (const x of [door.x0 - 0.07, door.x1 + 0.07]) p.box(0.14, door.height + 0.1, 0.14, x, (door.height + 0.1) / 2, -hd + 0.07, KIT.ironLight, 0.03);
  // Corner posts.
  for (const x of [-hw + 0.08, hw - 0.08]) for (const z of [-hd + 0.08, hd - 0.08]) p.box(0.16, H, 0.16, x, H / 2, z, KIT.ironLight, 0.03);

  // ---- ceiling beams across the room, with iron straps at both ends ----
  const beamH = 0.3;
  for (const z of [-2.6, -1.3, 0, 1.3]) {
    p.box(W - 0.2, beamH, 0.28, 0, H - beamH / 2, z, KIT.wood, 0.03);
    for (const x of [-hw + 0.5, hw - 0.5]) p.box(0.1, beamH + 0.04, 0.32, x, H - beamH / 2 - 0.01, z, KIT.iron, 0.012);
  }

  // ---- pipes and cable runs along the west and east walls ----
  const pipeZ = (x: number, y: number, r: number, color: number, z0 = -hd + 0.15, z1 = hd - 0.15): void => {
    p.add(new THREE.CylinderGeometry(r, r, z1 - z0, 8, 1).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2), color, { wobble: 0.002 });
  };
  const flange = (x: number, y: number, z: number, r: number, color: number): void => {
    p.add(new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.05, 8, 1).rotateX(Math.PI / 2).translate(x, y, z), color, { wobble: 0.002 });
  };
  const wx = hw - 0.1;
  pipeZ(-wx, 2.65, 0.07, KIT.ironLight);
  pipeZ(-wx + 0.02, 2.3, 0.04, KIT.verdigrisDark);
  pipeZ(wx, 2.5, 0.055, KIT.verdigris);
  for (const z of [-3, -1, 1, 3]) {
    flange(-wx, 2.65, z + 0.5, 0.07, KIT.iron);
    flange(wx, 2.5, z - 0.5, 0.055, KIT.goldDark);
    for (const x of [-hw + 0.04, hw - 0.04]) p.flat(0.06, 0.3, 0.1, x, x < 0 ? 2.5 : 2.4, z, KIT.iron);
  }
  // A vertical riser at the south end of the west pipe, with a valve wheel.
  p.add(new THREE.CylinderGeometry(0.06, 0.06, 2.65, 8, 1).translate(-wx, 1.325, hd - 0.18), KIT.ironLight, { wobble: 0.002 });
  p.add(new THREE.TorusGeometry(0.09, 0.016, 5, 10).rotateY(Math.PI / 2).translate(-wx + 0.1, 1.2, hd - 0.18), KIT.red, { wobble: 0.001 });
  p.flat(0.05, 0.05, 0.05, -wx + 0.05, 1.2, hd - 0.18, KIT.goldDark);
  // Three cables sag between the brackets along the east wall.
  const sag = (x: number, y: number, r: number, color: number): void => {
    const pts: THREE.Vector3[] = [];
    const stops = [-3.8, -2.0, 0, 2.0, 3.8];
    stops.forEach((z, i) => {
      pts.push(V(x, y, z));
      if (i < stops.length - 1) pts.push(V(x - 0.02 * Math.sin(i + 1), y - 0.16 - 0.03 * Math.sin(i * 2.1), (z + (stops[i + 1] as number)) / 2));
    });
    p.tube(pts, r, color, 32, 4);
  };
  sag(wx - 0.06, 2.2, 0.026, KIT.blood);
  sag(wx - 0.05, 2.14, 0.02, KIT.bone);
  sag(wx - 0.06, 2.08, 0.024, KIT.verdigrisDark);
  // A fuse box on the east wall with two cables dropping from it.
  p.box(0.14, 0.5, 0.42, hw - 0.07, 1.55, -1.5, KIT.iron, 0.02);
  p.flat(0.02, 0.36, 0.3, hw - 0.145, 1.55, -1.5, KIT.black);
  for (const dz of [-0.09, 0.09]) p.cyl(0.03, 0.03, 0.02, hw - 0.155, 1.65, -1.5 + dz, KIT.gold, 7);
  p.tube([V(hw - 0.08, 1.3, -1.6), V(hw - 0.2, 0.9, -1.55), V(hw - 0.15, 0.4, -1.7), V(hw - 0.45, 0.06, -1.8)], 0.022, KIT.blood, 14, 4);
  p.tube([V(hw - 0.08, 1.3, -1.4), V(hw - 0.12, 0.8, -1.35), V(hw - 0.3, 0.3, -1.1), V(hw - 0.7, 0.06, -0.9)], 0.02, KIT.verdigrisDark, 14, 4);

  // ---- cables on the floor, running from the heart machine to the bench, the door and the walls ----
  const floorCable = (pts: Array<[number, number, number]>, r: number, color: number): void => {
    p.tube(pts.map(([x, y, z]) => V(x, y, z)), r, color, 28, 5);
  };
  floorCable([[0.35, 0.06, 0.3], [1.2, 0.06, 0.9], [2.2, 0.06, 1.4], [3.4, 0.06, 1.2], [4.9, 0.2, 1.0]], 0.032, KIT.verdigris);
  floorCable([[-0.4, 0.06, -0.3], [-1.2, 0.06, -1.2], [-2.0, 0.06, -2.2], [-2.1, 0.06, -3.1]], 0.03, KIT.blood);
  floorCable([[0.3, 0.06, -0.4], [1.4, 0.06, -1.4], [2.4, 0.06, -2.6], [3.0, 0.06, -3.4]], 0.034, KIT.ironLight);
  floorCable([[-0.4, 0.06, 0.2], [-1.6, 0.06, 0.9], [-3.0, 0.06, 0.6], [-4.9, 0.18, 0.4]], 0.028, KIT.amberDark);

  return p.build();
}

/** Adds uv for the bump map (and the textures), normals and bounds. */
function finish(m: Mesher): THREE.BufferGeometry {
  const g = m.geometry();
  triplanarUv(g);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * The stone walls above the panelling. `textured` false gives staggered rounded blocks. True gives smooth lumpy surfaces
 * for brick-crypt.webp, tiled with `tileRepeat(BRICK_TILE_M)`.
 */
export function buildWallGeometry(room: RoomSize, door: DoorOpening, textured: boolean): THREE.BufferGeometry {
  const m = new Mesher();
  for (const w of roomWalls(room)) {
    const hole = holeOf(w, room, door);
    if (textured) wallPlain(m, w, room.height, hole);
    else wallBlocks(m, w, room.height, hole);
  }
  return finish(m);
}

/**
 * The floor. `textured` false gives staggered rounded flagstones with moss at the edges and old stains. True gives one smooth,
 * softly lumpy surface for floor-flagstone.webp, tiled with `tileRepeat(FLOOR_TILE_M)`.
 */
export function buildFloorGeometry(room: RoomSize, textured: boolean): THREE.BufferGeometry {
  const { width: W, depth: D } = room;
  const hw = W / 2;
  const hd = D / 2;
  const UP = V(0, 1, 0);
  const m = new Mesher();
  const tint = new THREE.Color();
  if (textured) {
    m.surface(
      V(-hw, 0, -hd),
      V(W, 0, 0),
      V(0, 0, D),
      UP,
      Math.round(W / 0.5),
      Math.round(D / 0.5),
      (_s, _t, p) => 0.008 + 0.014 * (patch(p.x * 1.8, 1, p.z * 1.8) - 0.5) + 0.006 * (hash3(p.x, 2, p.z) - 0.5),
      (_s, _t, p) => {
        const edge = Math.min(hw - Math.abs(p.x), hd - Math.abs(p.z));
        const k = (0.85 + 0.3 * patch(p.x * 0.7, 3, p.z * 0.7)) * (0.94 + 0.12 * hash3(p.x, 4, p.z)) * (1 - 0.25 * Math.exp(-edge * 1.4));
        tint.copy(FLOOR_TINT).multiplyScalar(k);
        // Damp moss at the edges and a few old stains, as on the stone floor.
        tint.lerp(MOSS_TINT, smooth(0.65, 0.85, patch(p.x * 1.2, 2, p.z * 1.2)) * Math.exp(-edge * 0.6) * 0.6);
        tint.lerp(col(KIT.blood, 1.6), smooth(0.7, 0.9, patch(p.x * 1.9, 5, p.z * 1.9)) * 0.55);
        return tint.clone();
      },
    );
    return finish(m);
  }
  const rows = Math.round(D / 0.8);
  for (let r = 0; r < rows; r++) {
    const z0 = -hd + r * 0.8 + GAP / 2;
    for (const [a, b] of courseRun(W, 40 + r, 0.8, 0.7)) {
      const x0 = -hw + a + GAP / 2;
      const x1 = -hw + b - GAP / 2;
      const cx = (x0 + x1) / 2;
      const cz = z0 + 0.4;
      const h = hash3(cx, 0.5, cz);
      const edge = Math.min(hw - Math.abs(cx), hd - Math.abs(cz));
      tint.copy(FLAG).multiplyScalar(0.8 + 0.5 * h);
      tint.lerp(col(KIT.verdigrisDark, 0.9), smooth(0.65, 0.85, patch(cx * 1.2, 2, cz * 1.2)) * Math.exp(-edge * 0.6) * 0.6);
      tint.lerp(col(KIT.blood, 0.9), smooth(0.7, 0.9, patch(cx * 1.9, 5, cz * 1.9)) * 0.7);
      m.pillow(V(x0, 0, z0), V(x1 - x0, 0, 0), V(0, 0, 0.8 - GAP), UP, 0.014 + 0.014 * h, tint.clone());
    }
  }
  return finish(m);
}
