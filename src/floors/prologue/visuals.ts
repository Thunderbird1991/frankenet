import * as THREE from 'three';
import type { Door } from '../../engine/door';
import { tickOf } from '../../engine/flicker';
import type { FloorContext } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import { mulberry32 } from '../../engine/prng';
import { CONFIG } from '../../engine/config';
import type { FlashMode, PrologueVisualsPort } from './deps';
import { HEART_LED, SPARK_ANCHOR } from './layout';

const SPARKS = 8;
/** Strobe failure: 9 ticks (0.75 s) of flying sparks and a decaying twitch. */
const FAIL_TICKS = 9;
/** Pulse failure: static sparks whose glow changes once per second at most (12 ticks per step). */
const PULSE_TICKS = 24;
const PULSE_STEP = CONFIG.stopMotion.fps;
const THUMP_TICKS = 3;
const NOISE_SEED = 0x5ba4c;

export interface PrologueVisualsOptions {
  ctx: FloorContext;
  /** The heart-machine mesh, scaled for the twitch and the thump. */
  heart: THREE.Mesh;
  door: Door;
}

/**
 * The 3D side of the Prologue puzzle. Adds two draw calls over the greybox: the LED (one mesh) and the sparks
 * (one InstancedMesh). Geometry and materials are created once, reused for every effect, and tracked by the floor
 * scope. Animation steps only when the stop-motion tick changes. Noise comes from the seeded mulberry32.
 */
export class PrologueVisuals implements PrologueVisualsPort {
  private readonly ctx: FloorContext;
  private readonly heart: THREE.Mesh;
  private readonly door: Door;
  private readonly ledMaterial: THREE.MeshStandardMaterial;
  private readonly sparkMaterial: THREE.MeshStandardMaterial;
  private readonly sparks: THREE.InstancedMesh;
  private readonly dirs = new Float32Array(SPARKS * 3);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  private tick = 0;
  private lastTick = Number.NaN;
  private failStart = -1;
  private failMode: FlashMode = 'strobe';
  private thumpStart = -1;
  private thumpReduced = false;
  private doorWanted = false;
  private doorForwarded = false;
  private openedListener: (() => void) | null = null;

  constructor(opts: PrologueVisualsOptions) {
    const { ctx } = opts;
    this.ctx = ctx;
    this.heart = opts.heart;
    this.door = opts.door;

    // LED: one sphere, off until the crimp succeeds.
    const ledGeo = ctx.scope.geometry(new THREE.SphereGeometry(HEART_LED.radius, 10, 8));
    this.ledMaterial = ctx.clay({ color: PALETTE.bruisedPurple, emissive: 0x000000 });
    const led = new THREE.Mesh(ledGeo, this.ledMaterial);
    led.name = 'heart-led';
    led.position.set(HEART_LED.position[0], HEART_LED.position[1], HEART_LED.position[2]);
    ctx.scope.object(led);

    // Sparks: one InstancedMesh of tiny clay boxes.
    const sparkGeo = ctx.scope.geometry(new THREE.BoxGeometry(0.06, 0.06, 0.06));
    this.sparkMaterial = ctx.clay({ color: PALETTE.amberCandle, emissive: PALETTE.amberCandle });
    this.sparks = new THREE.InstancedMesh(sparkGeo, this.sparkMaterial, SPARKS);
    this.sparks.name = 'heart-sparks';
    this.sparks.frustumCulled = false;
    this.sparks.castShadow = false;
    this.sparks.visible = false;
    ctx.scope.object(this.sparks);

    const rng = mulberry32(NOISE_SEED);
    for (let i = 0; i < SPARKS; i++) {
      this.dirs[i * 3] = rng() * 2 - 1;
      this.dirs[i * 3 + 1] = rng() * 0.8 + 0.2;
      this.dirs[i * 3 + 2] = rng() * 1.2;
    }
  }

