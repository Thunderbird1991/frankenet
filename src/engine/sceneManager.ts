import * as THREE from 'three';
import type { FloorId } from '../floors/types';
import { CONFIG } from './config';
import type { EngineEvents } from './events';
import { instantFader, type Fader } from './fader';
import { createClayMaterial } from './clayMaterial';
import type { FloorContext, FloorModule, GlbLike } from './floorContext';
import { LightingRig } from './lightingRig';
import { FloorScope } from './floorScope';
import type { DoorHandle, Registry, TriggerZone } from './registry';
import type { StopMotionClock } from './stopMotion';

export type { FloorId };

export const FLOOR_ORDER = ['prologue', 'floor1', 'floor2', 'finale'] as const satisfies readonly FloorId[];

/** On failure, `current` is the floor that is mounted afterwards, or null when none is. */
export type GoToResult =
  | { ok: true; floor: FloorId }
  | { ok: false; error: string; current: FloorId | null };

export function isFloorId(id: string): id is FloorId {
  return (FLOOR_ORDER as readonly string[]).includes(id);
}

/** Used when no GlbLoader is injected (tests). The Engine passes the real one. */
export const noopGlb = (): GlbLike => ({ register() {}, loadFloor() {}, cancelAll() {} });

export interface SceneManagerDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: StopMotionClock;
  registry: Registry;
  events: EngineEvents;
  /** Floor factories. A fresh module is created for every mount. */
  floors: Partial<Record<FloorId, () => FloorModule>>;
  /**
   * Loads a floor's code before it is mounted (lazy chunks). Awaited by `goTo` while the previous floor is still
   * mounted. When it rejects, `goTo` fails with `ok: false` and the previous floor stays.
   */
  prepareFloor?: (id: FloorId) => Promise<void>;
  /** Creates the lighting rig for one floor mount. Defaults to a LightingRig on the scene. */
  createRig?: (scope: FloorScope) => LightingRig;
  glb?: GlbLike;
  /** Screen fade for floor transitions. Defaults to an instant fade. */
  fader?: Fader;
  /** Blocks or allows player input. Called with false for the whole exit transition. */
  setInputEnabled?: (enabled: boolean) => void;
  reducedMotion?: boolean;
  /**
   * Compiles the shaders of the freshly mounted floor (renderer.compile). Runs right after a
   * successful mount, so during an exit transition it happens before the fade-in and the
   * first visible frame does not stall.
   */
  precompile?: () => void;
  /** Called after a floor is mounted (debug overlay floor id). */
  onFloorChange?: (id: FloorId | null) => void;
  /** Development builds log slow mounts. */
  dev?: boolean;
  now?: () => number;
  log?: (msg: string) => void;
}

