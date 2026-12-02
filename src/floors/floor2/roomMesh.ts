// Procedural clay shell of the Seance Ward: plank floor under a woven rug, plastered walls with wainscot panels and
// crown trim, ceiling beams, a fireplace, two curtained windows, old portrait frames, the doorway of the Finale door
// with its frame and threshold, and the dark passage behind it.
// Everything is merged into two geometries with vertex colours: the shell, and the walls (plaster slabs and wainscot
// panels), which take the wood texture once wood-ouija.webp has loaded. The two are two draw calls.
// The room is centred on the origin, the floor at y = 0. Variation is a pure function of position, no Math.random.
//
// Wall frames: for each wall, `u` runs along the wall, `y` is the height and `n` is the distance into the room.
// A box built on a wall is centred at (u, y, n) and its local +Z faces into the room.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../shared/clayKit';

export interface RoomSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** The exit door opening in the north wall: centre x, width and height. */
export interface DoorOpening {
  readonly x: number;
  readonly width: number;
  readonly height: number;
}

/** Fireplace on the north wall: centre x and the depth it reaches into the room. */
export const FIREPLACE = { x: -2.6, width: 2.2, depth: 0.6, hearthWidth: 2.5, hearthDepth: 0.7 } as const;
/** Windows on the east wall: z of each centre. */
export const WINDOW_Z: readonly number[] = [2, -3];
/** The rug under the ouija table, in metres (X by Z). */
export const RUG = { width: 5.6, depth: 4.4 } as const;

const WALL_T = 0.3;
const PLANK = 0.4;
const WAINSCOT = 1.05;
const PASSAGE = { length: 4, shell: 0.2 } as const;

interface Wall {
  readonly name: 'north' | 'south' | 'west' | 'east';
  readonly yaw: number;
  readonly ox: number;
  readonly oz: number;
  readonly length: number;
}

