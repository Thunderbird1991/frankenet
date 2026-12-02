import * as THREE from 'three';
import type { RisUpdate } from '../../adapters';
import { CONFIG } from '../../engine/config';
import { tickOf } from '../../engine/flicker';
import type { FloorContext } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import { FINALE_CONFIG } from './config';
import type { FinaleVisualsPort, FlashMode } from './deps';
import { chestScale, createGlowState, glowOnPulse, glowStep, targetGlow } from './glow';
import type { GlowState } from './glow';
import { bookGlow } from './grimoirePedestalMesh';
import type { BookRig } from './grimoirePedestalMesh';
import type { LeverMachine } from './leverMachineMesh';
import type { RackLeds } from './serverRackMesh';
import { renderTrace } from './trace';
import type { TraceMode } from './trace';

type Tint = 'rest' | 'cursed' | 'green';

const TINT_COLOR: Readonly<Record<Tint, number>> = {
  rest: PALETTE.amberCandle,
  cursed: PALETTE.cursedRed,
  green: PALETTE.verdigris,
};

/** A broken strap tilts and drops by these amounts over the break ticks, then hides. */
const STRAP_TILT = 0.9;
const STRAP_DROP = 0.5;

interface Strap {
  mesh: THREE.Mesh;
  baseY: number;
  /** Tick at which the break started, or -1 while whole. */
  breakStart: number;
}

export interface FinaleVisualsOptions {
  ctx: FloorContext;
  /** Meshes built from the layout props, by Prop_Name. */
  meshes: ReadonlyMap<string, THREE.Mesh>;
  chest: THREE.Mesh;
  /** The one shared rack-cables material. Its emissive carries the glow. */
  cableMaterial: THREE.MeshStandardMaterial;
  /** Moving parts of the procedural models. All optional: a part that is missing is simply not animated. */
  rackLeds?: RackLeds;
  /** Emissive materials of the amber and green LED rows. Tinted like the cables. */
  ledMaterials?: readonly THREE.MeshStandardMaterial[];
  lever?: LeverMachine;
  book?: BookRig;
  /** The page block's material. Its emissive is the Grimoire's slight glow. */
  bookMaterial?: THREE.MeshStandardMaterial;
}

/** Ticks the lever stays down after a completed pull, so the player sees it land (1.5 s). */
const LEVER_HOLD_TICKS = 18;
/** LED row colours at rest: amber candle and verdigris. */
const LED_REST: readonly number[] = [PALETTE.amberCandle, PALETTE.verdigris];

/**
 * The 3D side of the Finale. All animation runs only when the stop-motion tick changes.
 * Resources go through the floor scope (texture) or `ctx.clay` (materials), so the floor's
 * `scope.disposeAll()` frees them. Nothing is allocated per frame.
 */
export class FinaleVisuals implements FinaleVisualsPort {
  private readonly ctx: FloorContext;
  private readonly chest: THREE.Mesh;
  private readonly cable: THREE.MeshStandardMaterial;
  private readonly eyeMaterial: THREE.MeshStandardMaterial;
  private readonly straps: Strap[] = [];
  private readonly texture: THREE.DataTexture;
  private readonly pixels: Uint8Array;
  private readonly pulseTicks: Float64Array;
  private pulseCount = 0;
  private readonly tintColor = new THREE.Color(TINT_COLOR.rest);
  private readonly interactables: ReadonlyArray<FloorContext['registry']['interactables'][number]>;
  private readonly rackLeds: RackLeds | null;
  private readonly ledMaterials: readonly THREE.MeshStandardMaterial[];
  private readonly lever: LeverMachine | null;
  private readonly book: BookRig | null;
  private readonly bookMaterial: THREE.MeshStandardMaterial | null;
  private leverPull = 0;
  private leverDoneTick = -1;
  private bookUnlocked = false;

  private glow: GlowState = createGlowState();
  private tint: Tint = 'rest';
  private lastUpdate: Pick<RisUpdate, 'announced' | 'withdrawn'> | null = null;
  private crtMode: TraceMode = 'calm';
  private breathRate = 1;
  private lastTick = Number.NaN;
  private tick = 0;
  private eyesOpen = false;
  private possessed = false;
  private flashUntilTick = -1;

