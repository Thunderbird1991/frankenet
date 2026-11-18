import type { ProvenanceBadge } from '../../adapters';
import { toDataMode } from '../../ui/dataMode';
import type { DataMode } from '../../ui/dataMode';
import { formatRunTime } from './format';
import { rankFor } from './rank';
import type { Rank } from './rank';
import type { FinaleSession } from './session';
import { FINALE_TEXT } from './strings';

export interface AutopsyRow {
  readonly source: string;
  readonly badge: ProvenanceBadge;
  readonly label: DataMode;
  readonly capturedAt: string;
}

export interface AutopsyReport {
  /** `m:ss`. */
  readonly runTime: string;
  /** null prints "not recorded yet". */
  readonly mistakes: { prologue: null; floor1: null; floor2: null; finale: number };
  readonly rank: Rank | null;
  readonly judgeTour: boolean;
  /** Set when the possession came from a recorded capture. */
  readonly possessionNote: string | null;
  readonly rows: readonly AutopsyRow[];
}

/** `rows` are the ledger entries, one to one, in ledger order. Nothing is added. */
export function buildAutopsyReport(i: { session: FinaleSession; nowMs: number; judgeTour: boolean }): AutopsyReport {
  const { session } = i;
  const ms = session.runStartMs === null ? 0 : i.nowMs - session.runStartMs;
  return {
    runTime: formatRunTime(ms),
    mistakes: { prologue: null, floor1: null, floor2: null, finale: session.mistakes },
    rank: rankFor({ mistakes: session.mistakes, seconds: Number.isFinite(ms) ? ms / 1000 : Infinity, judgeTour: i.judgeTour }),
    judgeTour: i.judgeTour,
    possessionNote: session.possession?.origin === 'bundled' ? FINALE_TEXT.autopsy.bundledNote : null,
    rows: session.ledger.entries().map((e) => ({
      source: e.source,
      badge: e.badge,
      label: toDataMode(e.badge),
      capturedAt: e.capturedAt,
    })),
  };
}
