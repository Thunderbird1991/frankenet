// The textured stone wall of Floor 1. Once stone-labyrinth.webp has loaded, the instanced stone blocks are hidden and one
// flat panel per wall face is drawn instead, so the texture is not stretched over each block. The panels stand on the same
// faces as the blocks (the collider faces), 1 cm into the room, from the floor to the ceiling. The plinth and cornice trim
// stand further out and still show.
import * as THREE from 'three';
import { KIT, Parts } from '../shared/clayKit';
import type { WallFace } from './shellPlan';

/** How far the panel stands off the backing wall, in metres. */
const OFFSET = 0.01;

/** One merged geometry with a quad per face. The vertex colour is a purple that `retintGeometry` turns into a light wash. */
export function buildWallPanelGeometry(faces: readonly WallFace[], height: number): THREE.BufferGeometry {
  const p = new Parts();
  for (const f of faces) {
    const len = f.to - f.from;
    const mid = (f.from + f.to) / 2;
    const plane = new THREE.PlaneGeometry(len, height);
    if (f.axis === 'z') {
      // A plane faces +Z. Turn it round for a face that looks toward -Z.
      if (f.normal === -1) plane.rotateY(Math.PI);
      plane.translate(mid, height / 2, f.at + f.normal * OFFSET);
    } else {
      plane.rotateY((f.normal * Math.PI) / 2);
      plane.translate(f.at + f.normal * OFFSET, height / 2, mid);
    }
    p.add(plane, KIT.purple, { wobble: 0, jitter: 0.08 });
  }
  return p.build();
}