const mix = (a: number, b: number, t: number): number => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** Splits [from, to] into the sub-ranges that do not touch any excluded interval. */
function gaps(from: number, to: number, excludes: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cursor = from;
  for (const [a, b] of [...excludes].sort((x, y) => x[0] - y[0])) {
    if (a > cursor) out.push([cursor, Math.min(a, to)]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < to) out.push([cursor, to]);
  return out.filter(([a, b]) => b - a > 0.05);
}

/** The room as two geometries. `walls` is the part that takes the wall texture. */
export interface RoomGeometries {
  readonly shell: THREE.BufferGeometry;
  readonly walls: THREE.BufferGeometry;
}

/**
 * `withFireplace` false leaves the hearth, surround, mantel and chimney breast out of the shell, for when a
 * loaded `floor2-fireplace.glb` stands there instead (see floor2Models.ts). The skull and urn on the mantel
 * stay out too: they are part of the same model. Default true keeps the procedural fireplace.
 */
export function buildRoomGeometry(room: RoomSize, door: DoorOpening, withFireplace = true): RoomGeometries {
  const p = new Parts();
  const pw = new Parts();
  const { width: W, depth: D, height: H } = room;
  const hw = W / 2;
  const hd = D / 2;

  const walls: Record<Wall['name'], Wall> = {
    north: { name: 'north', yaw: 0, ox: 0, oz: -hd, length: W },
    south: { name: 'south', yaw: Math.PI, ox: 0, oz: hd, length: W },
    west: { name: 'west', yaw: Math.PI / 2, ox: -hw, oz: 0, length: D },
    east: { name: 'east', yaw: -Math.PI / 2, ox: hw, oz: 0, length: D },
  };

  /** A box on a wall, centred at (u, y, n), with its local +Z facing into the room. */
  const wb = (w: Wall, sx: number, sy: number, sz: number, u: number, y: number, n: number, color: number, into: Parts = p): void => {
    const c = Math.cos(w.yaw);
    const s = Math.sin(w.yaw);
    const g = new THREE.BoxGeometry(sx, sy, sz).rotateY(w.yaw).translate(w.ox + u * c + n * s, y, w.oz - u * s + n * c);
    into.add(g, color);
  };
  /** A lump on a wall. */
  const wl = (w: Wall, r: number, sx: number, sy: number, sz: number, u: number, y: number, n: number, color: number, detail = 0): void => {
    const c = Math.cos(w.yaw);
    const s = Math.sin(w.yaw);
    p.lump(r, sx, sy, sz, w.ox + u * c + n * s, y, w.oz - u * s + n * c, color, detail);
  };
  /** A cylinder on a wall. `axis` is the way it runs: 'v' up, 'u' along the wall. */
  const wc = (w: Wall, rTop: number, rBottom: number, len: number, axis: 'v' | 'u', u: number, y: number, n: number, color: number, seg = 7): void => {
    const c = Math.cos(w.yaw);
    const s = Math.sin(w.yaw);
    const g = new THREE.CylinderGeometry(rTop, rBottom, len, seg, 1);
    if (axis === 'u') g.rotateZ(Math.PI / 2).rotateY(w.yaw);
    p.add(g.translate(w.ox + u * c + n * s, y, w.oz - u * s + n * c), color, { wobble: 0.002 });
  };

  // ---- floor: dark underlay and boards running north to south ----
  p.flat(W + 2 * WALL_T, 0.3, D + 2 * WALL_T, 0, -0.16, 0, KIT.black);
  const columns = Math.round(W / PLANK);
  for (let i = 0; i < columns; i++) {
    const x = -hw + PLANK * (i + 0.5);
    const split = -hd + D * (0.3 + 0.4 * hash3(i, 1, 7));
    const spans: Array<[number, number]> = [[-hd, split], [split, hd]];
    spans.forEach(([z0, z1], k) => {
      const t = hash3(i, k, 3);
      const lift = (hash3(i, k, 5) - 0.5) * 0.004;
      p.flat(PLANK - 0.014, 0.034, z1 - z0 - 0.012, x, -0.017 + lift, (z0 + z1) / 2, mix(KIT.wood, KIT.bloodDark, 0.15 + 0.7 * t));
    });
  }

  // ---- ceiling slab and beams ----
  p.flat(W + 2 * WALL_T, WALL_T, D + 2 * WALL_T, 0, H + WALL_T / 2, 0, mix(KIT.purple, KIT.black, 0.3));
  for (const z of [-3.75, -1.25, 1.25, 3.75]) p.box(W, 0.26, 0.3, 0, H - 0.13, z, KIT.wood, 0.03);
  p.flat(W, 0.1, 0.5, 0, H - 0.05, -hd + 0.25, KIT.wood);
  p.flat(W, 0.1, 0.5, 0, H - 0.05, hd - 0.25, KIT.wood);

  // ---- plaster walls, each in pieces so the tone drifts ----
  const plaster = (i: number): number => mix(KIT.purple, KIT.black, 0.1 + 0.25 * hash3(i, 9, 2));
  const slab = (w: Wall, u0: number, u1: number, y0: number, y1: number, i: number): void =>
    wb(w, u1 - u0, y1 - y0, WALL_T, (u0 + u1) / 2, (y0 + y1) / 2, -WALL_T / 2, plaster(i), pw);
  const north = walls.north;
  const dx0 = door.x - door.width / 2;
  const dx1 = door.x + door.width / 2;
  [[-hw - WALL_T, -3.5], [-3.5, 0], [0, dx0]].forEach(([a, b], i) => slab(north, a as number, b as number, 0, H, i));
  slab(north, dx0, dx1, door.height, H, 3);
  [[dx1, 4.9], [4.9, hw + WALL_T]].forEach(([a, b], i) => slab(north, a as number, b as number, 0, H, 4 + i));
  const south = walls.south;
  [[-hw - WALL_T, -3], [-3, 0], [0, 3], [3, hw + WALL_T]].forEach(([a, b], i) => slab(south, a as number, b as number, 0, H, 10 + i));
  for (const [w, base] of [[walls.west, 20], [walls.east, 30]] as const) {
    for (let i = 0; i < 4; i++) slab(w, -hd + i * 2.5, -hd + (i + 1) * 2.5, 0, H, base + i);
  }

  // ---- wainscot, skirting, chair rail and crown trim ----
  const north_excl: Array<[number, number]> = [
    [dx0 - 0.3, dx1 + 0.3],
    [FIREPLACE.x - FIREPLACE.hearthWidth / 2 - 0.1, FIREPLACE.x + FIREPLACE.hearthWidth / 2 + 0.1],
  ];
  for (const w of Object.values(walls)) {
    const half = w.length / 2;
    const runs = w.name === 'north' ? gaps(-half, half, north_excl) : ([[-half, half]] as Array<[number, number]>);
    for (const [a, b] of runs) {
      const mid = (a + b) / 2;
      const len = b - a;
      wb(w, len, WAINSCOT - 0.14, 0.05, mid, 0.14 + (WAINSCOT - 0.14) / 2, 0.025, KIT.bloodDark, pw);
      wb(w, len, 0.14, 0.08, mid, 0.07, 0.04, KIT.wood); // skirting
      wb(w, len, 0.07, 0.09, mid, WAINSCOT + 0.01, 0.045, KIT.wood); // chair rail
      for (let u = Math.ceil((a + 0.5) / 1.1) * 1.1; u < b - 0.5; u += 1.1) {
        wb(w, 0.78, 0.6, 0.03, u, 0.62, 0.062, mix(KIT.bloodDark, KIT.purple, 0.25 + 0.3 * hash3(u, 4, w.yaw)), pw);
      }
    }
    wb(w, w.length, 0.12, 0.12, 0, H - 0.06, 0.06, KIT.wood); // crown trim
    wb(w, w.length, 0.05, 0.2, 0, H - 0.135, 0.1, KIT.bloodDark);
  }

  // ---- the doorway of the Finale door, with its frame, keystone and threshold ----
  const dm = door.x;
  const postW = 0.16;
  for (const side of [-1, 1]) wb(north, postW, door.height + 0.18, 0.14, dm + side * (door.width / 2 + postW / 2), (door.height + 0.18) / 2, 0.07, KIT.wood);
  wb(north, door.width + 2 * postW, 0.18, 0.16, dm, door.height + 0.09, 0.08, KIT.wood);
  wb(north, door.width + 2 * postW + 0.14, 0.1, 0.2, dm, door.height + 0.23, 0.1, KIT.bloodDark);
  wl(north, 0.09, 1.2, 1, 0.8, dm, door.height + 0.09, 0.17, KIT.goldDark, 1);
  for (const side of [-1, 1]) wb(north, postW + 0.04, 0.12, 0.2, dm + side * (door.width / 2 + postW / 2 + 0.02), 0.06, 0.1, KIT.ironLight);
  wb(north, door.width + 0.3, 0.035, 0.28, dm, 0.0175, 0.45, KIT.ironLight); // worn stone threshold in front of the door

  // The dark passage behind the opening, shown when the door sinks. Same measures as the engine's greybox doorway.
  const { length, shell } = PASSAGE;
  const zo = -hd - WALL_T;
  const zc = zo - length / 2;
  const dw = door.width;
  const dh = door.height;
  p.flat(dw + 2 * shell, shell, length, dm, -shell / 2, zc, KIT.black);
  p.flat(dw + 2 * shell, shell, length, dm, dh + shell / 2, zc, KIT.black);
  p.flat(shell, dh, length, dm - dw / 2 - shell / 2, dh / 2, zc, KIT.black);
  p.flat(shell, dh, length, dm + dw / 2 + shell / 2, dh / 2, zc, KIT.black);
  p.flat(dw + 2 * shell, dh + 2 * shell, shell, dm, dh / 2, zo - length - shell / 2, KIT.black);

  // ---- fireplace on the north wall: hearth, surround, mantel, chimney breast, logs ----
  // Left out when a loaded fireplace model is about to stand here instead (see floor2Models.ts).
  if (withFireplace) {
    const f = FIREPLACE.x;
    wb(north, FIREPLACE.hearthWidth, 0.06, FIREPLACE.hearthDepth, f, 0.03, FIREPLACE.hearthDepth / 2, KIT.ironLight);
    for (const side of [-1, 1]) wb(north, 0.5, 1.5, 0.5, f + side * 0.85, 0.81, 0.25, KIT.boneDark);
    wb(north, 1.2, 0.4, 0.5, f, 1.3, 0.25, KIT.boneDark);
    wb(north, 1.2, 1.1, 0.06, f, 0.61, 0.03, KIT.black);
    wb(north, FIREPLACE.hearthWidth, 0.09, FIREPLACE.depth, f, 1.545, FIREPLACE.depth / 2, KIT.wood);
    wb(north, 1.8, H - 1.59, 0.34, f, 1.59 + (H - 1.59) / 2, 0.17, mix(KIT.boneDark, KIT.purple, 0.45));
    wc(north, 0.07, 0.07, 0.8, 'u', f - 0.05, 0.12, 0.2, KIT.bloodDark, 6);
    wc(north, 0.06, 0.06, 0.7, 'v', f + 0.1, 0.35, 0.16, KIT.wood, 6);
    wl(north, 0.09, 1.6, 0.5, 0.9, f, 0.07, 0.25, KIT.red, 0);
    wl(north, 0.05, 1.2, 0.5, 1, f + 0.2, 0.1, 0.3, KIT.amberDark, 0);
    // On the mantel: a clay skull and a small urn.
    wl(north, 0.075, 1, 1.1, 1, f - 0.7, 1.665, 0.3, KIT.bone, 1);
    wl(north, 0.04, 1.1, 0.6, 0.8, f - 0.7, 1.6, 0.36, KIT.boneDark, 0);
    wc(north, 0.06, 0.05, 0.2, 'v', f + 0.7, 1.69, 0.3, KIT.verdigrisDark, 7);
  }

  // ---- two curtained windows on the east wall ----
  const east = walls.east;
  for (const z of WINDOW_Z) {
    const u = z;
    wb(east, 1.0, 1.8, 0.05, u, 2.05, 0.02, KIT.ironLight); // the pane, cold and dark
    for (const side of [-1, 1]) wb(east, 0.09, 1.9, 0.1, u + side * 0.54, 2.05, 0.05, KIT.wood);
    for (const side of [-1, 1]) wb(east, 1.18, 0.09, 0.1, u, 2.05 + side * 0.95, 0.05, KIT.wood);
    wb(east, 0.05, 1.8, 0.07, u, 2.05, 0.05, KIT.wood);
    wb(east, 1.0, 0.05, 0.07, u, 2.3, 0.05, KIT.wood);
    wb(east, 1.4, 0.07, 0.24, u, 1.08, 0.12, KIT.wood); // sill
    // Curtain rod with finials, and two curtains held back by brass ties.
    wc(east, 0.016, 0.016, 2.2, 'u', u, 3.12, 0.16, KIT.gold, 6);
    for (const side of [-1, 1]) {
      wl(east, 0.04, 1, 1, 1, u + side * 1.1, 3.12, 0.16, KIT.goldDark, 0);
      for (let k = 0; k < 4; k++) {
        const uu = u + side * (0.58 + k * 0.1);
        const flare = 0.1 + 0.015 * k;
        wc(east, 0.07, flare, 2.9, 'v', uu, 1.6, 0.14 + (k % 2) * 0.04, mix(KIT.blood, KIT.bloodDark, 0.25 * k), 6);
      }
      wl(east, 0.06, 1.7, 1, 1.2, u + side * 0.78, 0.05, 0.17, KIT.bloodDark, 0);
      wl(east, 0.04, 1, 1, 1, u + side * 0.73, 1.4, 0.24, KIT.gold, 0);
    }
  }

  // ---- old portrait frames, each with a dark canvas and a clay bust ----
  const frame = (w: Wall, u: number, y: number, fw: number, fh: number, gilt: boolean): void => {
    const bar = 0.06;
    const col = gilt ? KIT.goldDark : KIT.wood;
    wb(w, fw, fh, 0.03, u, y, 0.03, mix(KIT.black, KIT.purple, 0.35)); // canvas
    wb(w, fw, bar, 0.07, u, y + fh / 2 - bar / 2, 0.045, col);
    wb(w, fw, bar, 0.07, u, y - fh / 2 + bar / 2, 0.045, col);
    wb(w, bar, fh - 2 * bar, 0.07, u - fw / 2 + bar / 2, y, 0.045, col);
    wb(w, bar, fh - 2 * bar, 0.07, u + fw / 2 - bar / 2, y, 0.045, col);
    wl(w, fw * 0.17, 1, 1.25, 0.6, u, y + fh * 0.1, 0.07, KIT.boneDark, 1); // head
    wl(w, fw * 0.3, 1.3, 0.7, 0.5, u, y - fh * 0.3, 0.07, mix(KIT.boneDark, KIT.purple, 0.4), 0); // shoulders
  };
  frame(walls.north, -5.1, 1.9, 0.5, 0.7, true);
  frame(walls.north, 5.1, 1.8, 0.6, 0.46, false);
  frame(walls.west, 3.5, 1.9, 0.7, 0.9, true); // z = -3.5, above the side table
  frame(walls.west, 2.4, 1.7, 0.45, 0.6, false);
  frame(walls.west, -1.0, 1.8, 0.6, 0.8, true);
  frame(walls.south, 2.5, 1.9, 0.8, 0.6, false);
  frame(walls.south, -2.5, 1.8, 0.5, 0.7, true);
  frame(walls.east, -0.5, 1.8, 0.6, 0.8, false);

  // ---- rug under the ouija table: field, border bands, medallion and fringe ----
  const rw = RUG.width;
  const rd = RUG.depth;
  p.flat(rw, 0.014, rd, 0, 0.007, 0, KIT.bloodDark);
  p.flat(rw - 0.3, 0.016, rd - 0.3, 0, 0.008, 0, KIT.blood);
  for (const sx of [-1, 1]) p.flat(0.1, 0.018, rd - 0.5, sx * (rw / 2 - 0.4), 0.009, 0, KIT.goldDark);
  for (const sz of [-1, 1]) p.flat(rw - 0.5, 0.018, 0.1, 0, 0.009, sz * (rd / 2 - 0.4), KIT.goldDark);
  p.add(new THREE.BoxGeometry(2.6, 0.02, 2.6).rotateY(Math.PI / 4).translate(0, 0.01, 0), KIT.verdigrisDark);
  p.add(new THREE.BoxGeometry(1.7, 0.022, 1.7).rotateY(Math.PI / 4).translate(0, 0.011, 0), KIT.bloodDark);
  p.add(new THREE.CylinderGeometry(0.45, 0.45, 0.024, 10, 1).translate(0, 0.012, 0), KIT.goldDark, { wobble: 0.002 });
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 13; i++) p.flat(0.07, 0.01, 0.16, sx * (rw / 2 + 0.07), 0.005, -rd / 2 + 0.2 + i * ((rd - 0.4) / 12), KIT.bone);
  }
  return { shell: p.build(), walls: pw.build() };
}
