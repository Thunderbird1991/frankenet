import type { InvalidCause } from '../../adapters';
import { DataLedger } from './ledger';
import type { Possession } from './possession';

export interface FinaleSession {
  /** First mount, monotonic clock of the engine. */
  runStartMs: number | null;
  /** Cumulative, +1 per wrong try, across retries. */
  mistakes: number;
  /** Starts at 1 on the first mount. */
  attempts: number;
  /** Bad endings recorded. */
  failedAttempts: number;
  possession: Possession | null;
  readonly ledger: DataLedger;
  /** completeGame is called exactly once. */
  completeCalled: boolean;
  /** Not cleared by reset(), so the next bundled pick can differ. */
  lastBundledCause: InvalidCause | null;
  /** New run: everything but lastBundledCause. */
  reset(): void;
}

export function createFinaleSession(): FinaleSession {
  const session: FinaleSession = {
    runStartMs: null,
    mistakes: 0,
    attempts: 1,
    failedAttempts: 0,
    possession: null,
    ledger: new DataLedger(),
    completeCalled: false,
    lastBundledCause: null,
    reset(): void {
      session.runStartMs = null;
      session.mistakes = 0;
      session.attempts = 1;
      session.failedAttempts = 0;
      session.possession = null;
      session.ledger.clear();
      session.completeCalled = false;
    },
  };
  return session;
}
