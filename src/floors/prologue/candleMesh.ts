// Procedural clay candles for the Prologue: a wax body with a melted shoulder, drips, a puddle on an iron dish and a
// wick, plus a small teardrop flame. The wax geometry is drawn once for all candles (InstancedMesh), the flame
// geometry likewise. All flames share ONE flicker value per stop-motion tick, so they move together.
// The warm light itself comes from the lighting rig (one point light per candle, selected and flickered there):
// no light is added here.
// Local frame of the wax: origin at the middle of the candle, so the stub spans y = -0.15 .. 0.15 (CANDLE_STUB.height).
// Local frame of the flame: origin at the flame centre, 0.35 m above the floor (the layout's flame position).
import * as THREE from 'three';
import { flickerFactor, tickOf } from '../../engine/flicker';
import { KIT, Parts } from '../finale/clayKit';
import type { Vec3 } from '../types';
import { CANDLE_STUB } from './layout';

const HALF = CANDLE_STUB.height / 2;
/** Seed offset for the one flicker all flames share. The lighting rig uses indices 0..7 for its own lights. */
const FLAME_LIGHT_INDEX = 64;
const FLAME_EMISSIVE = 2.2;

export function buildCandleGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Iron dish with a low rim.
  p.cyl(0.1, 0.085, 0.025, 0, -HALF + 0.0125, 0, KIT.iron, 9);
  p.cyl(0.07, 0.09, 0.012, 0, -HALF + 0.03, 0, KIT.ironLight, 9);
  // Wax puddle spreading over the dish, then the body, slightly wider at the foot.
  p.lump(0.07, 1.25, 0.28, 1.15, 0.0, -HALF + 0.045, 0.0, KIT.boneDark, 1);
  p.add(new THREE.CylinderGeometry(0.04, 0.05, 0.25, 8, 1).translate(0, -HALF + 0.17, 0), KIT.bone, { wobble: 0.003 });
  // Melted shoulder at the top, with a small pool of wax where the flame sits.
  p.lump(0.05, 1.0, 0.45, 1.0, 0, HALF - 0.012, 0, KIT.bone, 1);
  p.lump(0.022, 1.0, 0.5, 1.0, 0.0, HALF + 0.004, 0.0, KIT.boneDark, 0);
  // Wick.
  p.cyl(0.004, 0.005, 0.04, 0, HALF + 0.03, 0, KIT.black, 4);
  // Drips down the sides, long and short, with a bead at the end of each.
  const drips: Array<[number, number, number]> = [
    [0.7, 0.11, 0.022],
    [2.5, 0.07, 0.018],
    [4.3, 0.15, 0.02],
  ];
  for (const [angle, length, r] of drips) {
    const x = Math.cos(angle) * 0.046;
    const z = Math.sin(angle) * 0.046;
    p.lump(r, 0.8, length / r / 2, 0.8, x, HALF - 0.02 - length / 2, z, KIT.bone, 1);
    p.lump(r * 1.15, 1, 1, 1, x * 1.04, HALF - 0.02 - length, z * 1.04, KIT.boneDark, 0);
  }
  return p.build();
}

/** A teardrop flame, a lathe of 7 steps: round at the foot, a point at the top. About 0.14 m tall. */
export function buildFlameGeometry(): THREE.BufferGeometry {
  const profile = [
    [0.0, -0.05],
    [0.022, -0.04],
    [0.034, -0.015],
    [0.03, 0.015],
    [0.018, 0.045],
    [0.006, 0.075],
    [0.0, 0.09],
  ].map(([r, y]) => new THREE.Vector2(r as number, y as number));
  const g = new THREE.LatheGeometry(profile, 7);
  g.computeVertexNormals();
  return g;
}

/**
 * Steps the flames with the stop-motion tick. One flicker value serves every flame: it scales their height and sets the
 * glow of their one shared material. Work happens only when the tick changes.
 */
export class CandleFlames {
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private lastTick = Number.NaN;

  constructor(
    private readonly mesh: THREE.InstancedMesh,
    private readonly material: THREE.MeshStandardMaterial,
    private readonly positions: readonly Vec3[],
  ) {
    this.update(0);
  }

  update(clockTime: number): void {
    const tick = tickOf(clockTime);
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    const f = flickerFactor(tick, FLAME_LIGHT_INDEX);
    this.material.emissiveIntensity = FLAME_EMISSIVE * f;
    // Taller and thinner when bright, shorter and fatter when dim.
    this.s.set(1.1 - 0.1 * f, 0.55 + 0.45 * f, 1.1 - 0.1 * f);
    for (let i = 0; i < this.positions.length; i++) {
      const at = this.positions[i] as Vec3;
      this.p.set(at[0], at[1], at[2]);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
