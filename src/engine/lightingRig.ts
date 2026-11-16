import * as THREE from 'three';
import type { Vec3 } from '../floors/types';
import { CONFIG } from './config';
import { flickerFactor, tickOf } from './flicker';
import { selectCandleLights } from './lightSelection';
import { PALETTE } from './palette';

export type Mood = 'calm';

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
  private mood: Mood = 'calm';
  private disposed = false;
  private lastTick = Number.NaN;

  constructor(private readonly parent: THREE.Object3D) {}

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

    const hemi = new THREE.HemisphereLight(PALETTE.bone, PALETTE.bruisedPurple, Math.min(L.ambientIntensity, L.ambientMax));
    this.addLight(hemi);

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
  }

  setMood(mood: Mood): void {
    this.mood = mood;
  }

  get currentMood(): Mood {
    return this.mood;
  }

  /** Stepped flicker. `clockTime` is the Stop_Motion_Clock time in seconds. */
  update(clockTime: number): void {
    if (this.disposed) return;
    const tick = tickOf(clockTime);
    // The factor only changes when the stop-motion tick changes (12 times a second).
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    for (let i = 0; i < this.flickering.length; i++) {
      const f = this.flickering[i] as FlickerLight;
      f.light.intensity = f.base * flickerFactor(tick, i);
    }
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
