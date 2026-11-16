import { CONFIG } from './config';

export interface KeyState {
  w: boolean;
  a: boolean;
  s: boolean;
  d: boolean;
}

export interface Move2 {
  x: number;
  z: number;
}

/**
 * Writes the world-space XZ displacement for one frame into `out`.
 * Length is 0 or walkSpeed * dt. Yaw 0 looks down -Z (Three.js camera convention),
 * positive yaw turns left (counter-clockwise seen from above).
 */
export function computeMove(keys: KeyState, yaw: number, dt: number, out: Move2): void {
  const forward = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
  const strafe = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
  const len = Math.hypot(forward, strafe);
  if (len === 0 || !(dt > 0)) {
    out.x = 0;
    out.z = 0;
    return;
  }
  const dist = CONFIG.player.walkSpeed * dt;
  const lx = (strafe / len) * dist; // local right
  const lz = (-forward / len) * dist; // local forward is -Z
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  out.x = lx * cos + lz * sin;
  out.z = -lx * sin + lz * cos;
}

/** Clamps a raw frame delta (seconds) into [0, maxDelta]. NaN and negatives give 0. */
export function clampDelta(dtRaw: number): number {
  if (!(dtRaw > 0)) return 0;
  return Math.min(dtRaw, CONFIG.player.maxDelta);
}

/** Clamps pitch (radians) to +/- pitchLimitDeg. NaN gives 0. */
export function clampPitch(pitchRad: number): number {
  if (Number.isNaN(pitchRad)) return 0;
  const limit = (CONFIG.player.pitchLimitDeg * Math.PI) / 180;
  return Math.max(-limit, Math.min(limit, pitchRad));
}
