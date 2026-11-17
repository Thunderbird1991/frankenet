import type { RisStatus } from '../../adapters';

export interface RateSample {
  readonly atMs: number;
  readonly received: number;
  readonly status: RisStatus;
  readonly reconnects: number;
}

/**
 * Updates per minute between two samples. Null unless both are 'live' with the same reconnect count
 * and the window is a positive, finite number of seconds. Otherwise `Math.round(delta * 60 / seconds)`, at least 0.
 */
export function updatesPerMinute(a: RateSample, b: RateSample, windowSeconds: number): number | null {
  if (a.status !== 'live' || b.status !== 'live') return null;
  if (a.reconnects !== b.reconnects) return null;
  if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) return null;
  const delta = b.received - a.received;
  if (!Number.isFinite(delta)) return null;
  return Math.max(0, Math.round((Math.max(0, delta) * 60) / windowSeconds));
}

export class UpdateRateMeter {
  private start: RateSample | null = null;
  private last: number | null = null;

  constructor(private readonly windowSeconds: number) {}

  /** Called at 1 Hz. Starts a window at the first live sample, closes it once windowSeconds have passed. */
  sample(s: RateSample): void {
    if (s.status !== 'live') {
      this.start = null;
      this.last = null;
      return;
    }
    const open = this.start;
    if (open === null || open.reconnects !== s.reconnects || s.atMs < open.atMs) {
      this.start = s;
      return;
    }
    const seconds = (s.atMs - open.atMs) / 1000;
    if (seconds >= this.windowSeconds) {
      const v = updatesPerMinute(open, s, seconds);
      if (v !== null) this.last = v;
      this.start = s;
    }
  }

  /** The last closed window's number, or null when the status is not live now or no window has closed. */
  value(): number | null {
    return this.last;
  }
}
