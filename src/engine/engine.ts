import * as THREE from 'three';
import type { FloorId } from '../floors/types';
import { CONFIG } from './config';
import { EngineEvents } from './events';
import type { FloorModule } from './floorContext';
import { clampDelta } from './movement';
import { PALETTE } from './palette';
import { Registry } from './registry';
import { createWebGLRenderer, Renderer } from './renderer';
import { SceneManager, type GoToResult } from './sceneManager';
import { StopMotionClock } from './stopMotion';
import { disposeSharedBumpMap } from './clayMaterial';
import { DomFader } from './fader';
import { Controller } from './controller';
import { HudView } from './hudView';
import { InteractionSystem } from './interaction';
import { SensitivityStore, type StorageLike } from './sensitivity';

/** localStorage can throw on access (privacy modes). Returns null in that case. */
function safeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  floors: Partial<Record<FloorId, () => FloorModule>>;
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
  sensitivity: SensitivityStore | null = null;
  controller: Controller | null = null;
  private hudView: HudView | null = null;
  private interaction: InteractionSystem | null = null;

  /** Per-frame hooks, set by later tasks (controller, interaction, debug overlay). */
  controllerUpdate: ((dt: number) => void) | null = null;
  interactionUpdate: (() => void) | null = null;
  debugUpdate: ((dtRaw: number, nowMs: number) => void) | null = null;

  private rafId = 0;
  private last: number | null = null;
  private hidden = false;
  private contextLost = false;
  private started = false;
  private readonly removers: Array<() => void> = [];

  constructor(private readonly opts: EngineOptions) {
    this.scene.background = new THREE.Color(PALETTE.bruisedPurple);
    this.camera.position.set(0, CONFIG.player.eyeHeight, 0);

    const gl = createWebGLRenderer(opts.canvas);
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

    this.fader = this.renderer ? new DomFader() : undefined;
    this.sceneManager = new SceneManager({
      scene: this.scene,
      camera: this.camera,
      clock: this.clock,
      registry: this.registry,
      events: this.events,
      floors: opts.floors,
      fader: this.renderer ? this.fader : undefined,
      setInputEnabled: (enabled) => this.setEnabled(enabled),
      reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    });

    if (this.renderer) {
      this.sensitivity = new SensitivityStore(safeLocalStorage());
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
      const controller = this.controller;
      const interaction = this.interaction;
      this.controllerUpdate = (dt) => controller.update(dt);
      this.interactionUpdate = () => interaction.update();
    }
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

  dispose(): void {
    this.cancelFrame();
    this.started = false;
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.interaction?.dispose();
    this.controller?.dispose();
    this.hudView?.dispose();
    this.sceneManager.dispose();
    this.fader?.dispose();
    disposeSharedBumpMap();
    this.renderer?.dispose();
  }

  private scheduleFrame(): void {
    if (this.rafId !== 0 || this.hidden || this.contextLost || !this.started) return;
    this.rafId = requestAnimationFrame(this.frame);
  }

  private cancelFrame(): void {
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private readonly frame = (now: number): void => {
    this.rafId = 0;
    const dtRaw = this.last === null ? 0 : (now - this.last) / 1000;
    this.last = now;
    const dt = clampDelta(dtRaw);

    this.clock.tick(now);
    this.controllerUpdate?.(dt);
    this.sceneManager.update();
    this.interactionUpdate?.();
    this.renderer?.render(this.scene, this.camera);
    this.debugUpdate?.(dtRaw, now);

    this.scheduleFrame();
  };
}
