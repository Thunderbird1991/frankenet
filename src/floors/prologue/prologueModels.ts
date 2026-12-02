// Optional .glb art for the Prologue, the same way as the Finale (see ../finale/finaleModels.ts). If
// `public/assets/models/prologue-workbench.glb` exists, the floor loads it through the engine's ModelSource and uses it instead
// of the procedural workbench, scaled to the bench collider and facing the player. If the file is missing, the procedural
// workbench stays. Nothing here runs a request in tests (no `location`).
import { CONFIG } from '../../engine/config';
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';
import { ART_FILES } from '../shared/artTextures';
import { createBrowserTextureSource } from '../../engine/textureSource';
import type { TextureSource } from '../../engine/textureSource';
import { PROLOGUE_FRANKENSTEIN } from './layout';

export type { ModelSource, TextureSource };

export const PROLOGUE_MODEL_DIR = '/assets/models/';

export type PrologueModelKey = 'workbench' | 'frankenstein';

export const PROLOGUE_MODEL_FILES: Readonly<Record<PrologueModelKey, string>> = Object.freeze({
  workbench: 'prologue-workbench.glb',
  frankenstein: 'prologue-frankenstein.glb',
});

/** The browser source for the Prologue's folder, or null outside a browser. */
export function createPrologueModelSource(): ModelSource | null {
  return createBrowserModelSource(PROLOGUE_MODEL_DIR);
}

/**
 * The art that already lives in `public/assets/props/` (the folder the engine's props loader reads), and the textures in
 * `public/assets/textures/`. Each is optional: a missing or broken file keeps the procedural look.
 */
export const PROLOGUE_PROP_DIR = CONFIG.glb.propsPath;
export const PROLOGUE_PROP_FILES = Object.freeze({ candles: 'candles.glb', hangingCables: 'hanging-cables.glb' });
export const PROLOGUE_TEXTURE_DIR = '/assets/textures/';
export const PROLOGUE_TEXTURE_FILES = Object.freeze({ brick: ART_FILES.brick, floor: ART_FILES.flagstone });

/** The browser source for the props folder, or null outside a browser. */
export function createProloguePropSource(): ModelSource | null {
  return createBrowserModelSource(PROLOGUE_PROP_DIR);
}

/** The browser source for the textures folder, or null outside a browser. */
export function createPrologueTextureSource(): TextureSource | null {
  return createBrowserTextureSource(PROLOGUE_TEXTURE_DIR);
}

/**
 * Boxes the loaded models are fitted into, in metres. One candle: the candle stub's height, as wide as it is tall (the
 * model is a candle in a dish and is about as wide as it is tall). One cable: the cable's full length, 0.4 m across.
 */
export const CANDLE_MODEL_SIZE = [0.3, 0.3, 0.3] as const;
export const CABLE_MODEL_SIZE = [0.4, 1.4, 0.4] as const;
/**
 * Triangles per copy after the models are simplified at load. The files hold 3.2k (candle) and 4.4k (cable) triangles,
 * and the floor draws 6 and 10 copies, so unsimplified they would put the floor at about 100k triangles. The budget is 50k.
 */
export const CANDLE_MODEL_TRIANGLES = 700;
export const CABLE_MODEL_TRIANGLES = 900;

/**
 * Box the Frankenstein patient model is fitted into, and the box of its collider (see layout.ts). The model's own
 * proportions are 0.67 x 1.0 x 0.37, so inside this box the height (2.5 m) sets the scale, not the width or depth.
 */
export const FRANKENSTEIN_MODEL_SIZE = [PROLOGUE_FRANKENSTEIN.width, PROLOGUE_FRANKENSTEIN.height, PROLOGUE_FRANKENSTEIN.depth] as const;
