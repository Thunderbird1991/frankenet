import * as THREE from 'three';
import type { Vec3 } from '../floors/types';
import { CONFIG } from './config';
import { flickerFactor, tickOf } from './flicker';
import { selectCandleLights } from './lightSelection';
import { PALETTE } from './palette';

export type Mood = 'calm' | 'possessed';
export type FlashMode = 'strobe' | 'pulse';

/**
 * Throb factor for the possessed mood, 1 is full tint. Pure.
 * strobe: square wave, 4 ticks at 1 then 4 ticks at 0.6 (period 8 ticks, 1.5 Hz at 12 fps).
 * pulse: stepped sine, one cycle in 12 ticks (1 Hz).
 */
export function moodThrob(tick: number, mode: FlashMode): number {
  if (mode === 'strobe') {
    const phase = ((Math.floor(tick) % 8) + 8) % 8;
    return phase < 4 ? 1 : 0.6;
  }
  return 0.8 + 0.2 * Math.sin((2 * Math.PI * tick) / 12);
}

interface ColorTint {
  light: THREE.Light;
  base: THREE.Color;
  tint: THREE.Color;
  /** Hemisphere ground colour pair, when the light has one. */
  baseGround?: THREE.Color;
  tintGround?: THREE.Color;
}

interface Ramp {
  from: number;
  to: number;
  seconds: number;
  start: number | null;
}

function rampValue(r: Ramp, clockTime: number): number {
  const start = r.start ?? clockTime;
  const elapsed = clockTime - start;
  if (elapsed >= r.seconds) return r.to;
  if (elapsed <= 0) return r.from;
  return r.from + (r.to - r.from) * (elapsed / r.seconds);
}

/** Per-floor lighting values, from CONFIG.lighting.floors. */
export interface LightProfile {
  readonly exposure: number;
  readonly ambient: number;
  readonly sky: number;
  readonly ground: number;
  readonly fill: { readonly color: number; readonly intensity: number };
}

/** The lighting profile of a floor, or null for an id without one. */
export function lightProfile(floorId: string): LightProfile | null {
  const all = CONFIG.lighting.floors as Readonly<Record<string, LightProfile>>;
  return all[floorId] ?? null;
}

export interface RigBuildOptions {
  /** Candle positions. The nearest to the spawn get real point lights. */
  candles: readonly Vec3[];
  spawn: Vec3;
  room: { width: number; depth: number; height: number };
  /** When true, the nearest lit candle also casts a shadow (the one allowed candle shadow). */
  shadowCandle?: boolean;
}

interface FlickerLight {
  light: THREE.PointLight;
  base: number;
}

/** Per-floor lighting: warm candle lights, one cold rim light, a dim hemisphere light. */
export class LightingRig {
  private readonly flickering: FlickerLight[] = [];
  private readonly lights: THREE.Light[] = [];
  private readonly extras: THREE.Object3D[] = [];
  private flames: THREE.InstancedMesh | null = null;
  private readonly tints: ColorTint[] = [];
  /** Non-flickering lights and their base intensity, for the fade multiplier. */
  private readonly fixed: Array<{ light: THREE.Light; base: number }> = [];
  private mood: Mood = 'calm';
  private blend = 0;
  private blendRamp: Ramp | null = null;
  private fade = 1;
  private fadeRamp: Ramp | null = null;
  private flashMode: FlashMode = 'strobe';
  private dirty = false;
  private disposed = false;
  private lastTick = Number.NaN;

  private profile: LightProfile | null = null;

  constructor(private readonly parent: THREE.Object3D) {}

  /** Chooses the floor's lighting profile. Call before `build`. Without one the rig uses the plain defaults. */
  setFloor(floorId: string): void {
    this.profile = lightProfile(floorId);
  }

