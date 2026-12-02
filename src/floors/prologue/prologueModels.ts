// Optional .glb art for the Prologue, the same way as the Finale (see ../finale/finaleModels.ts). If
// `public/assets/models/prologue-workbench.glb` exists, the floor loads it through the engine's ModelSource and uses it instead
// of the procedural workbench, scaled to the bench collider and facing the player. If the file is missing, the procedural
// workbench stays. Nothing here runs a request in tests (no `location`).
import { createBrowserModelSource } from '../../engine/modelSource';
import type { ModelSource } from '../../engine/modelSource';

export type { ModelSource };

export const PROLOGUE_MODEL_DIR = '/assets/models/';

export type PrologueModelKey = 'workbench';

export const PROLOGUE_MODEL_FILES: Readonly<Record<PrologueModelKey, string>> = Object.freeze({
  workbench: 'prologue-workbench.glb',
});

/** The browser source for the Prologue's folder, or null outside a browser. */
export function createPrologueModelSource(): ModelSource | null {
  return createBrowserModelSource(PROLOGUE_MODEL_DIR);
}
