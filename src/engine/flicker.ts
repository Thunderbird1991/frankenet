import { CONFIG } from './config';
import { hash32, mulberry32 } from './prng';

/**
 * Stateless candle flicker factor for a stop-motion tick. Same arguments, same result.
 * Always inside [CONFIG.flicker.min, CONFIG.flicker.max]. No Math.random.
 */
export function flickerFactor(tick: number, lightIndex: number): number {
  const { min, max, seed } = CONFIG.flicker;
  const rng = mulberry32(hash32(seed, lightIndex, tick));
  return min + rng() * (max - min);
}

/** Stop-motion tick for a stepped clock time in seconds. */
export function tickOf(clockTime: number): number {
  return Math.round(clockTime * CONFIG.stopMotion.fps);
}
