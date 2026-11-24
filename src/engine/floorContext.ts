import type * as THREE from 'three';
import type { FloorLayout } from '../floors/types';
import type { ClayOptions } from './clayMaterial';
import type { EngineEvents } from './events';
import type { LightingRig } from './lightingRig';
import type { FloorScope } from './floorScope';
import type { Registry } from './registry';
import type { StopMotionClock } from './stopMotion';

/** A placeholder block that a .glb may later replace. */
export interface PlaceholderRef {
  name: string;
  object: THREE.Object3D;
  hero: boolean;
  /** Called after a model has replaced the placeholder, so owners of the old object can follow it. */
  onSwap?: (model: THREE.Object3D) => void;
}

/** Minimal GLB loader surface. Task 10.2 provides the real GlbLoader. */
export interface GlbLike {
  /** Floors register each placeholder block while mounting. */
  register(ref: PlaceholderRef): void;
  /** Starts loading the registered placeholders. The scene manager calls it after a mount. */
  loadFloor(): void;
  cancelAll(): void;
}

export interface FloorContext {
  camera: THREE.PerspectiveCamera;
  clock: StopMotionClock;
  scope: FloorScope;
  registry: Registry;
  /** Creates a clay material through createClayMaterial and tracks it in the floor scope. */
  clay: (options?: ClayOptions) => THREE.MeshStandardMaterial;
  rig: LightingRig;
  glb: GlbLike;
  events: EngineEvents;
  /** Fires `game-complete` through the scene manager. Never changes floor. */
  completeGame(): void;
  reducedMotion: boolean;
}

export interface FloorModule {
  /** Plain data, no WebGL. */
  readonly layout: FloorLayout;
  mount(scene: THREE.Scene, ctx: FloorContext): void;
  /** Per-frame floor animation, reads the stop-motion clock. Optional. */
  update?(): void;
  dispose(): void;
}
