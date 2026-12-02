import * as THREE from 'three';
import { setAmbience } from '../audio';
import type { FloorId } from '../floors/types';
import { CONFIG } from './config';
import { EngineEvents } from './events';
import type { FloorModule } from './floorContext';
import { clampDelta } from './movement';
import { PALETTE } from './palette';
import { Registry } from './registry';
import { createWebGLRenderer, Renderer } from './renderer';
import { FLOOR_ORDER, SceneManager, type GoToResult } from './sceneManager';
import { StopMotionClock } from './stopMotion';
import { disposeSharedBumpMap } from './clayMaterial';
import { DebugOverlay, DomDebugSink, attachF3 } from './debugOverlay';
import { DomFader, type Fader } from './fader';
import { GlbLoader } from './glbLoader';
import { createGltfParser } from './glbParser';
import { Controller } from './controller';
import { HudView } from './hudView';
import { InteractionSystem } from './interaction';
import { BrightnessStore } from './brightness';
import { lightProfile } from './lightingRig';
import { SensitivityStore } from './sensitivity';
import { safeLocalStorage } from './storage';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  floors: Partial<Record<FloorId, () => FloorModule>>;
  /** Share one store with the UI. Default: the engine makes its own over localStorage. */
  sensitivity?: SensitivityStore;
  /** Screen fade for floor transitions. Default: the plain black DomFader. */
  fader?: Fader;
  /** Share one Brightness store with the UI. Default: the engine makes its own over localStorage. */
  brightness?: BrightnessStore;
  /** Called when WebGL cannot be created. Default: the built-in "WebGL is required" message. */
  onWebglUnavailable?: () => void;
  /** Loads a floor's code before it is mounted. Passed to the SceneManager. */
  prepareFloor?: (id: FloorId) => Promise<void>;
}

/** Owns the single requestAnimationFrame loop. */
export class Engine {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  readonly clock = new StopMotionClock();
  readonly registry = new Registry();
  readonly events = new EngineEvents();
  readonly sceneManager: SceneManager;
  readonly renderer: Renderer | null;
  private readonly fader: DomFader | undefined;
  private readonly glb: GlbLoader;
  private debugSink: DomDebugSink | null = null;
  sensitivity: SensitivityStore | null = null;
  brightness: BrightnessStore | null = null;
  controller: Controller | null = null;
  private hudView: HudView | null = null;
  private interaction: InteractionSystem | null = null;

  /** Per-frame hooks, set by later tasks (controller, interaction, debug overlay). */
  controllerUpdate: ((dt: number) => void) | null = null;
  interactionUpdate: ((dt: number) => void) | null = null;
  debugUpdate: ((dtRaw: number, nowMs: number) => void) | null = null;

  private rafId = 0;
  private last: number | null = null;
  private hidden = false;
  private contextLost = false;
  private started = false;
  private paused = false;
  private lastNow: number | null = null;
  /** Time of the last frame before a pause, or null when not waiting for the first frame after one. */
  private pausedAt: number | null = null;
  /** Total time spent paused. The clock ticks with `now - pausedTotalMs`, so elapsed time has no jump. */
  private pausedTotalMs = 0;
  private readonly removers: Array<() => void> = [];

  constructor(private readonly opts: EngineOptions) {
    this.scene.background = new THREE.Color(PALETTE.bruisedPurple);
    this.camera.position.set(0, CONFIG.player.eyeHeight, 0);

    const gl = createWebGLRenderer(opts.canvas, undefined, opts.onWebglUnavailable);
    this.renderer = gl
      ? new Renderer(gl, opts.canvas, {
          onPause: () => {
            this.contextLost = true;
            this.cancelFrame();
          },
          onResume: () => {
            this.contextLost = false;
            this.scheduleFrame();
          },
        })
      : null;

    // The plain DomFader is only made when no fader was given.
    this.fader = this.renderer && !opts.fader ? new DomFader() : undefined;
    this.glb = new GlbLoader({
      fetch: (url, init) => fetch(url, init),
      makeParser: createGltfParser,
      warn: (msg) => console.warn(msg),
      registry: this.registry,
    });
    this.sceneManager = new SceneManager({
      scene: this.scene,
      camera: this.camera,
      clock: this.clock,
      registry: this.registry,
      events: this.events,
      floors: opts.floors,
      ...(opts.prepareFloor ? { prepareFloor: opts.prepareFloor } : {}),
      glb: this.glb,
      fader: opts.fader ?? this.fader,
      onFloorChange: (id) => {
        this.applyExposure(id);
        // Each floor has its own ambience loop. It crossfades from the loop of the floor before.
        if (id) setAmbience(id);
      },
      precompile: () => this.renderer?.gl.compile(this.scene, this.camera),
      setInputEnabled: (enabled) => this.setEnabled(enabled),
      reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    });

    if (this.renderer) {
      this.sensitivity = opts.sensitivity ?? new SensitivityStore(safeLocalStorage());
      this.brightness = opts.brightness ?? new BrightnessStore(safeLocalStorage());
      this.removers.push(this.brightness.subscribe(() => this.applyExposure(this.sceneManager.current)));
      this.controller = new Controller(this.camera, opts.canvas, this.registry, this.sensitivity);
      this.hudView = new HudView();
      this.interaction = new InteractionSystem({
        camera: this.camera,
        registry: this.registry,
        events: this.events,
        hud: this.hudView,
        isLocked: () => this.controller?.isLocked ?? false,
        isEnabled: () => this.controller?.isEnabled ?? false,
      });
      const gl = this.renderer.gl;
      this.debugSink = new DomDebugSink(document, {
        floors: FLOOR_ORDER,
        onGoTo: (id) => void this.goTo(id),
        onUnlockAll: () => this.sceneManager.unlockAllDoors(),
      });
      const debug = new DebugOverlay(
        {
          // Read after render, so the numbers belong to the frame just drawn.
          stats: () => ({
            calls: gl.info.render.calls,
            triangles: gl.info.render.triangles,
            geometries: gl.info.memory.geometries,
            textures: gl.info.memory.textures,
          }),
          floorId: () => this.sceneManager.current,
          counts: () => this.registry.counts(),
        },
        this.debugSink,
      );
      this.removers.push(attachF3(document, debug));
      this.debugUpdate = (dtRaw, nowMs) => debug.update(dtRaw, nowMs);

      const controller = this.controller;
      const interaction = this.interaction;
      this.controllerUpdate = (dt) => controller.update(dt);
      this.interactionUpdate = (dt) => interaction.update(dt);
    }
  }

