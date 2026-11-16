import * as THREE from 'three';
import type { FloorId } from '../floors/types';
import { CONFIG } from './config';
import type { EngineEvents } from './events';
import type { FloorContext, FloorModule, GlbLike, RigLike } from './floorContext';
import { FloorScope } from './floorScope';
import type { Registry } from './registry';
import type { StopMotionClock } from './stopMotion';

export type { FloorId };

export const FLOOR_ORDER = ['prologue', 'floor1', 'floor2', 'finale'] as const satisfies readonly FloorId[];

export type GoToResult = { ok: true; floor: FloorId } | { ok: false; error: string };

export function isFloorId(id: string): id is FloorId {
  return (FLOOR_ORDER as readonly string[]).includes(id);
}

export const noopRig = (): RigLike => ({ dispose() {} });
export const noopGlb = (): GlbLike => ({ loadFloor() {}, cancelAll() {} });

export interface SceneManagerDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: StopMotionClock;
  registry: Registry;
  events: EngineEvents;
  /** Floor factories. A fresh module is created for every mount. */
  floors: Partial<Record<FloorId, () => FloorModule>>;
  /** Creates the lighting rig for one floor mount. Defaults to a no-op rig. */
  createRig?: (scope: FloorScope) => RigLike;
  glb?: GlbLike;
  reducedMotion?: boolean;
  /** Called after a floor is mounted (debug overlay floor id). */
  onFloorChange?: (id: FloorId) => void;
  /** Development builds log slow mounts. */
  dev?: boolean;
  now?: () => number;
  log?: (msg: string) => void;
}

export class SceneManager {
  private currentId: FloorId | null = null;
  private floor: FloorModule | null = null;
  private scope: FloorScope | null = null;
  private rig: RigLike | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  private readonly glb: GlbLike;
  private readonly createRig: (scope: FloorScope) => RigLike;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;
  private readonly dev: boolean;

  constructor(private readonly deps: SceneManagerDeps) {
    this.glb = deps.glb ?? noopGlb();
    this.createRig = deps.createRig ?? noopRig;
    this.now = deps.now ?? (() => performance.now());
    this.log = deps.log ?? ((m) => console.warn(m));
    this.dev = deps.dev ?? Boolean(import.meta.env?.DEV);
  }

  /** The id of the last successfully mounted floor. Unchanged by a failed mount. */
  get current(): FloorId | null {
    return this.currentId;
  }

  /** Calls are chained, so a second call waits for the first. */
  goTo(id: string): Promise<GoToResult> {
    const run = this.chain.then(() => this.doGoTo(id));
    this.chain = run.catch(() => undefined);
    return run;
  }

  nextFloor(id: FloorId): FloorId | null {
    const i = FLOOR_ORDER.indexOf(id);
    return FLOOR_ORDER[i + 1] ?? null;
  }

  /** Emits `game-complete`. Never changes floor. */
  completeGame(): void {
    this.deps.events.emit('game-complete', {});
  }

  update(): void {
    const t = this.deps.clock.time;
    this.floor?.update?.();
    this.rig?.update?.(t);
  }

  /** Disposes the mounted floor, if any. Safe to call repeatedly. */
  disposeCurrent(): void {
    const floor = this.floor;
    const scope = this.scope;
    const rig = this.rig;
    this.floor = null;
    this.scope = null;
    this.rig = null;
    try {
      floor?.dispose();
    } finally {
      scope?.disposeAll();
      this.deps.registry.clear();
      rig?.dispose();
      this.glb.cancelAll();
    }
  }

  private doGoTo(id: string): GoToResult {
    if (!isFloorId(id)) return { ok: false, error: `unknown floor id: ${id}` };
    const factory = this.deps.floors[id];
    if (!factory) return { ok: false, error: `floor not registered: ${id}` };

    this.disposeCurrent();

    const start = this.now();
    const scope = new FloorScope(this.deps.scene);
    const rig = this.createRig(scope);
    let floor: FloorModule | null = null;
    try {
      floor = factory();
      floor.mount(this.deps.scene, this.makeContext(scope, rig));
    } catch (err) {
      try {
        floor?.dispose();
      } catch {
        // The original error is the one to report.
      }
      scope.disposeAll();
      rig.dispose();
      this.deps.registry.clear();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    this.floor = floor;
    this.scope = scope;
    this.rig = rig;
    this.currentId = id;
    this.placeCamera(floor);
    this.deps.onFloorChange?.(id);

    const ms = this.now() - start;
    if (this.dev && ms > CONFIG.perf.slowMountMs) {
      this.log(`[frankenet] floor ${id} mounted in ${Math.round(ms)} ms`);
    }
    return { ok: true, floor: id };
  }

  private makeContext(scope: FloorScope, rig: RigLike): FloorContext {
    return {
      camera: this.deps.camera,
      clock: this.deps.clock,
      scope,
      registry: this.deps.registry,
      rig,
      glb: this.glb,
      events: this.deps.events,
      completeGame: () => this.completeGame(),
      reducedMotion: this.deps.reducedMotion ?? false,
    };
  }

  private placeCamera(floor: FloorModule): void {
    const { position, yaw } = floor.layout.spawn;
    const cam = this.deps.camera;
    cam.position.set(position[0], CONFIG.player.eyeHeight, position[2]);
    cam.rotation.set(0, yaw, 0, 'YXZ');
  }
}
