import * as THREE from 'three';
import { playSfx } from '../../audio';
import type { Door } from '../../engine/door';
import { tickOf } from '../../engine/flicker';
import type { FloorContext } from '../../engine/floorContext';
import { PALETTE } from '../../engine/palette';
import { mulberry32 } from '../../engine/prng';
import { CONFIG } from '../../engine/config';
import { surfaceHit } from '../shared/glbFit';
import type { FlashMode, PrologueVisualsPort } from './deps';
import { FRANKENSTEIN_EYE_SCALE, HEART_GLB_ANCHORS, HEART_LED, SPARK_ANCHOR } from './layout';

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
  /** Used to find the .glb model that replaces the heart greybox. Without it the greybox anchors stay. */
  scene?: THREE.Object3D;
  /** The root the patient's .glb model is added to, once loaded. Still and lifeless until the heart wakes. */
  patient?: THREE.Object3D;
}

/**
 * The 3D side of the Prologue puzzle. Adds two draw calls over the greybox: the LED (one mesh) and the sparks
 * (one InstancedMesh). Geometry and materials are created once, reused for every effect, and tracked by the floor
 * scope. Animation steps only when the stop-motion tick changes. Noise comes from the seeded mulberry32.
 */
export class PrologueVisuals implements PrologueVisualsPort {
  private readonly ctx: FloorContext;
  /** The greybox, or the .glb model once it has replaced it. */
  private heart: THREE.Object3D;
  /** Scale the heart rests at: 1 for the greybox, the loader's fit scale for a model. */
  private baseScale = 1;
  private readonly led: THREE.Mesh;
  private readonly scene: THREE.Object3D | undefined;
  private adopted = false;
  private sparkAnchor: readonly [number, number, number] = SPARK_ANCHOR;
  private readonly door: Door;
  private readonly ledMaterial: THREE.MeshStandardMaterial;
  private readonly sparkMaterial: THREE.MeshStandardMaterial;
  private readonly sparks: THREE.InstancedMesh;
  private readonly patient: THREE.Object3D | undefined;
  private readonly eyeMaterial: THREE.MeshStandardMaterial;
  private readonly eyeL: THREE.Mesh;
  private readonly eyeR: THREE.Mesh;
  private eyesSeated = false;
  private patientAwake = false;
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
    this.scene = opts.scene;
    this.door = opts.door;
    this.patient = opts.patient;

    // LED: one sphere, off until the crimp succeeds.
    const ledGeo = ctx.scope.geometry(new THREE.SphereGeometry(HEART_LED.radius, 10, 8));
    this.ledMaterial = ctx.clay({ color: PALETTE.bruisedPurple, emissive: 0x000000 });
    const led = new THREE.Mesh(ledGeo, this.ledMaterial);
    led.name = 'heart-led';
    led.position.set(HEART_LED.position[0], HEART_LED.position[1], HEART_LED.position[2]);
    this.led = led;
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

    // The patient's eyes: two small glow spheres, off (dark) until the heart wakes. Seated on the real
    // face of the loaded model by a surface ray cast, the same way the Finale seats its monster's eyes.
    const eyeGeo = ctx.scope.geometry(new THREE.IcosahedronGeometry(0.03, 1));
    this.eyeMaterial = ctx.clay({ color: PALETTE.bone, emissive: PALETTE.verdigris });
    this.eyeMaterial.emissiveIntensity = 0;
    this.eyeL = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    this.eyeR = new THREE.Mesh(eyeGeo, this.eyeMaterial);
    this.eyeL.name = 'frankenstein-eye-l';
    this.eyeR.name = 'frankenstein-eye-r';
    this.eyeL.visible = false;
    this.eyeR.visible = false;
    ctx.scope.object(this.eyeL);
    ctx.scope.object(this.eyeR);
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
    // The heart's link light is the signal the patient is wired in: its eyes glow the same soft green.
    if (on && !this.patientAwake) playSfx('spark-crackle'); // the eyes light up
    this.patientAwake = on;
    this.eyeMaterial.emissiveIntensity = on ? 1 : 0;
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
    // The loader removes the greybox from the scene when the model arrives. Follow the model once.
    if (!this.adopted && this.scene && this.heart.parent === null) this.adoptModel();
    if (!this.eyesSeated && this.patient && this.patient.children.length > 0) this.seatEyes();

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

