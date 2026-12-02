// Procedural clay server rack for the Finale: an old iron cabinet with two vented doors, handles, hinges and a
// panel of small LEDs. Also the drooping rack cables and the LED blink logic.
// Local frame: origin on the floor at the middle of the rack, the front faces +X (west wall racks use it as is,
// east wall racks are turned by PI). Size 0.9 (x) by 2.2 (y) by 0.8 (z): the layout's RACK_SIZE and collider.
// The geometry is built once and drawn with one InstancedMesh for all ten racks.
import * as THREE from 'three';
import { hash3, KIT, Parts, triplanarUv } from '../shared/clayKit';

/** Size of the model, matching the layout's RACK_SIZE (x is the depth, z the width along the wall). */
export const RACK_MODEL_SIZE = [0.9, 2.2, 0.8] as const;

/** Where the top of the rack ends and a cable begins (the layout's CABLE_HEIGHT). */
const CABLE_START_Y = 2.3;
/** How far a cable falls from the rack end to the monster chest, in metres. */
export const CABLE_DROP = 0.62;

const FRONT = 0.38; // front of the carcass
const DOOR_X = 0.4; // door centre, 0.04 thick
const DOOR_W = 0.335;
const DOOR_H = 1.8;
const DOOR_Y = 1.05;
const DOOR_Z = 0.18;

/** The iron cabinet. One merged geometry, vertex coloured. */
export function buildRackGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Plinth and carcass.
  p.box(0.9, 0.1, 0.8, 0, 0.05, 0, KIT.iron, 0.02);
  p.box(FRONT * 2, 2.02, 0.72, 0, 1.11, 0, KIT.purple, 0.02);
  // Crown with a small overhang, and a conduit where the cable leaves.
  p.box(0.88, 0.08, 0.78, 0, 2.16, 0, KIT.iron, 0.02);
  p.cyl(0.055, 0.07, 0.14, 0, 2.27, 0, KIT.ironLight, 8);
  p.cyl(0.075, 0.075, 0.03, 0, 2.21, 0, KIT.goldDark, 8);

  for (const side of [-1, 1]) {
    const z = side * DOOR_Z;
    // Door slab, slightly weathered green.
    p.box(0.04, DOOR_H, DOOR_W, DOOR_X, DOOR_Y, z, KIT.verdigrisDark, 0.012);
    // Vent: a dark recess with slats across it.
    p.flat(0.01, 0.34, 0.27, DOOR_X + 0.02, 1.62, z, KIT.black);
    for (let i = 0; i < 7; i++) p.flat(0.022, 0.016, 0.285, DOOR_X + 0.028, 1.5 + i * 0.05, z, KIT.ironLight);
    // Second, lower vent.
    p.flat(0.01, 0.2, 0.27, DOOR_X + 0.02, 0.45, z, KIT.black);
    for (let i = 0; i < 4; i++) p.flat(0.022, 0.016, 0.285, DOOR_X + 0.028, 0.38 + i * 0.05, z, KIT.ironLight);
    // Handle: a vertical bar on two stand-offs, by the middle seam.
    const hz = side * 0.05;
    p.cyl(0.014, 0.014, 0.3, DOOR_X + 0.045, 1.0, hz, KIT.gold, 6);
    p.flat(0.03, 0.03, 0.03, DOOR_X + 0.03, 1.12, hz, KIT.goldDark);
    p.flat(0.03, 0.03, 0.03, DOOR_X + 0.03, 0.88, hz, KIT.goldDark);
    // Hinges on the outer edge.
    for (const hy of [0.35, 1.05, 1.75]) p.flat(0.03, 0.09, 0.025, DOOR_X + 0.005, hy, side * 0.355, KIT.iron);
    // Keyhole plate.
    p.flat(0.01, 0.06, 0.04, DOOR_X + 0.025, 0.72, hz + side * 0.07, KIT.goldDark);
  }

  // LED panel above the doors: a dark bezel with a socket behind every LED.
  p.box(0.03, 0.15, 0.62, 0.4, 2.035, 0, KIT.black, 0.008);
  for (const s of rackLedSlots().all) p.flat(0.012, 0.026, 0.026, s.x - 0.008, s.y, s.z, KIT.iron);

  // A patch cable hanging in front of the doors.
  p.tube(
    [new THREE.Vector3(0.42, 1.97, 0.24), new THREE.Vector3(0.44, 1.85, 0.27), new THREE.Vector3(0.44, 1.6, 0.3), new THREE.Vector3(0.43, 1.45, 0.31)],
    0.012,
    KIT.blood,
    8,
    4,
  );
  return p.build();
}

