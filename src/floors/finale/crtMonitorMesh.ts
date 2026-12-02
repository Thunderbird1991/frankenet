// Procedural clay CRT monitor for the Finale: a chunky old tube set on a small cabinet, with a rounded bezel,
// a tapered back, knobs and vents. The curved screen is its own mesh so the trace chart (a DataTexture) can sit on it.
// Local frame: origin on the floor at the middle of the base, the front faces +Z.
// Size 1.0 (x) by 1.6 (y) by 0.6 (z): the layout's `crt-oscilloscope` box and collider.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { KIT, Parts } from '../shared/clayKit';

export const CRT_MODEL_SIZE = [1, 1.6, 0.6] as const;

/** Where the screen sits in the local frame. The front of its bulge stays inside the layout box. */
export const CRT_SCREEN = Object.freeze({ y: 1.15, z: 0.282, width: 0.74, height: 0.58, bulge: 0.016 });

/** Pulls every vertex behind the middle plane towards the axis, so a box becomes a tube's tapered back. */
function taperBack(g: THREE.BufferGeometry, depth: number, to: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z >= 0) continue;
    const k = 1 - (1 - to) * Math.min(1, -z / (depth / 2));
    pos.setX(i, pos.getX(i) * k);
    pos.setY(i, pos.getY(i) * k);
  }
  return g;
}

/** Cabinet, tube, bezel, knobs, vents and cables as one merged geometry. */
export function buildCrtGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  const bodyY = 1.11; // centre of the tube and bezel

  // Cabinet with feet, two drawers and knobs.
  p.box(0.96, 0.56, 0.56, 0, 0.34, 0, KIT.wood, 0.03);
  for (const x of [-0.4, 0.4]) for (const z of [-0.2, 0.2]) p.cyl(0.04, 0.05, 0.06, x, 0.03, z, KIT.iron, 6);
  for (const x of [-0.24, 0.24]) {
    p.box(0.4, 0.2, 0.02, x, 0.34, 0.285, KIT.bloodDark, 0.01);
    p.add(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 8, 1).rotateX(Math.PI / 2).translate(x, 0.34, 0.295), KIT.gold);
  }
  // Top plate where the tube stands.
  p.box(0.98, 0.04, 0.58, 0, 0.64, 0, KIT.iron, 0.015);

  // Tapered back of the tube: a rounded box whose rear half shrinks.
  p.add(taperBack(new RoundedBoxGeometry(0.86, 0.8, 0.44, 2, 0.05), 0.44, 0.45).translate(0, bodyY, -0.04), KIT.boneDark);
  // Neck at the very back.
  p.add(new THREE.CylinderGeometry(0.06, 0.08, 0.08, 8, 1).rotateX(Math.PI / 2).translate(0, bodyY, -0.25), KIT.iron);

  // Chunky rounded bezel on the front.
  p.add(new RoundedBoxGeometry(0.96, 0.9, 0.14, 3, 0.07).translate(0, bodyY, 0.21), KIT.bone, { wobble: 0.003 });
  // Dark frame around the screen, and the control strip below it.
  const sx = CRT_SCREEN.width / 2 + 0.025;
  const sy = CRT_SCREEN.height / 2 + 0.025;
  const fy = CRT_SCREEN.y;
  p.flat(CRT_SCREEN.width + 0.1, 0.03, 0.03, 0, fy + sy, 0.272, KIT.black);
  p.flat(CRT_SCREEN.width + 0.1, 0.03, 0.03, 0, fy - sy, 0.272, KIT.black);
  p.flat(0.03, CRT_SCREEN.height + 0.05, 0.03, -sx, fy, 0.272, KIT.black);
  p.flat(0.03, CRT_SCREEN.height + 0.05, 0.03, sx, fy, 0.272, KIT.black);
  p.box(0.62, 0.05, 0.02, -0.12, 0.76, 0.282, KIT.boneDark, 0.008);
  for (const x of [0.26, 0.36]) {
    p.add(new THREE.CylinderGeometry(0.03, 0.034, 0.03, 8, 1).rotateX(Math.PI / 2).translate(x, 0.76, 0.285), KIT.iron);
  }
  p.add(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6, 1).rotateX(Math.PI / 2).translate(0.42, 0.76, 0.287), KIT.amberDark);

  // A cable out of the back, down the wall side.
  p.tube(
    [new THREE.Vector3(0, bodyY, -0.28), new THREE.Vector3(0.1, 0.9, -0.285), new THREE.Vector3(0.3, 0.45, -0.285), new THREE.Vector3(0.5, 0.1, -0.27)],
    0.02,
    KIT.blood,
    14,
    5,
  );
  return p.build();
}

/** Top of the cabinet's plate, where a loaded monitor model stands. */
export const CRT_CABINET_TOP = 0.66;

/** Only the cabinet of the procedural CRT: feet, drawers, knobs and the top plate. A loaded monitor model stands on it. */
export function buildCrtCabinetGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.box(0.96, 0.56, 0.56, 0, 0.34, 0, KIT.wood, 0.03);
  for (const x of [-0.4, 0.4]) for (const z of [-0.2, 0.2]) p.cyl(0.04, 0.05, 0.06, x, 0.03, z, KIT.iron, 6);
  for (const x of [-0.24, 0.24]) {
    p.box(0.4, 0.2, 0.02, x, 0.34, 0.285, KIT.bloodDark, 0.01);
    p.add(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 8, 1).rotateX(Math.PI / 2).translate(x, 0.34, 0.295), KIT.gold);
  }
  p.box(0.98, 0.04, 0.58, 0, 0.64, 0, KIT.iron, 0.015);
  return p.build();
}

/** The glass: a slightly bulging plane with the usual 0..1 uv, so the trace texture maps across it. */
export function buildCrtScreenGeometry(): THREE.BufferGeometry {
  const { width, height, bulge } = CRT_SCREEN;
  const g = new THREE.PlaneGeometry(width, height, 10, 8);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) / (width / 2)) ** 2;
    const v = (pos.getY(i) / (height / 2)) ** 2;
    pos.setZ(i, bulge * (1 - (u + v) / 2));
  }
  g.computeVertexNormals();
  return g;
}