  /** Moves the LED and the spark anchor onto the model's front panel and scales the twitch from its fit scale. */
  private adoptModel(): void {
    this.adopted = true; // one lookup only, so a miss never costs a scene traversal per frame
    const model = this.scene?.getObjectByName(this.heart.name);
    if (!model || model === this.heart) return;
    model.updateWorldMatrix(true, true);
    this.heart = model;
    this.baseScale = model.scale.x;

    const [lx, ly, lz] = HEART_GLB_ANCHORS.led;
    this.led.position.copy(model.localToWorld(new THREE.Vector3(lx, ly, lz)));
    this.led.scale.setScalar(HEART_GLB_ANCHORS.ledScale);

    const [sx, sy, sz] = HEART_GLB_ANCHORS.spark;
    const spark = model.localToWorld(new THREE.Vector3(sx, sy, sz));
    this.sparkAnchor = [spark.x, spark.y + HEART_GLB_ANCHORS.sparkLift, spark.z];
  }

  /**
   * Seats the two eye-glow spheres on the real face of the loaded patient model: a ray cast forward
   * (toward -Z, into the face it stands with) from a point in front of each eye at head height, found as a
   * fraction of the model's own bounding box so it holds regardless of the model's exact proportions. Runs
   * once, after the model has had a frame to settle into the scene graph.
   */
  private seatEyes(): void {
    this.eyesSeated = true;
    const model = this.patient;
    if (!model) return;
    model.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(model);
    const height = box.max.y - box.min.y;
    const faceY = box.min.y + height * 0.86; // the face band, below the uneven hair spikes
    const eyeGap = (box.max.x - box.min.x) * 0.16;
    // The model faces +Z: its face looks that way. A ray starting in front of the face (further along +Z)
    // and cast back toward -Z meets the face from outside, the same way the Finale's chest ring is cast.
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
    const into = forward.clone().negate();
    const centre = box.getCenter(new THREE.Vector3());
    for (const [eye, side] of [[this.eyeL, -1], [this.eyeR, 1]] as const) {
      // A few tries around the expected spot, in case a hair spike or an uneven brow deflects the first ray.
      const tries: Array<[number, number]> = [
        [side * eyeGap, faceY],
        [side * eyeGap * 0.7, faceY + 0.015 * height],
        [side * eyeGap * 1.3, faceY - 0.015 * height],
        [side * eyeGap, faceY - 0.03 * height],
      ];
      for (const [dx, y] of tries) {
        const origin = new THREE.Vector3(centre.x + dx, y, box.max.z + 0.3);
        const hit = surfaceHit(model, origin, into);
        if (hit) {
          eye.position.copy(hit).addScaledVector(forward, 0.009 * height); // just off the skin, in proportion to the model
          eye.visible = true;
          break;
        }
      }
    }
    this.eyeL.scale.setScalar(FRANKENSTEIN_EYE_SCALE);
    this.eyeR.scale.setScalar(FRANKENSTEIN_EYE_SCALE);
  }

  private setHeartScale(factor: number): void {
    this.heart.scale.setScalar(this.baseScale * factor);
  }

  private stepFailure(k: number): void {
    const pulse = this.failMode === 'pulse';
    const total = pulse ? PULSE_TICKS : FAIL_TICKS;
    if (k >= total) {
      this.failStart = -1;
      this.sparks.visible = false;
      this.setHeartScale(1);
      return;
    }
    const t = pulse ? 0.5 : k / FAIL_TICKS;
    if (!pulse || k === 0) this.layoutSparks(t);
    // Strobe: sparks fly and shrink. Pulse: static sparks, glow changes at most once per second.
    this.sparkMaterial.emissiveIntensity = pulse ? (Math.floor(k / PULSE_STEP) % 2 === 0 ? 1 : 0.4) : 1.2;
    // Heart twitch: decays to rest, ends with the heart dead (LED off).
    const twitch = pulse ? 0 : 0.06 * (1 - t) * (k % 2 === 0 ? 1 : -0.5);
    this.setHeartScale(1 + twitch);
  }

  private layoutSparks(t: number): void {
    const [ax, ay, az] = this.sparkAnchor;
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
      this.setHeartScale(1);
      return;
    }
    this.setHeartScale(k < 2 ? 1.1 : 1.04);
  }
}
