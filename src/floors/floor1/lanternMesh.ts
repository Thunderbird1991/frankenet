// Procedural clay lantern for Floor 1: a dark iron frame and a glowing core. No art file exists, so both are built here.
// Pure Three.js geometry, no scene access. The caller owns the geometries and frees them through the floor scope.
// Wobble is a pure function of the vertex position, so shared corners move together and no seam opens (no Math.random).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../../engine/palette';

/** Dark iron: the bruised purple of the Palette, darkened. */
export const LANTERN_IRON_COLOR = new THREE.Color(PALETTE.bruisedPurple).multiplyScalar(0.45).getHex();

/** Size of the whole lantern, centred on its position. Matches the old greybox box height. */
export const LANTERN_MESH_HEIGHT = 0.32;

const WOBBLE = 0.004; // metres of hand-pressed unevenness

function wobble(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(
      i,
      x + Math.sin(y * 137 + z * 91) * WOBBLE,
      y + Math.sin(x * 113 + z * 67) * WOBBLE,
      z + Math.sin(x * 79 + y * 151) * WOBBLE,
    );
  }
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** Base plate, four corner posts, a pyramid roof and a hanging ring, merged into one geometry. */
export function buildLanternFrameGeometry(): THREE.BufferGeometry {
  const post = 0.085;
  const parts: THREE.BufferGeometry[] = [
    box(0.2, 0.03, 0.2, 0, -0.15, 0),
    ...[
      [-post, -post],
      [post, -post],
      [-post, post],
      [post, post],
    ].map(([x, z]) => box(0.02, 0.22, 0.02, x as number, -0.025, z as number)),
    // Four sided cone, turned a quarter so its corners sit over the posts.
    new THREE.ConeGeometry(0.14, 0.09, 4, 1).rotateY(Math.PI / 4).translate(0, 0.12, 0),
    new THREE.TorusGeometry(0.022, 0.007, 6, 10).translate(0, 0.158, 0),
  ];
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return wobble(merged);
}

/** The glowing core: a slightly squashed lump of clay in the middle of the frame. */
export function buildLanternCoreGeometry(): THREE.BufferGeometry {
  return wobble(new THREE.IcosahedronGeometry(0.06, 1).scale(1, 1.25, 1).translate(0, -0.02, 0));
}
