import type { Vec3 } from '../floors/types';

export interface CandleSelection {
  lit: number[];
  emissiveOnly: number[];
}

/**
 * Picks the `max` candles nearest to `spawn` for real point lights.
 * The rest are emissive-only. Ties break by lower index. Indices refer to `candles`.
 */
export function selectCandleLights(
  candles: readonly Vec3[],
  spawn: Vec3,
  max: number,
): CandleSelection {
  const order = candles.map((c, i) => ({
    i,
    d: (c[0] - spawn[0]) ** 2 + (c[1] - spawn[1]) ** 2 + (c[2] - spawn[2]) ** 2,
  }));
  order.sort((a, b) => a.d - b.d || a.i - b.i);
  const n = Math.max(0, Math.min(Math.floor(max), order.length));
  return {
    lit: order.slice(0, n).map((o) => o.i),
    emissiveOnly: order.slice(n).map((o) => o.i),
  };
}
