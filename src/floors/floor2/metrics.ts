// Signal metrics for one IODA series. Pure: no DOM, no network, no clock, no randomness.
// No smoothing and no interpolation. A null gap is skipped, never filled, and it breaks a run.
import type { SignalSeries } from '../../adapters/ioda';
import type { MetricsConfig } from './config';

export interface SignalMetrics {
  /** Median of the non-null points before the event. */
  readonly baseline: number;
  /** Lowest, over all runs of k consecutive non-null event points, of the highest value in the run. */
  readonly sustainedLow: number;
  /** Rounded percent of baseline, capped at 100 for display. */
  readonly pct: number;
  /** 1 - sustainedLow / baseline, clamped to 0..1. */
  readonly drop: number;
}

export type MetricsProblem = 'no-baseline' | 'no-event-data' | 'no-signal' | 'bad-step';

function median(sorted: readonly number[]): number {
  const n = sorted.length;
  const mid = n >> 1;
  return n % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export function computeSignalMetrics(
  series: SignalSeries | null | undefined,
  eventStartS: number,
  cfg: MetricsConfig,
): SignalMetrics | MetricsProblem {
  if (!series || series.values.length === 0 || !(series.step > 0)) return 'no-signal';
  if (series.step > cfg.window.maxStepSeconds) return 'bad-step';

  const base: number[] = [];
  const event: (number | null)[] = [];
  for (let i = 0; i < series.values.length; i++) {
    const t = series.from + i * series.step;
    const v = series.values[i] ?? null;
    if (t < eventStartS) {
      if (v !== null) base.push(v);
    } else {
      event.push(v);
    }
  }

  if (base.length < cfg.rules.minBaselinePoints) return 'no-baseline';
  const baseline = median([...base].sort((a, b) => a - b));
  if (!(baseline > 0)) return 'no-baseline';

  const k = Math.max(1, Math.ceil(cfg.rules.sustainSeconds / series.step));
  let sustainedLow = Number.POSITIVE_INFINITY;
  for (let i = 0; i + k <= event.length; i++) {
    let highest = Number.NEGATIVE_INFINITY;
    let complete = true;
    for (let j = i; j < i + k; j++) {
      const v = event[j];
      if (v === null || v === undefined) {
        complete = false;
        break;
      }
      if (v > highest) highest = v;
    }
    if (complete && highest < sustainedLow) sustainedLow = highest;
  }
  if (!Number.isFinite(sustainedLow)) return 'no-event-data';

  const drop = Math.min(1, Math.max(0, 1 - sustainedLow / baseline));
  const pct = Math.min(100, Math.round((100 * sustainedLow) / baseline));
  return { baseline, sustainedLow, pct, drop };
}
