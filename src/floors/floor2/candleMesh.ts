// Procedural clay candles for Floor 2.
// Signal candle: local origin on the floor under the candle. Wax body 0.12 m wide, top at y = 0.5, on a brass dish.
// Candle stand: local origin on the floor, the wax top is at y = 1.16, just under the rig's flame at 1.2.
// Flame: a teardrop 1 m tall centred on the origin, so a floor scales it to the height it needs.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const SIGNAL_CANDLE_SIZE = [0.12, 0.5, 0.12] as const;
export const SIGNAL_CANDLE_TOP = 0.5;
export const STAND_WAX_TOP = 1.16;

export function buildSignalCandleGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Brass dish with a pool of cooled wax.
  p.add(new THREE.CylinderGeometry(0.1, 0.07, 0.035, 10, 1).translate(0, 0.0175, 0), KIT.goldDark, { wobble: 0.002 });
  p.lump(0.075, 1, 0.22, 1, 0, 0.04, 0, KIT.boneDark);
  // Wax body, slightly fatter at the base, with a melted rim at the top.
  p.add(new THREE.CylinderGeometry(0.05, 0.058, 0.46, 9, 1).translate(0, 0.27, 0), KIT.bone, { wobble: 0.003, jitter: 0.07 });
  p.add(new THREE.CylinderGeometry(0.056, 0.05, 0.03, 9, 1).translate(0, SIGNAL_CANDLE_TOP - 0.015, 0), KIT.boneDark, { wobble: 0.003 });
  // Three drips running down the side.
  p.lump(0.014, 0.8, 3.4, 0.8, 0.052, 0.44, 0.012, KIT.boneDark, 0);
  p.lump(0.012, 0.8, 2.6, 0.8, -0.03, 0.45, 0.046, KIT.boneDark, 0);
  p.lump(0.013, 0.8, 4.2, 0.8, -0.02, 0.43, -0.05, KIT.boneDark, 0);
  // Wick.
  p.add(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 4, 1).translate(0, SIGNAL_CANDLE_TOP + 0.01, 0), KIT.black, { wobble: 0 });
  return p.build();
}

/** Top of the drip dish: the wax (or a loaded candle model) rests on it. */
export const STAND_DISH_TOP = 1.0;

/** withCandle false leaves out the pillar candle, for a loaded candle model that stands on the dish instead. */
export function buildCandleStandGeometry(withCandle = true): THREE.BufferGeometry {
  const p = new Parts();
  // Three clay feet and a turned brass pole.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    p.lump(0.07, 1.5, 0.45, 0.8, Math.cos(a) * 0.1, 0.04, Math.sin(a) * 0.1, KIT.goldDark, 0);
  }
  p.cyl(0.05, 0.12, 0.08, 0, 0.05, 0, KIT.goldDark, 8);
  const pole = [
    [0.001, 0.09], [0.03, 0.09], [0.024, 0.2], [0.04, 0.3], [0.022, 0.4], [0.022, 0.62], [0.045, 0.7], [0.026, 0.78], [0.026, 0.9], [0.05, 0.95], [0.001, 0.95],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  p.add(new THREE.LatheGeometry(pole, 7), KIT.gold, { wobble: 0.001 });
  // Drip dish and a fat pillar candle.
  if (!withCandle) return p.build();
  p.add(new THREE.CylinderGeometry(0.045, 0.052, STAND_WAX_TOP - 1.0, 8, 1).translate(0, (STAND_WAX_TOP + 1.0) / 2, 0), KIT.bone, { wobble: 0.003 });
  p.lump(0.012, 0.8, 3, 0.8, 0.046, 1.12, 0.01, KIT.boneDark, 0);
  p.lump(0.011, 0.8, 2.4, 0.8, -0.03, 1.13, -0.036, KIT.boneDark, 0);
  p.add(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 4, 1).translate(0, STAND_WAX_TOP + 0.01, 0), KIT.black, { wobble: 0 });
  return p.build();
}

/** A teardrop flame, 1 m tall, centred on the origin. Plain geometry with no colours: it uses an emissive clay material. */
export function buildFlameGeometry(): THREE.BufferGeometry {
  const profile = [
    [0.0, -0.5], [0.028, -0.46], [0.05, -0.32], [0.05, -0.12], [0.036, 0.14], [0.016, 0.34], [0.0, 0.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(profile, 7);
  g.computeVertexNormals();
  return g;
}
