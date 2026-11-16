import type * as THREE from 'three';
import type { FloorLayout } from '../floors/types';
import type { EngineEvents } from './events';
import type { FloorScope } from './floorScope';
import type { Registry } from './registry';
import type { StopMotionClock } from './stopMotion';

/** A placeholder block that a .glb may later replace. */
export interface PlaceholderRef {
  name: string;
  object: THREE.Object3D;
  hero: boolean;
}

/** Minimal lighting rig surface. Task 6.4 provides the real LightingRig. */
export interface RigLike {
  /** Stepped flicker update, called once per frame with the stop-motion clock time. */
  update?(clockTime: number): void;
  dispose(): void;
}

/** Minimal GLB loader surface. Task 10.2 provides the real GlbLoader. */
export interface GlbLike {
  loadFloor(placeholders: readonly PlaceholderRef[]): void;
  cancelAll(): void;
}

export interface FloorContext {
  camera: THREE.PerspectiveCamera;
  clock: StopMotionClock;
  scope: FloorScope;
  registry: Registry;
  rig: RigLike;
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
