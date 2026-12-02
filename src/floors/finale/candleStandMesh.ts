// Procedural clay candle stand for the Finale. The lighting rig puts a flame (or a real light) at each layout candle
// position, 1.5 m up. Without a stand those flames hang in the air, so each gets an iron pole, a dish and a wax stub.
// Local frame: origin on the floor under the flame. The candle top is at y = 1.43, just under the flame.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

/** Height of the top of the wax, below the flame at 1.5 m. */
export const CANDLE_TOP_Y = 1.43;

/** Dish rim height: the wax (or a loaded candle model) rests on it. */
export const DISH_TOP_Y = 1.19;

/** withCandle false leaves out the wax stub, for a loaded candle model that stands on the dish instead. */
export function buildCandleStandGeometry(withCandle = true): THREE.BufferGeometry {
  const p = new Parts();
  p.cyl(0.16, 0.2, 0.06, 0, 0.03, 0, KIT.iron, 8);
  p.cyl(0.025, 0.035, 1.12, 0, 0.6, 0, KIT.ironLight, 6);
  p.cyl(0.05, 0.05, 0.03, 0, 0.8, 0, KIT.goldDark, 8);
  p.cyl(0.11, 0.05, 0.05, 0, 1.17, 0, KIT.iron, 8);
  if (!withCandle) return p.build();
  // Wax stub with a drip lump down one side.
  p.add(new THREE.CylinderGeometry(0.032, 0.036, CANDLE_TOP_Y - 1.19, 7, 1).translate(0, (CANDLE_TOP_Y + 1.19) / 2, 0), KIT.bone, { wobble: 0.003 });
  p.lump(0.02, 0.8, 1.6, 0.8, 0.03, 1.34, 0.0, KIT.boneDark, 1);
  return p.build();
}
