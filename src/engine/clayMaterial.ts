import * as THREE from 'three';
import { generateBumpBytes } from './bumpMap';
import { CONFIG } from './config';
import { markSharedTexture } from './floorScope';

export { generateBumpBytes };

export interface ClayOptions {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
}

let sharedBump: THREE.DataTexture | null = null;
const created = new WeakSet<THREE.Material>();

function getSharedBumpMap(): THREE.DataTexture {
  if (!sharedBump) {
    const { bumpSeed, bumpSize } = CONFIG.clay;
    const tex = new THREE.DataTexture(generateBumpBytes(bumpSeed, bumpSize), bumpSize, bumpSize, THREE.RedFormat, THREE.UnsignedByteType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    markSharedTexture(tex);
    sharedBump = tex;
  }
  return sharedBump;
}

/** The one place surfaces get their material. All clay materials share one bump map. */
export function createClayMaterial(options: ClayOptions = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: options.color ?? CONFIG.clay.defaultColor,
    roughness: CONFIG.clay.roughness,
    metalness: CONFIG.clay.metalness,
    bumpMap: getSharedBumpMap(),
    bumpScale: CONFIG.clay.bumpScale,
  });
  if (options.map) mat.map = options.map;
  if (options.emissive !== undefined) mat.emissive = new THREE.Color(options.emissive);
  created.add(mat);
  return mat;
}

/** True for materials made by createClayMaterial. Used when replacing GLB materials. */
export function isClayMaterial(m: THREE.Material): boolean {
  return created.has(m);
}

/** Disposes the given materials. Never touches the shared bump map. */
export function disposeClayMaterials(materials: Iterable<THREE.Material>): void {
  for (const m of materials) m.dispose();
}

/** Engine shutdown only. */
export function disposeSharedBumpMap(): void {
  sharedBump?.dispose();
  sharedBump = null;
}

/** For tests: the live shared bump map, or null when not created yet. */
export function peekSharedBumpMap(): THREE.DataTexture | null {
  return sharedBump;
}
