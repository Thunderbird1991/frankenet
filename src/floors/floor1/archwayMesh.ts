// Procedural clay archway for Floor 1: a carved stone header with an elliptical arch, voussoir stones, a keystone,
// a cornice and carved roundels, between two fluted pilasters. The wooden plaque board for the target sign is a separate
// mesh, because Floor1Visuals hides it for an unused corridor and draws the sign text on a plate in front of it.
// Local frame (archway): origin on the floor at the middle of the opening, on the hall face of the north wall.
// The hall is toward +Z, the corridor toward -Z. The opening is the corridor width, so no walkable space is taken.
import * as THREE from 'three';
import { KIT, Parts } from '../finale/clayKit';
import { ARCH_LINTEL, CORRIDOR_WIDTH } from './layout';
import { PILASTER_WIDTH, WALL_HEIGHT } from './shellPlan';

/** Box the archway fits in, for a .glb: the opening width, the wall height and the wall thickness. */
export const ARCHWAY_SIZE = [CORRIDOR_WIDTH, WALL_HEIGHT, ARCH_LINTEL.depth] as const;

/** Height of the arch's springline and apex. The text plate starts at the apex, so nothing hangs below 2.5 m. */
const SPRING = 2.2;
const RISE = ARCH_LINTEL.bottom - SPRING;
const HALF = CORRIDOR_WIDTH / 2;
const STONE = new THREE.Color(KIT.purple).multiplyScalar(1.5).getHex();
const STONE_LIGHT = new THREE.Color(KIT.purple).multiplyScalar(2.0).getHex();

export function buildArchwayGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // Header: the wall above the opening, with the arch cut out of its underside.
  const shape = new THREE.Shape();
  shape.moveTo(-HALF, SPRING);
  shape.absellipse(0, SPRING, HALF, RISE, Math.PI, 0, true, 0);
  shape.lineTo(HALF, WALL_HEIGHT);
  shape.lineTo(-HALF, WALL_HEIGHT);
  shape.closePath();
  const header = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 14 });
  header.translate(0, 0, -0.28);
  p.add(header, STONE, { wobble: 0.003, jitter: 0.1 });

  // Cornice along the top, as on the other walls.
  p.flat(CORRIDOR_WIDTH, 0.14, 0.09, 0, WALL_HEIGHT - 0.07, 0.04, KIT.wood);

  // Voussoir stones round the curve on both sides, measured up from the springline. The middle is left bare for the plate.
  for (const side of [-1, 1]) {
    [8, 28, 48].forEach((deg, i) => {
      const phi = (deg * Math.PI) / 180;
      const px = side * HALF * Math.cos(phi);
      const py = SPRING + RISE * Math.sin(phi);
      // The stone lies along the tangent of the ellipse and sits just outside it.
      const angle = Math.atan2(RISE * Math.cos(phi), -side * HALF * Math.sin(phi));
      let nx = (side * Math.cos(phi)) / HALF;
      let ny = Math.sin(phi) / RISE;
      const nl = Math.hypot(nx, ny);
      nx /= nl;
      ny /= nl;
      p.add(
        new THREE.BoxGeometry(0.3, 0.16, 0.05).rotateZ(angle).translate(px + nx * 0.08, py + ny * 0.08, 0.04),
        i % 2 === 0 ? STONE_LIGHT : STONE,
        { wobble: 0.003 },
      );
    });
  }
  // Keystone under the plate, and a gold roundel in each corner of the header.
  p.box(0.24, 0.22, 0.07, 0, ARCH_LINTEL.bottom - 0.05, 0.035, STONE_LIGHT, 0.03);
  for (const side of [-1, 1]) {
    p.add(new THREE.TorusGeometry(0.1, 0.014, 5, 12).translate(side * 1.0, 2.8, 0.03), KIT.gold, { wobble: 0 });
    p.lump(0.04, 1, 1, 0.5, side * 1.0, 2.8, 0.03, KIT.goldDark, 1);
  }

  // Pilasters: a fluted shaft with a base and a capital, on each side, on the hall face.
  for (const side of [-1, 1]) {
    const cx = side * (HALF + PILASTER_WIDTH / 2);
    p.box(PILASTER_WIDTH, 0.16, 0.1, cx, 0.2, 0.05, STONE_LIGHT, 0.02);
    p.flat(PILASTER_WIDTH, WALL_HEIGHT - 0.14 - 0.28 - 0.14, 0.07, cx, (0.28 + WALL_HEIGHT - 0.28) / 2, 0.035, STONE);
    for (const f of [-0.06, 0.06]) p.flat(0.025, 2.3, 0.012, cx + f, 1.5, 0.075, KIT.bloodDark);
    p.box(PILASTER_WIDTH, 0.14, 0.11, cx, SPRING + 0.12, 0.055, STONE_LIGHT, 0.02);
  }
  return p.build();
}

/** The wooden plaque board the target sign hangs on. Origin at the layout prop `route-sign-*` (1.8 x 0.5 x 0.1 box). */
export function buildPlaqueBoardGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.flat(1.72, 0.56, 0.05, 0, 0, -0.02, KIT.wood);
  // Raised rails round the edge: the plate (1.5 x 0.5) sits inside them. The front stays at z = +0.05, behind the plate.
  p.flat(1.8, 0.05, 0.05, 0, 0.29, 0.0, KIT.bloodDark);
  p.flat(1.8, 0.05, 0.05, 0, -0.29, 0.0, KIT.bloodDark);
  p.flat(0.05, 0.6, 0.05, -0.875, 0, 0.0, KIT.bloodDark);
  p.flat(0.05, 0.6, 0.05, 0.875, 0, 0.0, KIT.bloodDark);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) p.lump(0.035, 1, 1, 0.6, sx * 0.875, sy * 0.29, 0.03, KIT.gold, 1);
  return p.build();
}
