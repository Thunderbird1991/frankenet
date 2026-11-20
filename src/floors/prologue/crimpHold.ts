export type HoldStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'holding'; readonly percent: number }
  | { readonly state: 'complete' };

/** Tracks a held lever against `holdSeconds`, using only timestamps from the injected clock. */
export class CrimpHold {
  private startMs: number | null = null;
  private done = false;

  constructor(private readonly holdSeconds: number) {}

  /** Pointer down or key down. No-op while holding or after completion until `release()`. */
  press(nowMs: number): void {
    if (this.startMs !== null || this.done) return;
    this.startMs = nowMs;
  }

  /** Pointer up or key up. Resets to idle and re-arms after `complete`. */
  release(): void {
    this.startMs = null;
    this.done = false;
  }

  /** Hard reset (a strand was removed, the phase was left). */
  cancel(): void {
    this.release();
  }

  /** `complete` is returned exactly once per press. */
  step(nowMs: number): HoldStatus {
    if (this.startMs === null) return { state: 'idle' };
    const total = this.holdSeconds * 1000;
    const elapsed = nowMs - this.startMs;
    if (elapsed >= total) {
      this.startMs = null;
      this.done = true;
      return { state: 'complete' };
    }
    const percent = Math.floor(Math.min(1, Math.max(0, elapsed / total)) * 100);
    return { state: 'holding', percent };
  }
}