  /**
   * Sets the renderer exposure: the floor's exposure from CONFIG.lighting.floors times the Brightness setting.
   * It is a uniform, so changing it never recompiles a shader.
   */
  private applyExposure(floor: FloorId | null): void {
    const gl = this.renderer?.gl;
    if (!gl) return;
    const base = floor ? (lightProfile(floor)?.exposure ?? 1) : 1;
    gl.toneMappingExposure = base * (this.brightness?.value ?? CONFIG.brightness.default);
  }

  /** Blocks or allows player input and movement (puzzle boards, cutscenes, transitions). */
  setEnabled(enabled: boolean): void {
    this.controller?.setEnabled(enabled);
  }

  /** Mounts the first floor and starts the loop. Does nothing when WebGL is unavailable. */
  async start(firstFloor: FloorId): Promise<GoToResult | null> {
    if (!this.renderer || this.started) return null;
    this.started = true;
    this.renderer.autoResize(window, this.camera);

    const onVisibility = (): void => {
      this.hidden = document.hidden;
      if (this.hidden) this.cancelFrame();
      else {
        this.last = null; // first frame after resume gets a clamped delta
        this.scheduleFrame();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.removers.push(() => document.removeEventListener('visibilitychange', onVisibility));

    const result = await this.sceneManager.goTo(firstFloor);
    this.hidden = document.hidden;
    this.scheduleFrame();
    return result;
  }

  goTo(id: string): Promise<GoToResult> {
    return this.sceneManager.goTo(id);
  }

  /** Stops the frame loop and hides the HUD. The floor stays mounted. */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.cancelFrame();
    this.pausedAt = this.lastNow;
    this.hudView?.setHidden(true);
  }

  /** Restarts the loop. The time spent paused is removed from the clock. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.last = null;
    this.hudView?.setHidden(false);
    this.scheduleFrame();
  }

  /** Disposes the mounted floor and leaves no floor mounted. */
  unmountFloor(): void {
    this.sceneManager.unmountCurrent();
  }

  dispose(): void {
    this.cancelFrame();
    this.started = false;
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.interaction?.dispose();
    this.controller?.dispose();
    this.hudView?.dispose();
    this.debugSink?.dispose();
    this.sceneManager.dispose();
    this.glb.dispose();
    this.fader?.dispose();
    disposeSharedBumpMap();
    this.renderer?.dispose();
  }

  private scheduleFrame(): void {
    if (this.rafId !== 0 || this.hidden || this.contextLost || this.paused || !this.started) return;
    this.rafId = requestAnimationFrame(this.frame);
  }

  private cancelFrame(): void {
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private readonly frame = (now: number): void => {
    this.rafId = 0;
    if (this.pausedAt !== null) {
      this.pausedTotalMs += Math.max(0, now - this.pausedAt);
      this.pausedAt = null;
    }
    const dtRaw = this.last === null ? 0 : (now - this.last) / 1000;
    this.last = now;
    this.lastNow = now;
    const dt = clampDelta(dtRaw);

    this.clock.tick(now - this.pausedTotalMs);
    this.controllerUpdate?.(dt);
    this.sceneManager.update();
    this.interactionUpdate?.(dt);
    this.renderer?.render(this.scene, this.camera);
    this.debugUpdate?.(dtRaw, now);

    this.scheduleFrame();
  };
}

