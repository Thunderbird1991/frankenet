import type * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { playSfx } from '../audio';
import type { Aabb, Circle } from './collision';
import { resolveMove } from './collision';
import { CONFIG } from './config';
import { clampDelta, clampPitch, computeMove, type KeyState, type Move2 } from './movement';
import { mulberry32 } from './prng';
import type { Registry } from './registry';
import type { SensitivityStore } from './sensitivity';

const KEY_FOR_CODE: Readonly<Record<string, keyof KeyState>> = {
  KeyW: 'w',
  KeyA: 'a',
  KeyS: 's',
  KeyD: 'd',
};

/**
 * First person controller. Wraps PointerLockControls for mouse look and does its own
 * WASD movement with swept collision. Thin DOM wrapper: the logic lives in
 * movement.ts, collision.ts and sensitivity.ts, which carry the tests.
 */
export class Controller {
  private readonly controls: PointerLockControls;
  private readonly keys: KeyState = { w: false, a: false, s: false, d: false };
  private enabled = true;
  private readonly lockListeners = new Set<(locked: boolean) => void>();
  private readonly removers: Array<() => void> = [];

  // Scratch objects, allocated once (no per-frame allocations).
  private readonly move: Move2 = { x: 0, z: 0 };
  private readonly pos: Circle = { x: 0, z: 0 };
  private readonly out: Circle = { x: 0, z: 0 };
  private readonly active: Aabb[] = [];
  /** Seconds since the last footstep. Starts full, so the first step sounds as soon as the player walks. */
  private stepClock: number = CONFIG.audio.footstepSeconds;
  /** Seeded, like all engine noise: the pitch of each step varies, but never from Math.random. */
  private readonly stepNoise = mulberry32(CONFIG.audio.footstepSeed);

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly domElement: HTMLElement,
    private readonly registry: Registry,
    private readonly sensitivity: SensitivityStore,
  ) {
    this.camera.rotation.order = 'YXZ';
    this.controls = new PointerLockControls(camera, domElement);
    const limit = (CONFIG.player.pitchLimitDeg * Math.PI) / 180;
    this.controls.minPolarAngle = Math.PI / 2 - limit;
    this.controls.maxPolarAngle = Math.PI / 2 + limit;
    this.controls.pointerSpeed = this.sensitivity.value;

    // Capture phase runs before PointerLockControls' own mousemove handler, so the
    // sensitivity is read at event time.
    this.listen(domElement.ownerDocument, 'mousemove', () => {
      this.controls.pointerSpeed = this.sensitivity.value;
    }, true);
    this.listen(domElement, 'click', () => {
      if (this.enabled && !this.controls.isLocked) this.controls.lock();
    });
    this.listen(domElement.ownerDocument, 'keydown', (e) => this.onKey(e as KeyboardEvent, true));
    this.listen(domElement.ownerDocument, 'keyup', (e) => this.onKey(e as KeyboardEvent, false));

    this.controls.addEventListener('lock', () => this.emitLock(true));
    this.controls.addEventListener('unlock', () => {
      this.clearKeys();
      this.emitLock(false);
    });
  }

  get isLocked(): boolean {
    return this.controls.isLocked;
  }

  onLockChange(fn: (locked: boolean) => void): () => void {
    this.lockListeners.add(fn);
    return () => this.lockListeners.delete(fn);
  }

  /** Blocks input and movement (puzzle boards, cutscenes, floor transitions). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.controls.enabled = enabled;
    if (!enabled) this.clearKeys();
  }

  /**
   * Re-enables input after an overlay and asks for pointer lock again. Call it inside the click handler that
   * closed the overlay: requestPointerLock only works during a user gesture. Without an active gesture (Esc,
   * a timer) it only re-enables input, and the "Click to look around" line shows until the player clicks.
   */
  resume(): void {
    this.setEnabled(true);
    if (this.controls.isLocked) return;
    const activation = (this.domElement.ownerDocument.defaultView?.navigator as Navigator | undefined)?.userActivation;
    if (activation?.isActive) this.controls.lock();
  }

  /** Releases pointer lock. The pointer stays free until the player clicks the canvas. */
  unlock(): void {
    this.controls.unlock();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** `dt` is the frame delta in seconds. It is clamped again here for safety. */
  update(dt: number): void {
    const cam = this.camera;
    cam.position.y = CONFIG.player.eyeHeight;
    cam.rotation.x = clampPitch(cam.rotation.x);
    if (!this.enabled || !this.controls.isLocked) {
      this.stepSound(false, 0);
      return;
    }

    computeMove(this.keys, cam.rotation.y, clampDelta(dt), this.move);
    if (this.move.x === 0 && this.move.z === 0) {
      this.stepSound(false, 0);
      return;
    }

    this.active.length = 0;
    const list = this.registry.colliders;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c && c.enabled) this.active.push(c);
    }
    this.pos.x = cam.position.x;
    this.pos.z = cam.position.z;
    resolveMove(this.pos, this.move.x, this.move.z, this.active, CONFIG.player.radius, this.out);
    const moved = this.out.x !== this.pos.x || this.out.z !== this.pos.z;
    cam.position.x = this.out.x;
    cam.position.z = this.out.z;
    this.stepSound(moved, clampDelta(dt));
  }

  /** One footstep every `footstepSeconds` while the player really moves, at a pitch between 0.9 and 1.1. */
  private stepSound(moved: boolean, dt: number): void {
    if (!moved) {
      this.stepClock = CONFIG.audio.footstepSeconds; // the next step sounds at once when walking starts again
      return;
    }
    this.stepClock += dt;
    if (this.stepClock < CONFIG.audio.footstepSeconds) return;
    this.stepClock -= CONFIG.audio.footstepSeconds;
    const { min, max } = CONFIG.audio.footstepPitch;
    playSfx('footstep-1', { rate: min + this.stepNoise() * (max - min) });
  }

  dispose(): void {
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.lockListeners.clear();
    this.controls.unlock();
    this.controls.dispose();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const key = KEY_FOR_CODE[e.code];
    if (!key) return;
    if (!this.enabled && down) return;
    this.keys[key] = down;
  }

  private clearKeys(): void {
    this.keys.w = false;
    this.keys.a = false;
    this.keys.s = false;
    this.keys.d = false;
  }

  private emitLock(locked: boolean): void {
    for (const fn of this.lockListeners) fn(locked);
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void, capture = false): void {
    target.addEventListener(type, fn, capture);
    this.removers.push(() => target.removeEventListener(type, fn, capture));
  }
}
