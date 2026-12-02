// Procedural clay end door for each Floor 1 corridor: heavy planks, iron straps with studs, a brace and a ring handle,
// plus the stone posts and lintel that fill the gaps round it.
// Door local frame: centred on the layout prop `target-door-*` (2.0 x 2.4 x 0.3). The door sinks into the floor when it
// opens, so the surround is a separate InstancedMesh that stays put.
// Surround local frame: origin on the floor, at the middle of the door, at the door's z.
import * as THREE from 'three';
import { hash3, KIT, Parts } from '../shared/clayKit';
import { CORRIDOR_WIDTH } from './layout';

export const DOOR_MODEL_SIZE = [2, 2.4, 0.3] as const;

/** Height of the surround's lintel. The door text plate sits above it, on the end wall. */
const FRAME_TOP = 2.55;

export function buildDoorGeometry(): THREE.BufferGeometry {
  const [w, h, d] = DOOR_MODEL_SIZE;
  const p = new Parts();
  const boards = 8;
  const bw = w / boards;
  for (let i = 0; i < boards; i++) {
    const x = -w / 2 + bw * (i + 0.5);
    const j = hash3(i, 3, 1);
    const bh = h - 0.04 - 0.08 * j;
    // Each board sits a little proud or recessed, like planks nailed on by hand.
    const dz = (hash3(i, 5, 2) - 0.5) * 0.04;
    p.box(bw - 0.012, bh, d * 0.6, x, -h / 2 + bh / 2 + 0.02, dz, new THREE.Color(KIT.wood).multiplyScalar(0.8 + 0.5 * j).getHex(), 0.012);
  }
  for (const side of [-1, 1]) {
    const z = side * (d * 0.3 + 0.02);
    // Two iron straps, studded, and a diagonal brace.
    for (const y of [-0.8, 0.8]) {
      p.flat(w - 0.08, 0.16, 0.04, 0, y, z, KIT.iron);
      for (let s = 0; s < 8; s++) p.flat(0.045, 0.045, 0.03, -w / 2 + 0.2 + s * ((w - 0.4) / 7), y, z + side * 0.025, KIT.goldDark);
    }
    p.add(new THREE.BoxGeometry(0.1, 2.0, 0.035).rotateZ(0.9).translate(0, 0, z), KIT.ironLight, { wobble: 0.003 });
    // Ring handle on a plate, at the seam.
    p.flat(0.16, 0.16, 0.04, 0.1, 0, z + side * 0.015, KIT.iron);
    p.add(new THREE.TorusGeometry(0.1, 0.016, 5, 10).translate(0.1, -0.1, z + side * 0.05), KIT.gold, { wobble: 0 });
  }
  return p.build();
}

/** Posts beside the door and a lintel over it, filling the gap between the leaf and each corridor wall (0.25 m for the procedural 2.0 m door). Unit geometry, no scale. */
export function buildDoorSurroundGeometry(leafWidth: number = DOOR_MODEL_SIZE[0]): THREE.BufferGeometry {
  const stone = new THREE.Color(KIT.purple).multiplyScalar(1.5).getHex();
  const light = new THREE.Color(KIT.purple).multiplyScalar(2.0).getHex();
  const hw = CORRIDOR_WIDTH / 2;
  const door = leafWidth / 2;
  const gap = hw - door;
  const p = new Parts();
  for (const side of [-1, 1]) {
    const x = side * (door + gap / 2);
    p.flat(gap, FRAME_TOP, 0.4, x, FRAME_TOP / 2, 0, stone);
    // Chamfered cap and a block of foot stone.
    p.box(gap + 0.04, 0.12, 0.44, x, FRAME_TOP - 0.06, 0, light, 0.03);
    p.flat(gap + 0.04, 0.16, 0.44, x, 0.08, 0, light);
  }
  // Lintel over the door and a sill stone on the floor.
  p.box(CORRIDOR_WIDTH, 0.18, 0.42, 0, FRAME_TOP - 0.09, 0, stone, 0.03);
  p.flat(leafWidth, 0.03, 0.44, 0, 0.015, 0, KIT.ironLight);
  return p.build();
}