  /** The floor forwards the moment the door has finished opening. Fires once, only after an unlock. */
  setOnDoorOpened(fn: () => void): void {
    this.openedListener = fn;
  }

  // ---- port ----

  playFailure(opts: { reducedMotion: boolean; flashMode: FlashMode }): void {
    this.setLinkLed(false);
    if (opts.reducedMotion) return; // static icon and text carry the signal, no spark and no twitch
    this.failMode = opts.flashMode;
    this.failStart = this.tick;
    this.sparks.visible = true;
    this.lastTick = Number.NaN;
  }

  playSuccess(opts: { reducedMotion: boolean }): void {
    this.thumpReduced = opts.reducedMotion;
    if (opts.reducedMotion) return;
    this.thumpStart = this.tick;
    this.lastTick = Number.NaN;
  }

  setLinkLed(on: boolean): void {
    const c = on ? PALETTE.verdigris : PALETTE.bruisedPurple;
    this.ledMaterial.color.set(c);
    this.ledMaterial.emissive.set(on ? PALETTE.verdigris : 0x000000);
    this.ledMaterial.emissiveIntensity = on ? 1.4 : 0;
  }

  unlockDoor(): void {
    this.door.unlock();
    this.doorWanted = true;
  }

  showDoorOpen(): void {
    this.door.unlock();
    const t = this.ctx.clock.time;
    this.door.update(t);
    this.door.update(t + this.door.openSeconds);
    this.doorWanted = true;
  }

  // ---- frame ----

  /** Call every frame with the stepped clock time. Animation work happens only when the tick changes. */
  update(clockTime: number): void {
    if (this.doorWanted && !this.doorForwarded && this.door.isOpen) {
      this.doorForwarded = true;
      this.openedListener?.();
    }

    const tick = tickOf(clockTime);
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    this.tick = tick;

    if (this.failStart >= 0) this.stepFailure(tick - this.failStart);
    if (this.thumpStart >= 0) this.stepThump(tick - this.thumpStart);
  }

  private stepFailure(k: number): void {
    const pulse = this.failMode === 'pulse';
    const total = pulse ? PULSE_TICKS : FAIL_TICKS;
    if (k >= total) {
      this.failStart = -1;
      this.sparks.visible = false;
      this.heart.scale.setScalar(1);
      return;
    }
    const t = pulse ? 0.5 : k / FAIL_TICKS;
    if (!pulse || k === 0) this.layoutSparks(t);
    // Strobe: sparks fly and shrink. Pulse: static sparks, glow changes at most once per second.
    this.sparkMaterial.emissiveIntensity = pulse ? (Math.floor(k / PULSE_STEP) % 2 === 0 ? 1 : 0.4) : 1.2;
    // Heart twitch: decays to rest, ends with the heart dead (LED off).
    const twitch = pulse ? 0 : 0.06 * (1 - t) * (k % 2 === 0 ? 1 : -0.5);
    this.heart.scale.setScalar(1 + twitch);
  }

  private layoutSparks(t: number): void {
    const [ax, ay, az] = SPARK_ANCHOR;
    const size = Math.max(0.05, 1 - t);
    this.q.identity();
    this.s.set(size, size, size);
    for (let i = 0; i < SPARKS; i++) {
      const reach = 0.15 + 0.9 * t;
      this.p.set(
        ax + (this.dirs[i * 3] as number) * reach,
        ay + (this.dirs[i * 3 + 1] as number) * reach - 0.8 * t * t,
        az + (this.dirs[i * 3 + 2] as number) * reach,
      );
      this.m.compose(this.p, this.q, this.s);
      this.sparks.setMatrixAt(i, this.m);
    }
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  private stepThump(k: number): void {
    if (this.thumpReduced || k >= THUMP_TICKS) {
      this.thumpStart = -1;
      this.heart.scale.setScalar(1);
      return;
    }
    this.heart.scale.setScalar(k < 2 ? 1.1 : 1.04);
  }
}
