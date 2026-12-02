import type * as THREE from 'three';
import { playSfx } from '../audio';
import { CONFIG } from './config';
import type { Collider, DoorHandle, Interactable } from './registry';

/** Opening duration in seconds. Reduced motion shortens it to the configured minimum. */
export function doorOpenSeconds(reducedMotion: boolean): number {
  return reducedMotion ? CONFIG.door.openSecondsReducedMotion : CONFIG.door.openSeconds;
}

/** The `?unlock=1` developer flag. Only honoured in development builds. */
export function isUnlockFlagSet(search: string, dev: boolean): boolean {
  if (!dev) return false;
  try {
    return new URLSearchParams(search).get('unlock') === '1';
  } catch {
    return false;
  }
}

export interface DoorOptions {
  name: string;
  /** The blocking collider. Disabled and removed at the end of the opening animation. */
  collider: Collider;
  locked: boolean;
  /** Exit doors lead to the next floor when their zone is entered while unlocked. */
  exit: boolean;
  /** Name of the trigger zone that fires the exit transition. */
  zone?: string;
  mesh: THREE.Object3D;
  /** How far the mesh sinks into the floor while opening (the door height). */
  drop: number;
  /** `'down'` (default) sinks the mesh into the floor, `'up'` lifts it by `drop`. */
  direction?: 'up' | 'down';
  /** Prompt state is kept in sync with the lock state. */
  interactable?: Interactable;
  reducedMotion?: boolean;
  /** Called once when the animation ends, after the collider is disabled. */
  onOpened?: (door: Door) => void;
}

/**
 * Door state machine. `unlock()` starts a stepped opening animation that reads the
 * Stop_Motion_Clock time passed to `update`. At the end the blocking collider is removed.
 */
export class Door implements DoorHandle {
  readonly name: string;
  readonly exit: boolean;
  readonly zone: string | undefined;
  /** Seconds the opening animation lasts. */
  readonly openSeconds: number;

  private locked: boolean;
  private state: 'closed' | 'pending' | 'opening' | 'open' = 'closed';
  private startTime = 0;
  private baseY: number;
  /** Current offset from baseY, so a mesh swapped in mid-animation lands in the right place. */
  private offset = 0;

  constructor(private readonly opts: DoorOptions) {
    this.name = opts.name;
    this.exit = opts.exit;
    this.zone = opts.zone;
    this.locked = opts.locked;
    this.openSeconds = doorOpenSeconds(opts.reducedMotion ?? false);
    this.baseY = opts.mesh.position.y;
    this.syncPrompt();
    if (!this.locked) this.state = 'pending';
  }

  isLocked(): boolean {
    return this.locked;
  }

  /** True once the animation has finished and the collider is gone. */
  get isOpen(): boolean {
    return this.state === 'open';
  }

  lock(): void {
    if (this.state === 'opening' || this.state === 'open') return;
    this.locked = true;
    this.state = 'closed';
    this.syncPrompt();
  }

  unlock(): void {
    if (!this.locked) return;
    this.locked = false;
    this.state = 'pending';
    this.syncPrompt();
  }

  /** A .glb replaced the placeholder: animate the model from now on. */
  setMesh(mesh: THREE.Object3D): void {
    this.opts.mesh = mesh;
    this.baseY = mesh.position.y;
    mesh.position.y = this.baseY + this.offset;
  }

  /** `clockTime` is the stepped Stop_Motion_Clock time in seconds. */
  update(clockTime: number): void {
    if (this.state === 'pending') {
      this.startTime = clockTime;
      this.state = 'opening';
      if (this.opts.direction === 'up') playSfx('door-rise');
    }
    if (this.state !== 'opening') return;

    const progress = Math.min(1, Math.max(0, (clockTime - this.startTime) / this.openSeconds));
    const sign = this.opts.direction === 'up' ? 1 : -1;
    this.offset = sign * progress * this.opts.drop;
    this.opts.mesh.position.y = this.baseY + this.offset;
    if (progress >= 1) {
      this.state = 'open';
      this.opts.collider.enabled = false;
      this.opts.onOpened?.(this);
    }
  }

  private syncPrompt(): void {
    const it = this.opts.interactable;
    if (!it) return;
    it.locked = this.locked;
    // An unlocked door has no prompt.
    it.enabled = this.locked;
  }
}
