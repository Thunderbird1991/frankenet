// Procedural clay Exorcism Lever machine for the Finale: an iron frame on short legs, two dials with needles,
// a wire harness, and a real lever arm with a knob that swings when the player holds E.
// Local frame: origin on the floor at the middle of the machine, the wall at z = -0.1, the front faces +Z.
// The footprint is 1.0 (x) by 1.9 (y) by 0.25 (z). The layout's interactable box (0.3 x 0.8 x 0.2 at y 1.3) is
// inside it, and so is the zone centre, so the prompt and the hold work from where they did before.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const LEVER_MODEL_SIZE = [1, 1.9, 0.25] as const;

/** Pivot of the lever arm, local. */
export const LEVER_PIVOT = Object.freeze({ x: 0, y: 1.0, z: 0.03 });
/** Dial centres, local. Needles turn about the point in front of each dial. */
export const LEVER_DIALS = Object.freeze([
  { x: -0.22, y: 1.58, z: 0.0 },
  { x: 0.22, y: 1.58, z: 0.0 },
] as const);

const ARM_LENGTH = 0.5;
const ARM_REST = -0.12;
const ARM_PULLED = 1.15;
const NEEDLE_SWEEP = 1.9; // radians from empty to full

/** Arm angle about X in radians for a hold progress 0..1. Positive tips the knob toward the player. Pure. */
export function leverAngle(progress: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const eased = p * p * (3 - 2 * p);
  return ARM_REST + (ARM_PULLED - ARM_REST) * eased;
}

/** Needle angle about Z for a reading 0..1. 0 points at the left end of the scale. Pure. */
export function needleAngle(reading: number): number {
  const r = Math.min(1, Math.max(0, Number.isFinite(reading) ? reading : 0));
  return NEEDLE_SWEEP / 2 - NEEDLE_SWEEP * r;
}

/** The fixed part: back plate, trim, legs, housing, dials, rivets and wires. */
export function buildLeverFrameGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Back plate and a thick iron border.
  p.box(0.92, 1.3, 0.05, 0, 1.2, -0.075, KIT.verdigrisDark, 0.012);
  p.box(0.98, 0.07, 0.09, 0, 1.87, -0.055, KIT.iron, 0.02);
  p.box(0.98, 0.07, 0.09, 0, 0.53, -0.055, KIT.iron, 0.02);
  p.box(0.07, 1.4, 0.09, -0.475, 1.2, -0.055, KIT.iron, 0.02);
  p.box(0.07, 1.4, 0.09, 0.475, 1.2, -0.055, KIT.iron, 0.02);
  // Legs down to the floor, with feet.
  for (const x of [-0.42, 0.42]) {
    p.box(0.07, 0.5, 0.07, x, 0.27, -0.055, KIT.ironLight, 0.015);
    p.box(0.12, 0.04, 0.14, x, 0.02, -0.03, KIT.iron, 0.01);
  }
  // The housing the lever stands in, with a slot plate and two coils beside it.
  p.box(0.56, 0.2, 0.16, 0, 0.9, 0.01, KIT.purple, 0.03);
  p.flat(0.1, 0.012, 0.05, 0, 1.005, 0.03, KIT.black);
  for (const x of [-0.36, 0.36]) {
    p.cyl(0.075, 0.075, 0.26, x, 0.9, 0.0, KIT.verdigris, 10);
    p.cyl(0.082, 0.082, 0.03, x, 0.78, 0.0, KIT.goldDark, 10);
    p.cyl(0.082, 0.082, 0.03, x, 1.02, 0.0, KIT.goldDark, 10);
  }
  // Pivot boss for the arm.
  p.add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10, 1).rotateZ(Math.PI / 2).translate(LEVER_PIVOT.x, LEVER_PIVOT.y, LEVER_PIVOT.z), KIT.gold);

  // Dials: a gold rim, a bone face and a ring of tick marks.
  for (const d of LEVER_DIALS) {
    p.add(new THREE.CylinderGeometry(0.125, 0.13, 0.05, 14, 1).rotateX(Math.PI / 2).translate(d.x, d.y, d.z), KIT.gold);
    p.add(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 14, 1).rotateX(Math.PI / 2).translate(d.x, d.y, d.z + 0.012), KIT.bone);
    for (let i = 0; i <= 6; i++) {
      const a = needleAngle(i / 6);
      const r = 0.083;
      const tick = new THREE.BoxGeometry(0.008, 0.026, 0.006).rotateZ(a).translate(d.x - Math.sin(a) * r, d.y + Math.cos(a) * r, d.z + 0.03);
      p.add(tick, i >= 5 ? KIT.red : KIT.bloodDark, { wobble: 0 });
    }
    p.add(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 6, 1).rotateX(Math.PI / 2).translate(d.x, d.y, d.z + 0.04), KIT.goldDark);
  }
  // Warning lamp between the dials, and a row of rivets under them.
  p.lump(0.035, 1, 1, 0.8, 0, 1.58, 0.0, KIT.amber, 1);
  for (let i = 0; i < 7; i++) p.flat(0.026, 0.026, 0.02, -0.33 + i * 0.11, 1.38, -0.04, KIT.goldDark);

  // Wire harness: two runs up to the ceiling, two loops down from the housing coils, one between the dials.
  const wire = (pts: Array<[number, number, number]>, r: number, c: number): void => {
    p.tube(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), r, c, 14, 4);
  };
  wire([[-0.3, 1.87, -0.07], [-0.34, 2.4, -0.08], [-0.28, 3.1, -0.085], [-0.32, 3.95, -0.09]], 0.018, KIT.blood);
  wire([[0.3, 1.87, -0.07], [0.36, 2.5, -0.08], [0.3, 3.2, -0.085], [0.34, 3.95, -0.09]], 0.018, KIT.bloodDark);
  wire([[-0.36, 0.78, 0.0], [-0.4, 0.4, 0.08], [-0.3, 0.12, 0.14], [-0.1, 0.03, 0.16]], 0.016, KIT.blood);
  wire([[0.36, 0.78, 0.0], [0.42, 0.4, 0.08], [0.3, 0.12, 0.14], [0.12, 0.03, 0.16]], 0.016, KIT.amberDark);
  wire([[-0.22, 1.7, -0.04], [-0.1, 1.76, 0.0], [0.1, 1.76, 0.0], [0.22, 1.7, -0.04]], 0.012, KIT.verdigris);
  return p.build();
}

