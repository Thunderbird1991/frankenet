import { CONFIG } from './config';

/**
 * Snaps a time in seconds down to the stop-motion step (1/fps).
 * NaN, negative and infinite inputs return 0 (decision D1). Pure, reads no clock.
 */
export function getStopMotionTime(nowSeconds: number): number {
  if (!Number.isFinite(nowSeconds) || nowSeconds < 0) return 0;
  const { fps, epsilon } = CONFIG.stopMotion;
  return Math.floor(nowSeconds * fps + epsilon) / fps;
}

export class StopMotionClock {
  /** Stepped seconds, read by floors through ctx.clock. */
  time = 0;

  /** The caller supplies wall time in milliseconds. */
  tick(nowMs: number): void {
    this.time = getStopMotionTime(nowMs / 1000);
  }
}
