// Coverage and Seal_Verdict. Pure. Unchecked rows are left out of the denominator.

import type { ProvenanceBadge } from '../adapters';
import type { SealRow } from './deps';

export type SealVerdict = 'cursed' | 'unprotected' | 'clean' | 'none';

export interface SealSummary {
  readonly sealed: number;
  readonly cursed: number;
  readonly unprotected: number;
  readonly unchecked: number;
  /** sealed + cursed + unprotected. */
  readonly checked: number;
  /** round(100 * sealed / checked), null when checked is 0. */
  readonly coveragePercent: number | null;
  /** Whole percent of checked rows that are Unprotected, null when checked is 0. */
  readonly unprotectedPercent: number | null;
  readonly verdict: SealVerdict;
  /** First Cursed prefix in row order, or null. */
  readonly firstCursedPrefix: string | null;
  /** Weakest badge among checked rows. */
  readonly badge: ProvenanceBadge | null;
  /** Oldest capturedAt among checked rows. */
  readonly oldestCapturedAt: string | null;
  /** The source string of the first row that holds the weakest badge. */
  readonly badgeSource: string | null;
}

const STRENGTH: Readonly<Record<ProvenanceBadge, number>> = {
  LIVE_STREAM: 0,
  CACHED_SNAPSHOT: 1,
  HISTORICAL_GHOST: 2,
};

export function summarize(rows: readonly SealRow[]): SealSummary {
  let sealed = 0;
  let cursed = 0;
  let unprotected = 0;
  let unchecked = 0;
  let firstCursedPrefix: string | null = null;
  let badge: ProvenanceBadge | null = null;
  let oldest: string | null = null;
  let badgeSource: string | null = null;

  for (const r of rows) {
    if (r.status !== 'checked' || r.label === undefined) {
      unchecked++;
      continue;
    }
    if (r.label === 'Sealed') sealed++;
    else if (r.label === 'Cursed') {
      cursed++;
      if (firstCursedPrefix === null) firstCursedPrefix = r.pair.prefix;
    } else unprotected++;
    if (r.stamp !== undefined) {
      if (badge === null || STRENGTH[r.stamp.badge] > STRENGTH[badge]) {
        badge = r.stamp.badge;
        badgeSource = r.stamp.source;
      }
      if (oldest === null || Date.parse(r.stamp.capturedAt) < Date.parse(oldest)) oldest = r.stamp.capturedAt;
    }
  }

  const checked = sealed + cursed + unprotected;
  const verdict: SealVerdict = cursed > 0 ? 'cursed' : unprotected > 0 ? 'unprotected' : checked > 0 ? 'clean' : 'none';
  return {
    sealed,
    cursed,
    unprotected,
    unchecked,
    checked,
    coveragePercent: checked === 0 ? null : Math.round((100 * sealed) / checked),
    unprotectedPercent: checked === 0 ? null : Math.round((100 * unprotected) / checked),
    verdict,
    firstCursedPrefix,
    badge,
    oldestCapturedAt: oldest,
    badgeSource,
  };
}