  /** Creates the lights for a floor. Call once from the floor's mount. */
  build(opts: RigBuildOptions): { lit: number[]; emissiveOnly: number[] } {
    // Lights the floor already registered (addCandleLight) count against the point light limit.
    const budget = Math.max(0, CONFIG.lighting.maxPointLights - this.flickering.length);
    const { lit, emissiveOnly } = selectCandleLights(opts.candles, opts.spawn, budget);
    const L = CONFIG.lighting;

    let shadowsLeft = L.maxShadowLights;
    lit.forEach((candleIndex, order) => {
      const p = opts.candles[candleIndex] as Vec3;
      const light = new THREE.PointLight(PALETTE.amberCandle, L.candleIntensity, L.candleDistance, L.candleDecay);
      light.position.set(p[0], p[1], p[2]);
      if (opts.shadowCandle && order === 0 && shadowsLeft > 1) {
        light.castShadow = true;
        light.shadow.mapSize.set(L.shadowMapSize, L.shadowMapSize);
        shadowsLeft--;
      }
      this.addLight(light);
      this.flickering.push({ light, base: L.candleIntensity });
      this.registerTint(light, PALETTE.cursedRed);
    });

    // Rim light stays dimmer than the combined candle intensity.
    const combined = lit.length * L.candleIntensity;
    const rimIntensity = combined > 0 ? Math.min(L.rimIntensity, combined * 0.5) : L.rimIntensity;
    const rim = new THREE.SpotLight(L.rimColor, rimIntensity, 0, Math.PI / 3, 0.6, 1);
    rim.position.set(0, opts.room.height - 0.2, -opts.room.depth / 2 + 0.3);
    rim.target.position.set(0, 0, 0);
    rim.castShadow = shadowsLeft > 0;
    if (rim.castShadow) {
      rim.shadow.mapSize.set(L.shadowMapSize, L.shadowMapSize);
      shadowsLeft--;
    }
    this.addLight(rim);
    this.parent.add(rim.target);
    this.extras.push(rim.target);
    this.fixed.push({ light: rim, base: rimIntensity });
    this.registerTint(rim, PALETTE.cursedRed);

    const prof = this.profile;
    const hemi = prof
      ? new THREE.HemisphereLight(prof.sky, prof.ground, Math.min(prof.ambient, L.ambientMax))
      : new THREE.HemisphereLight(PALETTE.bone, PALETTE.bruisedPurple, Math.min(L.ambientIntensity, L.ambientMax));
    this.addLight(hemi);
    this.fixed.push({ light: hemi, base: hemi.intensity });
    this.tints.push({
      light: hemi,
      base: hemi.color.clone(),
      tint: new THREE.Color(PALETTE.driedBlood),
      baseGround: hemi.groundColor.clone(),
      tintGround: new THREE.Color(PALETTE.driedBlood),
    });

    // One soft warm fill light from the player's side. It points from the spawn into the room, so the fronts of the
    // models are lit and not only the sides the candles reach. It casts no shadow and is not a point light. It takes the
    // possession tint with the other lights, so the Finale still turns red.
    if (prof) {
      const [sx, , sz] = opts.spawn;
      const fill = new THREE.DirectionalLight(prof.fill.color, prof.fill.intensity);
      fill.name = 'fill-light';
      fill.position.set(sx, 3, sz + 1.5);
      fill.target.position.set(sx, 1, sz - 6);
      this.addLight(fill);
      this.parent.add(fill.target);
      this.extras.push(fill.target);
      this.fixed.push({ light: fill, base: prof.fill.intensity });
      this.registerTint(fill, PALETTE.cursedRed);
    }

    // Candles beyond the light budget become emissive flames, with no light.
    if (emissiveOnly.length > 0) {
      const geo = new THREE.SphereGeometry(L.emissiveFlameRadius, 8, 6);
      const mat = new THREE.MeshBasicMaterial({ color: PALETTE.amberCandle });
      const mesh = new THREE.InstancedMesh(geo, mat, emissiveOnly.length);
      const m = new THREE.Matrix4();
      emissiveOnly.forEach((candleIndex, i) => {
        const p = opts.candles[candleIndex] as Vec3;
        m.makeTranslation(p[0], p[1], p[2]);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.parent.add(mesh);
      this.flames = mesh;
    }

    return { lit, emissiveOnly };
  }

  /** Registers a floor-owned point light (for example a Floor 2 signal candle) for flicker. */
  addCandleLight(light: THREE.PointLight): void {
    this.addLight(light);
    this.flickering.push({ light, base: light.intensity });
    this.registerTint(light, PALETTE.cursedRed);
  }

  /**
   * Tints the lights toward the mood colour. Colour only, intensities are unchanged.
   * With `transitionSeconds` 0 the colours are written in this call. Otherwise the blend moves
   * linearly and reaches the target exactly `transitionSeconds` after the next `update`.
   */
  setMood(mood: Mood, transitionSeconds = 0): void {
    this.mood = mood;
    const target = mood === 'possessed' ? 1 : 0;
    if (!(transitionSeconds > 0) || !Number.isFinite(transitionSeconds)) {
      this.blendRamp = null;
      this.blend = target;
      this.applyNow();
      return;
    }
    this.blendRamp = { from: this.blend, to: target, seconds: transitionSeconds, start: null };
    this.dirty = true;
  }

  get currentMood(): Mood {
    return this.mood;
  }

  /** 0 calm, 1 possessed. */
  get moodBlend(): number {
    return this.blend;
  }

  /** Multiplies every light intensity, after the flicker factor. `level` is 0..1. */
  fadeLights(level: number, seconds: number): void {
    const target = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 1;
    if (!(seconds > 0) || !Number.isFinite(seconds)) {
      this.fadeRamp = null;
      this.fade = target;
      this.applyNow();
      return;
    }
    this.fadeRamp = { from: this.fade, to: target, seconds, start: null };
    this.dirty = true;
  }

  setFlashMode(mode: FlashMode): void {
    if (mode === this.flashMode) return;
    this.flashMode = mode;
    this.dirty = true;
  }

  /** Stepped flicker. `clockTime` is the Stop_Motion_Clock time in seconds. */
  update(clockTime: number): void {
    if (this.disposed) return;
    const tick = tickOf(clockTime);
    let moving = false;
    if (this.blendRamp) {
      this.blendRamp.start ??= clockTime;
      this.blend = rampValue(this.blendRamp, clockTime);
      if (this.blend === this.blendRamp.to) this.blendRamp = null;
      moving = true;
    }
    if (this.fadeRamp) {
      this.fadeRamp.start ??= clockTime;
      this.fade = rampValue(this.fadeRamp, clockTime);
      if (this.fade === this.fadeRamp.to) this.fadeRamp = null;
      moving = true;
    }
    // Without a mood change the factor only changes when the stop-motion tick changes (12 times a second).
    if (tick === this.lastTick && !moving && !this.dirty) return;
    this.lastTick = tick;
    this.dirty = false;
    this.apply(tick);
  }

  private applyNow(): void {
    this.apply(Number.isFinite(this.lastTick) ? this.lastTick : 0);
  }

  private apply(tick: number): void {
    const fade = this.fade;
    for (let i = 0; i < this.flickering.length; i++) {
      const f = this.flickering[i] as FlickerLight;
      f.light.intensity = f.base * flickerFactor(tick, i) * fade;
    }
    for (let i = 0; i < this.fixed.length; i++) {
      const f = this.fixed[i] as { light: THREE.Light; base: number };
      f.light.intensity = f.base * fade;
    }
    const t = this.blend > 0 ? this.blend * moodThrob(tick, this.flashMode) : 0;
    for (let i = 0; i < this.tints.length; i++) {
      const c = this.tints[i] as ColorTint;
      const light = c.light as THREE.Light & { groundColor?: THREE.Color };
      light.color.copy(c.base).lerp(c.tint, t);
      if (c.baseGround && c.tintGround && light.groundColor) {
        light.groundColor.copy(c.baseGround).lerp(c.tintGround, t);
      }
    }
  }

  private registerTint(light: THREE.Light, tint: number): void {
    this.tints.push({ light, base: light.color.clone(), tint: new THREE.Color(tint) });
  }

  /** Test and debug view of the lights the rig owns. */
  get ownedLights(): readonly THREE.Light[] {
    return this.lights;
  }

  get emissiveFlames(): THREE.InstancedMesh | null {
    return this.flames;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const l of this.lights) {
      if ('shadow' in l) (l as THREE.PointLight | THREE.SpotLight).shadow.map?.dispose();
      this.parent.remove(l);
      l.dispose();
    }
    this.lights.length = 0;
    this.flickering.length = 0;
    this.fixed.length = 0;
    this.tints.length = 0;
    for (const o of this.extras) this.parent.remove(o);
    this.extras.length = 0;
    if (this.flames) {
      this.parent.remove(this.flames);
      this.flames.geometry.dispose();
      (this.flames.material as THREE.Material).dispose();
      this.flames.dispose();
      this.flames = null;
    }
  }

  private addLight(l: THREE.Light): void {
    this.lastTick = Number.NaN; // new lights get a flicker value on the next update
    this.parent.add(l);
    this.lights.push(l);
  }
}
