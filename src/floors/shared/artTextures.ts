// Image textures for the room surfaces (walls, floors, archways). Every floor loads its own files when it mounts, from
// `public/assets/textures/`, so nothing here is fetched on the title screen. The files are WebP, 1024 px, under 300 KB.
//
// The textures go on the existing clay material (ctx.clay), so the lights still colour them: candle glow, lantern glow,
// the possession red and the shared bump map all keep working. The geometry already has metre-based uv from clayKit's
// box projection (1.1 uv per metre), so `repeat` alone sets how large one tile is on the wall.
import * as THREE from 'three';
import type { FloorContext } from '../../engine/floorContext';
import { createBrowserTextureSource } from '../../engine/textureSource';
import type { TextureSource } from '../../engine/textureSource';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash3, triplanarUv } from './clayKit';

export type { TextureSource };

export const ART_TEXTURE_DIR = '/assets/textures/';

/** The converted files, by surface. Each floor lists the ones it uses in FLOOR_TEXTURES below. */
export const ART_FILES = Object.freeze({
  brick: 'brick-crypt.webp',
  stone: 'stone-labyrinth.webp',
  wood: 'wood-ouija.webp',
  tile: 'tile-theater.webp',
  flagstone: 'floor-flagstone.webp',
  map: 'ouija-world-map.webp',
} as const);

/** Which files each floor loads, and no others. Used by the tests to prove the title screen loads none. */
export const FLOOR_TEXTURES = Object.freeze({
  prologue: [ART_FILES.brick, ART_FILES.flagstone],
  floor1: [ART_FILES.stone, ART_FILES.flagstone],
  floor2: [ART_FILES.wood, ART_FILES.flagstone, ART_FILES.map],
  finale: [ART_FILES.tile, ART_FILES.flagstone],
} as const);

/** One texture tile covers this many metres of wall or floor. */
export const TILE_METRES = 2;
/** clayKit.triplanarUv writes this many uv per metre. */
const UV_PER_METRE = 1.1;
const ANISOTROPY = 8;

/** The browser source for the textures folder, or null where there is no page (tests, node). */
export function createArtTextureSource(): TextureSource | null {
  return createBrowserTextureSource(ART_TEXTURE_DIR);
}

/**
 * Tiles `tex` once every `metres` on geometry with clayKit uv: repeating, sRGB, mipmapped and sharp at a slant.
 * Returns the same texture.
 */
export function tuneTexture(tex: THREE.Texture, metres: number = TILE_METRES): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / (metres * UV_PER_METRE), 1 / (metres * UV_PER_METRE));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

/** A texture that fills one surface once, such as the ouija map on its plane: sRGB, mipmapped, sharp at a slant. */
export function fitTexture(tex: THREE.Texture): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

/** How much of the old palette colour stays in the tint. 0 is plain white, 1 is the full palette colour. */
const PALETTE_SHARE = 0.3;

/**
 * Rewrites the vertex colours of a geometry so they tint a texture instead of painting the surface. The procedural
 * colours are dark (a purple at 0.1 brightness would turn any texture black), so each one keeps only its hue,
 * mixed 30% into white, with a small per-vertex brightness change that is a pure function of the position.
 * The `color` attribute is rewritten in place. Geometry without one is left alone.
 */
export function retintGeometry(geometry: THREE.BufferGeometry): void {
  const color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!color || !pos) return;
  for (let i = 0; i < color.count; i++) {
    const r = color.getX(i);
    const g = color.getY(i);
    const b = color.getZ(i);
    const peak = Math.max(r, g, b, 1e-4);
    const k = 0.9 + 0.2 * hash3(pos.getX(i), pos.getY(i), pos.getZ(i));
    const mixTint = (c: number): number => (1 - PALETTE_SHARE + PALETTE_SHARE * (c / peak)) * k;
    color.setXYZ(i, mixTint(r), mixTint(g), mixTint(b));
  }
  color.needsUpdate = true;
}

/** A surface that takes a texture: one clay material, and every geometry drawn with it. */
export interface SkinTarget {
  readonly material: THREE.MeshStandardMaterial;
  readonly geometries: readonly THREE.BufferGeometry[];
  /** Colour gain on the material (above 1 brightens). The clay textures are dark next to a bare clay colour. */
  readonly gain: number;
}

/** Puts a texture on a target: tuned, tracked in the floor scope, set as the material map, and the vertex colours retinted. */
export function skin(ctx: FloorContext, tex: THREE.Texture, target: SkinTarget, metres: number = TILE_METRES): void {
  ctx.scope.texture(tuneTexture(tex, metres));
  for (const g of target.geometries) retintGeometry(g);
  target.material.map = tex;
  target.material.color.setScalar(target.gain);
  target.material.needsUpdate = true;
}

/**
 * Loads the named files from a floor's texture source. Resolves to one texture per file, in order, with null for a file
 * that is missing or broken (that surface keeps its procedural look). Resolves to null when the floor was disposed
 * meanwhile: the textures that arrived are freed. Never throws.
 */
export async function loadArt(
  source: TextureSource,
  isDisposed: () => boolean,
  label: string,
  files: readonly string[],
): Promise<Array<THREE.Texture | null> | null> {
  try {
    const loaded = await Promise.all(files.map((f) => source.load(f)));
    if (isDisposed()) {
      for (const t of loaded) t?.dispose();
      return null;
    }
    return loaded;
  } catch (err) {
    if (!isDisposed()) console.warn(`[frankenet] ${label} textures: ${err instanceof Error ? err.message : String(err)}, keeping the procedural look`);
    return null;
  }
}

/** A textured floor panel: one flat plane just above the procedural floor, with clayKit uv, so the tile size matches the walls. */
export function buildFloorPanel(rects: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>, y: number): THREE.BufferGeometry {
  const parts = rects.map((r) =>
    new THREE.PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ)
      .rotateX(-Math.PI / 2)
      .translate((r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2),
  );
  const merged = parts.length === 1 ? (parts[0] as THREE.BufferGeometry) : mergeGeometries(parts, false);
  if (parts.length > 1) for (const g of parts) g.dispose();
  triplanarUv(merged);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