export class SceneManager {
  private currentId: FloorId | null = null;
  private floor: FloorModule | null = null;
  private scope: FloorScope | null = null;
  private rig: LightingRig | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  private readonly glb: GlbLike;
  private readonly createRig: (scope: FloorScope) => LightingRig;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;
  private readonly dev: boolean;
  private transitioning = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly deps: SceneManagerDeps) {
    this.glb = deps.glb ?? noopGlb();
    this.createRig = deps.createRig ?? (() => new LightingRig(deps.scene));
    this.now = deps.now ?? (() => performance.now());
    this.log = deps.log ?? ((m) => console.warn(m));
    this.dev = deps.dev ?? Boolean(import.meta.env?.DEV);
    // An unlocked exit door starts the transition when the player enters its zone.
    this.unsubscribe = deps.events.on('trigger-enter', ({ zone }) => {
      const doors = deps.registry.doors;
      for (let i = 0; i < doors.length; i++) {
        const d = doors[i];
        if (d && d.exit && d.zone === zone && !d.isLocked()) {
          void this.startExitTransition();
          return;
        }
      }
    });
  }

  /** True while an exit transition runs. */
  get isTransitioning(): boolean {
    return this.transitioning;
  }

  /**
   * Fade out, go to the next floor, fade in. Input is disabled for the whole time.
   * Returns null when there is no next floor (the Finale) or a transition is running.
   */
  async startExitTransition(): Promise<GoToResult | null> {
    if (this.transitioning) return null;
    const cur = this.currentId;
    const next = cur ? this.nextFloor(cur) : null;
    if (!next) return null;

    const fader = this.deps.fader ?? instantFader;
    const seconds = CONFIG.door.fadeSeconds;
    this.transitioning = true;
    this.deps.setInputEnabled?.(false);
    try {
      await fader.fadeOut(seconds);
      const result = await this.goTo(next);
      await fader.fadeIn(seconds);
      return result;
    } finally {
      this.transitioning = false;
      this.deps.setInputEnabled?.(true);
    }
  }

  /** Developer only: unlocks every door of the mounted floor. Does nothing in production builds. */
  unlockAllDoors(): void {
    if (!this.dev) return;
    for (const d of this.deps.registry.doors) d.unlock();
  }

  dispose(): void {
    this.unsubscribe();
    this.disposeCurrent();
  }

  /** The id of the floor that is mounted now, or null when none is. */
  get current(): FloorId | null {
    return this.currentId;
  }

  /** Calls are chained, so a second call waits for the first. */
  goTo(id: string): Promise<GoToResult> {
    const run = this.chain.then(() => (this.deps.prepareFloor && isFloorId(id) ? this.prepareThenGo(id) : this.doGoTo(id)));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async prepareThenGo(id: FloorId): Promise<GoToResult> {
    try {
      await this.deps.prepareFloor?.(id);
    } catch (err) {
      return {
        ok: false,
        error: `could not load floor ${id}: ${err instanceof Error ? err.message : String(err)}`,
        current: this.currentId,
      };
    }
    return this.doGoTo(id);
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
    const reg = this.deps.registry;
    for (let i = 0; i < reg.doors.length; i++) (reg.doors[i] as DoorHandle).update(t);
    this.floor?.update?.();
    this.rig?.update?.(t);
    this.updateZones();
  }

  /** Emits `trigger-enter` once each time the player moves into a zone. */
  private updateZones(): void {
    const zones = this.deps.registry.zones;
    const { x, z } = this.deps.camera.position;
    for (let i = 0; i < zones.length; i++) {
      const zn = zones[i] as TriggerZone;
      const inside = x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ;
      if (inside && !zn.inside) {
        zn.inside = true;
        this.deps.events.emit('trigger-enter', { zone: zn.name });
      } else if (!inside && zn.inside) {
        zn.inside = false;
      }
    }
  }

  /** Disposes the mounted floor and leaves no floor mounted. Safe to call repeatedly. */
  unmountCurrent(): void {
    try {
      this.disposeCurrent();
    } finally {
      this.currentId = null;
      this.deps.onFloorChange?.(null);
    }
  }

  /** Disposes the mounted floor, if any. Safe to call repeatedly. */
  disposeCurrent(): void {
    const floor = this.floor;
    const scope = this.scope;
    const rig = this.rig;
    this.floor = null;
    this.scope = null;
    this.rig = null;
    // Each step runs even if an earlier one throws.
    try {
      floor?.dispose();
    } finally {
      try {
        scope?.disposeAll();
      } finally {
        try {
          this.deps.registry.clear();
        } finally {
          try {
            rig?.dispose();
          } finally {
            this.glb.cancelAll();
          }
        }
      }
    }
  }

  private doGoTo(id: string): GoToResult {
    if (!isFloorId(id)) return { ok: false, error: `unknown floor id: ${id}`, current: this.currentId };
    if (!this.deps.floors[id]) return { ok: false, error: `floor not registered: ${id}`, current: this.currentId };

    const previousId = this.currentId;
    this.disposeCurrent();

    const first = this.mountFloor(id);
    if (first.ok) return { ok: true, floor: id };

    // The new floor failed. Try to put the previous floor back so `current` always
    // names a floor that is actually mounted.
    if (previousId === null) {
      this.currentId = null;
      this.deps.onFloorChange?.(null);
      return { ok: false, error: first.error, current: null };
    }
    const restored = this.mountFloor(previousId);
    if (restored.ok) {
      return { ok: false, error: first.error, current: previousId };
    }
    this.currentId = null;
    this.deps.onFloorChange?.(null);
    return {
      ok: false,
      error: `${first.error}; remounting ${previousId} also failed: ${restored.error}`,
      current: null,
    };
  }

  /** Mounts `id`. On failure everything the attempt created is disposed and `current` is untouched. */
  private mountFloor(id: FloorId): { ok: true } | { ok: false; error: string } {
    const factory = this.deps.floors[id];
    if (!factory) return { ok: false, error: `floor not registered: ${id}` };

    const start = this.now();
    const scope = new FloorScope(this.deps.scene);
    const rig = this.createRig(scope);
    rig.setFloor?.(id); // this floor's ambient colours and fill light, read by rig.build in the floor's mount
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
      this.glb.cancelAll(); // forget placeholders the failed mount registered
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    this.floor = floor;
    this.scope = scope;
    this.rig = rig;
    this.currentId = id;
    this.placeCamera(floor);
    this.deps.onFloorChange?.(id);

    try {
      this.deps.precompile?.();
    } catch (err) {
      // A failed precompile only costs a first-frame stall. The floor is still mounted.
      this.log(`[frankenet] shader precompile failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Only the props of this floor are requested, after it is mounted.
    this.glb.loadFloor();

    const ms = this.now() - start;
    if (this.dev && ms > CONFIG.perf.slowMountMs) {
      this.log(`[frankenet] floor ${id} mounted in ${Math.round(ms)} ms`);
    }
    return { ok: true };
  }

  private makeContext(scope: FloorScope, rig: LightingRig): FloorContext {
    return {
      clay: (options) => scope.material(createClayMaterial(options)),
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
