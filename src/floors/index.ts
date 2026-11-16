import type { FloorModule } from '../engine/floorContext';
import { createFloor1 } from './floor1';
import { createFinale } from './finale';
import { createFloor2 } from './floor2';
import { createPrologueFloor } from './prologue';
import type { FloorId } from './types';

/** Floor registry. Each factory returns a fresh module for every mount. */
export const FLOORS: Partial<Record<FloorId, () => FloorModule>> = {
  prologue: createPrologueFloor,
  floor1: createFloor1,
  floor2: createFloor2,
  finale: createFinale,
};
