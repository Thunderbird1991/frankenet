import type { RisUpdate } from '../../adapters';
import { CONFIG } from '../../engine/config';
import { chestPulse } from './layout';
import { FINALE_CONFIG } from './config';
import type { GlowConfig } from './config';

/**
 * Pure glow and chest math. No DOM, no Three.js, no clock: the caller passes tick counts.
 * `ticksSincePulse` is reset to 0 by the caller (see `glowOnPulse`) when a Pulse is read,
 * and `glowStep` advances it by one tick.
 */
export interface GlowState {
  value: number;
  dir: -1 | 0 | 1;
  ticksSinceFlip: number;
  ticksSincePulse: number;
}

/** Resting glow, no pulse seen yet. */
export function createGlowState(cfg: GlowConfig = FINALE_CONFIG.glow): GlowState {
  return { value: cfg.rest, dir: 0, ticksSinceFlip: 0, ticksSincePulse: Number.MAX_SAFE_INTEGER };
}

/** The state after a Pulse was read this tick. */
export function glowOnPulse(s: GlowState): GlowState {
  return { ...s, ticksSincePulse: 0 };
}

/** Peak while a Pulse is recent (fewer than `holdTicks` ticks ago), else the resting level. */
export function targetGlow(s: GlowState, cfg: GlowConfig = FINALE_CONFIG.glow): number {
  return s.ticksSincePulse < cfg.holdTicks ? cfg.peak : cfg.rest;
}

/**
 * One stop-motion tick. The value moves at most (peak - rest) / ceil(minTransitionSeconds * fps)
 * towards `target`, so a full rise or fall takes at least that many ticks. A reversal is allowed
 * only when `ticksSinceFlip >= minDwellTicks`; otherwise the value holds for this tick.
 */
export function glowStep(s: GlowState, target: number, cfg: GlowConfig = FINALE_CONFIG.glow, fps: number = CONFIG.stopMotion.fps): GlowState {
  const ticksSincePulse = s.ticksSincePulse < Number.MAX_SAFE_INTEGER ? s.ticksSincePulse + 1 : s.ticksSincePulse;
  const goal = Math.min(cfg.peak, Math.max(cfg.rest, Number.isFinite(target) ? target : cfg.rest));
  const delta = goal - s.value;
  const want: -1 | 0 | 1 = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  const hold = { value: s.value, dir: s.dir, ticksSinceFlip: s.ticksSinceFlip + 1, ticksSincePulse };
  if (want === 0) return hold;

  const flips = s.dir !== 0 && want !== s.dir;
  if (flips && s.ticksSinceFlip < cfg.minDwellTicks) return hold;

  const maxStep = (cfg.peak - cfg.rest) / Math.max(1, Math.ceil(cfg.minTransitionSeconds * fps));
  const move = Math.min(maxStep, Math.abs(delta)) * want;
  const value = Math.min(cfg.peak, Math.max(cfg.rest, s.value + move));
  return {
    value,
    dir: want,
    ticksSinceFlip: flips || s.dir === 0 ? 0 : s.ticksSinceFlip + 1,
    ticksSincePulse,
  };
}

/**
 * Chest scale for one tick. 1 under reduced motion. For `pulse.holdSteps` ticks after a Pulse:
 * 1 + amplitude when the update announces a prefix, 1 - amplitude for a withdrawal-only update.
 * Then 1 until `idleTicks`, then the resting breath (`chestPulse`).
 */
export function chestScale(
  update: Pick<RisUpdate, 'announced' | 'withdrawn'> | null,
  ticksSincePulse: number,
  idleTicks: number,
  reducedMotion: boolean,
  tick: number,
): number {
  if (reducedMotion) return 1;
  const { amplitude, holdSteps } = FINALE_CONFIG.pulse;
  if (update !== null && ticksSincePulse >= 0 && ticksSincePulse < holdSteps) {
    if (update.announced.length > 0) return 1 + amplitude;
    if (update.withdrawn.length > 0) return 1 - amplitude;
    return 1;
  }
  if (ticksSincePulse < idleTicks) return 1;
  return chestPulse(tick / CONFIG.stopMotion.fps, false);
}
