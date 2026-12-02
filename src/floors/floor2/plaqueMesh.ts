// Procedural clay entity sign for Floor 2: an old oak plaque in a brass frame, hung from two chains.
// Local frame: origin at the centre of the text plate, front toward +Z. The text plane (2.4 m by 0.6 m) lies at z = 0
// and is drawn by the floor visuals, so the backing board stays behind it and the brass bars stay outside it.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const PLAQUE_SIZE = [2.6, 0.78, 0.1] as const;
/** The chains run from the top of the frame up to the ceiling. */
export function buildPlaqueGeometry(chainLength: number): THREE.BufferGeometry {
  const p = new Parts();
  const [w, h] = PLAQUE_SIZE;
  // Oak backing board, a little proud of the wall plane behind the text.
  p.box(w - 0.08, h - 0.08, 0.04, 0, 0, -0.03, KIT.wood, 0.02);
  // Brass frame: four bars, then rivets at the corners and the middle of each long bar.
  const bar = 0.07;
  p.box(w, bar, 0.07, 0, h / 2 - bar / 2, -0.015, KIT.gold, 0.012);
  p.box(w, bar, 0.07, 0, -h / 2 + bar / 2, -0.015, KIT.gold, 0.012);
  p.box(bar, h, 0.07, -w / 2 + bar / 2, 0, -0.015, KIT.gold, 0.012);
  p.box(bar, h, 0.07, w / 2 - bar / 2, 0, -0.015, KIT.gold, 0.012);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) p.lump(0.026, 1, 1, 0.7, sx * (w / 2 - bar / 2), sy * (h / 2 - bar / 2), 0.03, KIT.goldDark, 0);
    p.lump(0.018, 1, 1, 0.7, sx * 0.6, h / 2 - bar / 2, 0.025, KIT.goldDark, 0);
    p.lump(0.018, 1, 1, 0.7, sx * 0.6, -h / 2 + bar / 2, 0.025, KIT.goldDark, 0);
  }
  // Crest on top: a clay scroll with a finial.
  p.lump(0.1, 1.8, 0.7, 0.5, 0, h / 2 + 0.05, -0.01, KIT.gold, 1);
  p.lump(0.035, 1, 1, 1, 0, h / 2 + 0.13, -0.01, KIT.goldDark, 0);
  // Two chains from the upper corners to the ceiling, with links drawn as thin rings of clay.
  const top = h / 2;
  for (const sx of [-0.9, 0.9]) {
    p.add(new THREE.CylinderGeometry(0.01, 0.01, chainLength, 5, 1).translate(sx, top + chainLength / 2, -0.01), KIT.iron, { wobble: 0.0005 });
    const links = Math.floor(chainLength / 0.18);
    for (let i = 0; i < links; i++) p.lump(0.02, 1, 1.5, 0.7, sx, top + 0.1 + i * 0.18, -0.01, KIT.ironLight, 0);
  }
  return p.build();
}

/** Where the text plane sits and how large it is (the same numbers the visuals use). */
export const PLAQUE_TEXT = [2.4, 0.6] as const;