export interface LedSlot {
  x: number;
  y: number;
  z: number;
}

const LEDS_PER_ROW = 6;

/** Local LED positions on the front of the panel: an amber row and a green row. */
export function rackLedSlots(
  /** Defaults are the procedural rack's panel. A loaded rack model passes the surface it found. */
  at: { x: (z: number, y: number) => number; amberY: number; greenY: number; zFrom: number; zTo: number } = {
    x: () => 0.425,
    amberY: 2.07,
    greenY: 2.0,
    zFrom: -0.25,
    zTo: 0.25,
  },
): { amber: LedSlot[]; green: LedSlot[]; all: LedSlot[] } {
  const amber: LedSlot[] = [];
  const green: LedSlot[] = [];
  for (let i = 0; i < LEDS_PER_ROW; i++) {
    const z = at.zFrom + (i * (at.zTo - at.zFrom)) / (LEDS_PER_ROW - 1);
    amber.push({ x: at.x(z, at.amberY), y: at.amberY, z });
    green.push({ x: at.x(z, at.greenY), y: at.greenY, z });
  }
  return { amber, green, all: [...amber, ...green] };
}

/** One small LED lens, a short hexagonal stub pointing along +X, centred on the origin. */
export function buildLedGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6, 1).rotateZ(-Math.PI / 2);
  return g;
}

/**
 * A cable of unit length along X. Its -X end is at the rack, its +X end 0.62 m lower, at the monster chest.
 * The instance scale is [length, 1, 1], so the sag keeps its size on every cable.
 */
export function buildCableGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const fall = -CABLE_DROP * t * t * (3 - 2 * t);
    const sag = -0.16 * Math.sin(Math.PI * t);
    pts.push(new THREE.Vector3(t - 0.5, fall + sag, 0.012 * Math.sin(t * 9)));
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.026, 5, false);
  triplanarUv(g);
  return g;
}

/** Cables start at this height above the floor. */
export const RACK_CABLE_START_Y = CABLE_START_Y;

export type LedLevel = 0 | 0.55 | 1;

/**
 * Brightness of one LED on one stop-motion tick. Some LEDs burn steadily, the rest flicker with `activity`
 * (0 for the resting breath, 1 for a busy burst of RIS Live updates). Pure: same inputs, same answer.
 */
export function ledLevel(tick: number, index: number, group: number, activity: number): LedLevel {
  const a = Math.min(1, Math.max(0, Number.isFinite(activity) ? activity : 0));
  if (hash3(index * 1.73, group * 5.1, 9.3) < 0.25) return 1;
  const slot = Math.floor(tick / 2);
  const h = hash3(index * 7.1 + group * 3.3, slot * 0.37, 1.7);
  const p = 0.2 + 0.7 * a;
  if (h > p) return 0;
  return h < p * 0.5 ? 1 : 0.55;
}

/** Drives the two LED InstancedMeshes: only a short key string is built per tick, no objects. */
export class RackLeds {
  private readonly tmp = new THREE.Matrix4();
  private readonly scale = new THREE.Matrix4();
  private lastKey = '';

  constructor(
    private readonly groups: ReadonlyArray<{ mesh: THREE.InstancedMesh; base: readonly THREE.Matrix4[] }>,
  ) {}

  /** Writes every LED for this tick. Skips the GPU upload when nothing changed. */
  step(tick: number, activity: number): void {
    let key = '';
    this.groups.forEach((g, gi) => {
      for (let i = 0; i < g.base.length; i++) {
        const level = ledLevel(tick, i, gi, activity);
        key += level === 0 ? '0' : level === 1 ? '2' : '1';
        const base = g.base[i] as THREE.Matrix4;
        // A level of 0 hides the LED: the socket behind it stays, so it reads as an unlit lamp.
        const s = level === 0 ? 0.0001 : level;
        this.scale.makeScale(s, s, s);
        this.tmp.copy(base).multiply(this.scale);
        g.mesh.setMatrixAt(i, this.tmp);
      }
    });
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const g of this.groups) g.mesh.instanceMatrix.needsUpdate = true;
  }
}