  constructor(opts: FinaleVisualsOptions) {
    const { ctx, meshes } = opts;
    this.ctx = ctx;
    this.chest = opts.chest;
    this.cable = opts.cableMaterial;
    this.cable.emissive.copy(this.tintColor);
    this.cable.emissiveIntensity = FINALE_CONFIG.glow.rest;

    const { width, height } = FINALE_CONFIG.trace;
    this.pixels = new Uint8Array(width * height * 4);
    this.pulseTicks = new Float64Array(FINALE_CONFIG.trace.recentPulses);
    this.texture = ctx.scope.texture(new THREE.DataTexture(this.pixels, width, height, THREE.RGBAFormat));
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    renderTrace(this.pixels, width, height, 0, 'calm', this.pulseTicks, 0);
    this.texture.needsUpdate = true;

    const screen = meshes.get('crt-screen');
    if (screen) {
      const mat = ctx.clay({ map: this.texture, emissive: 0xffffff });
      mat.emissiveMap = this.texture;
      mat.emissiveIntensity = 0.8;
      screen.material = mat;
    }

    this.eyeMaterial = ctx.clay({ color: PALETTE.bone, emissive: PALETTE.cursedRed });
    this.eyeMaterial.emissiveIntensity = 0;
    for (const name of ['monster-eye-l', 'monster-eye-r']) {
      const eye = meshes.get(name);
      if (eye) eye.material = this.eyeMaterial;
    }

    for (const name of ['strap-1', 'strap-2', 'strap-3']) {
      const mesh = meshes.get(name);
      if (mesh) this.straps.push({ mesh, baseY: mesh.position.y, breakStart: -1 });
    }

    this.interactables = ctx.registry.interactables;
    this.rackLeds = opts.rackLeds ?? null;
    this.ledMaterials = opts.ledMaterials ?? [];
    this.lever = opts.lever ?? null;
    this.book = opts.book ?? null;
    this.bookMaterial = opts.bookMaterial ?? null;
    this.applyTint();
  }

  // ---- port ----

  pulse(update: RisUpdate, tick: number): void {
    void tick;
    this.lastUpdate = update;
    this.glow = glowOnPulse(this.glow);
    const n = this.pulseTicks.length;
    if (this.pulseCount === n) {
      for (let i = 1; i < n; i++) this.pulseTicks[i - 1] = this.pulseTicks[i] as number;
      this.pulseCount = n - 1;
    }
    this.pulseTicks[this.pulseCount] = Number.isFinite(this.tick) ? this.tick : 0;
    this.pulseCount += 1;
  }

  setPossessed(on: boolean): void {
    this.possessed = on;
    this.ctx.rig.setMood(on ? 'possessed' : 'calm', 0);
    this.setEyes(on);
    this.setGlowTint(on ? 'cursed' : 'rest');
    this.crtMode = on ? 'wild' : 'calm';
  }

  flashChest(): void {
    this.flashUntilTick = this.tick + FINALE_CONFIG.pulse.holdSteps;
  }

  drainToCalm(seconds: number): void {
    this.possessed = false;
    this.ctx.rig.setMood('calm', seconds);
  }

  setEyes(open: boolean): void {
    this.eyesOpen = open;
    this.eyeMaterial.emissiveIntensity = open ? 1 : 0;
  }

  setGlowTint(tint: Tint): void {
    this.tint = tint;
    this.tintColor.set(TINT_COLOR[tint]);
    this.applyTint();
  }

  /** Cables, LEDs and the Grimoire glow share the tint: amber at rest, red when possessed, green at the end. */
  private applyTint(): void {
    this.cable.emissive.copy(this.tintColor);
    this.ledMaterials.forEach((m, i) => m.emissive.set(this.tint === 'rest' ? (LED_REST[i] ?? PALETTE.amberCandle) : TINT_COLOR[this.tint]));
    this.bookMaterial?.emissive.set(TINT_COLOR[this.tint === 'green' ? 'green' : this.tint]);
  }

  /** The lever arm follows the hold. A full pull stays down for a moment, then lets go. */
  setLeverPull(progress: number): void {
    const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
    this.leverPull = p;
    this.leverDoneTick = p >= 1 ? this.tick : -1;
  }

  setBreathing(speed: 'normal' | 'slow'): void {
    this.breathRate = speed === 'slow' ? 0.5 : 1;
  }

  breakStrap(index: 1 | 2 | 3): void {
    const s = this.straps[index - 1];
    if (!s || s.breakStart >= 0) return;
    if (this.ctx.reducedMotion) {
      s.breakStart = this.tick;
      s.mesh.visible = false;
      return;
    }
    s.breakStart = this.tick;
  }