/** The arm and its knob. The origin is the pivot, the arm points along +Y. */
export function buildLeverArmGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.cyl(0.02, 0.026, ARM_LENGTH, 0, ARM_LENGTH / 2, 0, KIT.ironLight, 8);
  p.cyl(0.04, 0.04, 0.05, 0, 0.06, 0, KIT.gold, 8);
  p.cyl(0.032, 0.032, 0.14, 0, ARM_LENGTH - 0.06, 0, KIT.bloodDark, 8);
  p.lump(0.062, 1, 1.1, 1, 0, ARM_LENGTH + 0.04, 0, KIT.amber, 2);
  return p.build();
}

/** A dial needle. The origin is the pivot, the needle points along +Y. */
export function buildNeedleGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.add(new THREE.BoxGeometry(0.008, 0.085, 0.006).translate(0, 0.036, 0), KIT.red, { wobble: 0 });
  return p.build();
}

/** Moving parts of one machine. The caller adds `arm` and the needles under the machine's root. */
export class LeverMachine {
  private lastKey = '';

  constructor(
    readonly arm: THREE.Object3D,
    readonly needles: readonly THREE.Object3D[],
  ) {
    arm.rotation.x = leverAngle(0);
    needles.forEach((n, i) => (n.rotation.z = needleAngle(i === 0 ? 0.2 : 0)));
  }

  /** Call on a stop-motion tick. `pull` is the hold progress 0..1, `activity` the RIS Live breathing 0..1. */
  step(pull: number, activity: number): void {
    const key = `${pull.toFixed(3)}|${activity.toFixed(3)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.arm.rotation.x = leverAngle(pull);
    const left = this.needles[0];
    const right = this.needles[1];
    if (left) left.rotation.z = needleAngle(0.15 + 0.8 * activity);
    if (right) right.rotation.z = needleAngle(pull);
  }
}
