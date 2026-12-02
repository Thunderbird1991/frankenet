import type { Engine, EngineOptions } from '../engine/engine';
import type { Fader } from '../engine/fader';
import type { BrightnessStore } from '../engine/brightness';
import type { SensitivityStore } from '../engine/sensitivity';
import type { FloorModule } from '../engine/floorContext';
import type { FloorId } from '../floors/types';
import type { StartResult } from './flow';
import { ERRORS } from './strings';

export interface GameHost {
  /** Starts the game once. Later calls return ok without creating a second engine. */
  start(opts: { judgeTour: boolean }): Promise<StartResult>;
  /** Pauses the engine and unmounts the floor. The next `start` resumes and re-enters the Prologue. */
  returnToTitle(): void;
  readonly engine: Engine | null;
  /** The Judge Tour flag of the last start, for the Judge Tour spec. UI only for now. */
  readonly judgeTour: boolean;
}

export interface EngineGameHostDeps {
  canvas: HTMLCanvasElement;
  /** The one SensitivityStore, shared with the settings panel. */
  sensitivity: SensitivityStore;
  /** The one BrightnessStore, shared with the settings panel. */
  brightness?: BrightnessStore;
  /** The clay smear, used for floor-to-floor transitions. */
  fader: Fader;
  floors: Partial<Record<FloorId, () => FloorModule>>;
  /** Loads the chunks of a floor before it is mounted. See `SceneManagerDeps.prepareFloor`. */
  prepareFloor?: (id: FloorId) => Promise<void>;
  /** Replaceable in tests. */
  createEngine?: (opts: EngineOptions) => Engine;
}

/**
 * Creates the Engine when the player starts, and mounts the Prologue. This is the one seam
 * for the intro cutscene: a later spec plays the cutscene here before `engine.start`.
 */
export class EngineGameHost implements GameHost {
  private instance: Engine | null = null;
  private tour = false;
  private parked = false;

  constructor(private readonly deps: EngineGameHostDeps) {}

  get engine(): Engine | null {
    return this.instance;
  }

  get judgeTour(): boolean {
    return this.tour;
  }

  returnToTitle(): void {
    const engine = this.instance;
    if (!engine || this.parked) return;
    engine.pause();
    engine.unmountFloor();
    engine.controller?.setEnabled(true);
    engine.controller?.unlock();
    this.parked = true;
  }

  async start(opts: { judgeTour: boolean }): Promise<StartResult> {
    this.tour = opts.judgeTour;
    if (this.instance && this.parked) {
      const engine = this.instance;
      try {
        engine.resume();
        const result = await engine.goTo('prologue');
        if (!result.ok) return { ok: false, reason: result.error };
      } catch {
        return { ok: false, reason: ERRORS.startFailed };
      }
      this.parked = false;
      return { ok: true };
    }
    if (this.instance) return { ok: true };

    let engine: Engine;
    try {
      // The engine (and Three.js with it) is a separate chunk, loaded when the player starts, not with the title.
      let make = this.deps.createEngine;
      if (!make) {
        const { Engine: EngineClass } = await import('../engine/engine');
        make = (o: EngineOptions): Engine => new EngineClass(o);
      }
      const options: EngineOptions = {
        canvas: this.deps.canvas,
        floors: this.deps.floors,
        sensitivity: this.deps.sensitivity,
        fader: this.deps.fader,
        onWebglUnavailable: () => {}, // the title shows the notice instead
      };
      if (this.deps.brightness) options.brightness = this.deps.brightness;
      if (this.deps.prepareFloor) options.prepareFloor = this.deps.prepareFloor;
      engine = make(options);
    } catch {
      return { ok: false, reason: ERRORS.startFailed };
    }
    if (!engine.renderer) {
      engine.dispose();
      return { ok: false, reason: ERRORS.webglRequired };
    }

    try {
      const result = await engine.start('prologue');
      if (result === null) {
        engine.dispose();
        return { ok: false, reason: ERRORS.webglRequired };
      }
      if (!result.ok) {
        engine.dispose();
        return { ok: false, reason: result.error };
      }
    } catch {
      engine.dispose();
      return { ok: false, reason: ERRORS.startFailed };
    }

    this.instance = engine;
    return { ok: true };
  }
}