  /**
   * Moves the straps onto a loaded monster model, which lies lower and shorter than the procedural one. `y` is the strap
   * origin height and `zs` the position of each strap along the table. A strap that already broke keeps its break pose.
   */
  placeStraps(y: number, zs: readonly number[], widthScale: number): void {
    this.straps.forEach((s, i) => {
      s.baseY = y;
      s.mesh.scale.x = widthScale;
      s.mesh.position.z = zs[i] ?? s.mesh.position.z;
      if (s.breakStart < 0) s.mesh.position.y = y;
    });
  }

  resetStraps(): void {
    for (const s of this.straps) {
      s.breakStart = -1;
      s.mesh.visible = true;
      s.mesh.rotation.z = 0;
      s.mesh.position.y = s.baseY;
    }
  }

  lockGrimoire(locked: boolean): void {
    this.bookUnlocked = !locked;
    this.book?.setUnlocked(!locked);
    this.setLocked('grimoire', locked);
  }

  lockLever(locked: boolean): void {
    this.setLocked('exorcism-lever', locked);
  }

  lightsOut(seconds: number): void {
    this.ctx.rig.fadeLights(0, seconds);
  }

  setFlashMode(mode: FlashMode): void {
    this.ctx.rig.setFlashMode(mode);
  }

  setCrt(mode: TraceMode): void {
    this.crtMode = mode;
  }

  // ---- frame ----

  /** Call every frame with the stepped clock time. Does work only when the tick changes. */
  update(clockTime: number): void {
    const tick = tickOf(clockTime);
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    this.tick = tick;
    const cfg = FINALE_CONFIG;
    const fps = CONFIG.stopMotion.fps;

    this.glow = glowStep(this.glow, targetGlow(this.glow), cfg.glow, fps);
    this.cable.emissiveIntensity = this.glow.value;

    let scale = chestScale(
      this.lastUpdate,
      this.glow.ticksSincePulse,
      Math.round(cfg.pulse.idleSeconds * fps),
      this.ctx.reducedMotion,
      tick * this.breathRate,
    );
    if (tick <= this.flashUntilTick && !this.ctx.reducedMotion) scale = 1 + cfg.pulse.amplitude;
    this.chest.scale.set(scale, scale, scale);

    renderTrace(this.pixels, cfg.trace.width, cfg.trace.height, tick, this.crtMode, this.pulseTicks, this.pulseCount);
    this.texture.needsUpdate = true;

    this.stepStraps(tick, fps);
    this.stepModels(tick);
  }

  /** LEDs blink with the breathing, the lever and the book follow their state. All on the stop-motion tick. */
  private stepModels(tick: number): void {
    const { rest, peak } = FINALE_CONFIG.glow;
    const activity = Math.min(1, Math.max(0, (this.glow.value - rest) / (peak - rest)));
    // Reduced motion: a fixed LED pattern, no blinking.
    this.rackLeds?.step(this.ctx.reducedMotion ? 0 : tick, this.ctx.reducedMotion ? 0.5 : activity);
    if (this.leverDoneTick >= 0 && tick - this.leverDoneTick > LEVER_HOLD_TICKS) {
      this.leverPull = 0;
      this.leverDoneTick = -1;
    }
    this.lever?.step(this.leverPull, activity);
    this.book?.step();
    if (this.bookMaterial) this.bookMaterial.emissiveIntensity = bookGlow(this.ctx.reducedMotion ? 0 : tick, this.bookUnlocked);
  }

  private stepStraps(tick: number, fps: number): void {
    const steps = Math.max(1, Math.round(FINALE_CONFIG.strap.breakSeconds * fps));
    for (const s of this.straps) {
      if (s.breakStart < 0 || !s.mesh.visible) continue;
      const k = Math.min(1, (tick - s.breakStart) / steps);
      if (k >= 1) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.rotation.z = STRAP_TILT * k;
      s.mesh.position.y = s.baseY - STRAP_DROP * k;
    }
  }

  private setLocked(name: string, locked: boolean): void {
    for (const i of this.interactables) {
      if (i.name === name) i.locked = locked;
    }
  }

  /** Test and debug view. */
  get state(): { tint: Tint; eyesOpen: boolean; possessed: boolean; crtMode: TraceMode; glow: number } {
    return { tint: this.tint, eyesOpen: this.eyesOpen, possessed: this.possessed, crtMode: this.crtMode, glow: this.glow.value };
  }
}
