// Procedural clay door of the Finale doorway, for Floor 2.
// Local frame: the centre of the 1.6 m by 2.4 m by 0.3 m door box, front toward +Z (the room). The floor module
// moves this mesh to sink it into the floor, so its origin must stay at the box centre.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';

export const DOOR_SIZE = [1.6, 2.4, 0.3] as const;

export function buildDoorGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const [w, h, d] = DOOR_SIZE;
  const front = 0.06;
  // Seven vertical planks, each a little different, and a solid core so no gap shows through.
  p.flat(w, h, 0.18, 0, 0, -d / 2 + 0.09, KIT.bloodDark);
  const n = 7;
  const pw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + pw * (i + 0.5);
    const tall = h - 0.02 - (i % 3) * 0.012;
    p.box(pw - 0.012, tall, 0.12, x, -(i % 3) * 0.006, front, KIT.wood, 0.02);
  }
  // Rails top and bottom, and three iron straps with flared ends and rivets.
  p.box(w, 0.1, 0.05, 0, h / 2 - 0.08, d / 2 - 0.03, KIT.bloodDark, 0.015);
  p.box(w, 0.12, 0.05, 0, -h / 2 + 0.1, d / 2 - 0.03, KIT.bloodDark, 0.015);
  for (const y of [-0.8, 0.0, 0.8]) {
    p.box(w - 0.12, 0.1, 0.035, 0, y, d / 2 - 0.0, KIT.iron, 0.012);
    for (const sx of [-1, 1]) {
      p.add(new THREE.CylinderGeometry(0.075, 0.05, 0.04, 4, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 4).translate(sx * (w / 2 - 0.08), y, d / 2 - 0.0), KIT.ironLight, { wobble: 0.002 });
    }
    for (let i = 0; i < 5; i++) p.lump(0.016, 1, 1, 0.7, -0.6 + i * 0.3, y, d / 2 + 0.005, KIT.ironLight, 0);
  }
  // Seal plate with a red wax seal (the door is locked), and an iron ring pull.
  p.box(0.22, 0.3, 0.04, -0.5, -0.2, d / 2 - 0.01, KIT.iron, 0.012);
  p.lump(0.07, 1, 1, 0.4, -0.5, -0.2, d / 2 + 0.01, KIT.red, 1);
  p.lump(0.02, 1, 1, 0.8, -0.5, -0.2, d / 2 + 0.03, KIT.bloodDark, 0);
  p.add(new THREE.TorusGeometry(0.075, 0.013, 5, 10).translate(0.5, -0.1, d / 2 + 0.03), KIT.ironLight, { wobble: 0.001 });
  p.lump(0.035, 1, 1, 0.6, 0.5, 0.0, d / 2 + 0.0, KIT.iron, 0);
  return p.build();
}
