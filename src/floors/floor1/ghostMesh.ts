// Procedural clay packet ghost for the Floor 1 hall: a lumpy sheet-like ghost with a wavy hem, hollow eyes and two
// stubby arms holding a small gold packet. It floats over the hall floor and faces +Z, toward the spawn.
// Local frame: centred on the layout prop `packet-ghost` (0.6 x 0.6 x 0.6).
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';

export const GHOST_SIZE = [0.6, 0.6, 0.6] as const;

export function buildGhostGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Body: a bell of clay whose hem is pulled into waves.
  const body = new THREE.CylinderGeometry(0.17, 0.27, 0.5, 14, 3, true).translate(0, -0.02, 0);
  const pos = body.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > -0.2) continue;
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    pos.setY(i, y + 0.05 * Math.sin(a * 5) + 0.02 * Math.sin(a * 11));
  }
  p.add(body, KIT.bone, { wobble: 0.004 });
  // The head on top. The bell is open underneath: the camera never looks up into it.
  p.lump(0.2, 1, 0.95, 0.95, 0, 0.26, 0, KIT.bone, 2);
  // Hollow eyes and mouth.
  for (const x of [-0.07, 0.07]) p.lump(0.04, 1, 1.4, 0.6, x, 0.29, 0.18, KIT.black, 1);
  p.lump(0.04, 1.3, 0.8, 0.6, 0, 0.18, 0.18, KIT.black, 1);
  // Arms reaching forward with the packet between them.
  for (const x of [-0.19, 0.19]) p.lump(0.06, 0.8, 0.8, 1.6, x, 0.02, 0.1, KIT.boneDark, 1);
  p.box(0.15, 0.11, 0.15, 0, 0.0, 0.24, KIT.gold, 0.03);
  p.flat(0.16, 0.025, 0.03, 0, 0.0, 0.24, KIT.blood);
  p.flat(0.03, 0.115, 0.16, 0, 0.0, 0.24, KIT.blood);
  // A faint verdigris stain on the hem, so it reads as a network ghost.
  p.lump(0.1, 1, 0.5, 0.9, -0.12, -0.2, 0.1, KIT.verdigris, 1);
  // Scale to sit inside the 0.6 m layout box (the head and hem wave stick out of it a little otherwise).
  const g = p.build();
  g.scale(0.78, 0.78, 0.78);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
