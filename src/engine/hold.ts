import { CONFIG } from './config';

export type HoldEvent = 'none' | 'start' | 'progress' | 'cancel' | 'complete';

export interface HoldInput {
  /** Raw frame delta in seconds. Clamped to maxDelta here. */
  readonly dt: number;
  /** First non-repeat keydown seen since the last step. */
  readonly pressed: boolean;
  readonly keyHeld: boolean;
  /** The crosshair is on this Interactable. */
  readonly targeted: boolean;
  /** Pointer locked, controller enabled, Interactable not locked. */
  readonly allowed: boolean;
  readonly holdSeconds: number;
}

const MAX_HOLD_SECONDS = 10;

/** Returns the value when it is a usable hold length (finite, above 0, at most 10), else null. */
export function validHoldSeconds(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_HOLD_SECONDS ? v : null;
}

/** Counts a held key press. One `complete` per press; the key must be released before the next try. */
export class HoldTracker {
  private held = 0;
  private prog = 0;
  private isActive = false;
  private needRelease = false;

  constructor(private readonly maxDelta: number = CONFIG.player.maxDelta) {}

  get heldSeconds(): number {
    return this.held;
  }

  get progress(): number {
    return this.prog;
  }

  get active(): boolean {
    return this.isActive;
  }

  reset(): void {
    this.held = 0;
    this.prog = 0;
    this.isActive = false;
  }

  step(i: HoldInput): HoldEvent {
    if (this.needRelease) {
      if (i.keyHeld) return 'none';
      this.needRelease = false;
    }
    if (!this.isActive) {
      if (i.pressed && i.keyHeld && i.targeted && i.allowed) {
        this.isActive = true;
        this.held = 0;
        this.prog = 0;
        return 'start';
      }
      return 'none';
    }
    if (!i.keyHeld || !i.targeted || !i.allowed) {
      this.reset();
      return 'cancel';
    }
    const dt = Number.isFinite(i.dt) ? Math.min(Math.max(i.dt, 0), this.maxDelta) : 0;
    this.held += dt;
    if (this.held >= i.holdSeconds) {
      this.reset();
      this.needRelease = true;
      this.prog = 0;
      return 'complete';
    }
    this.prog = this.held / i.holdSeconds;
    return 'progress';
  }
}
