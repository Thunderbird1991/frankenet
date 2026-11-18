import type { Possession } from './possession';

export type FinalePhase = 'calm' | 'possession' | 'exorcised' | 'ending' | 'bad-ending' | 'unavailable' | 'autopsy';

const NEXT: Readonly<Record<FinalePhase, readonly FinalePhase[]>> = {
  calm: ['possession', 'unavailable'],
  unavailable: ['calm'],
  possession: ['exorcised', 'bad-ending'],
  exorcised: ['ending'],
  ending: ['autopsy'],
  'bad-ending': ['calm', 'possession'],
  autopsy: [],
};

export function canTransition(from: FinalePhase, to: FinalePhase): boolean {
  const next = Object.prototype.hasOwnProperty.call(NEXT, from) ? NEXT[from] : undefined;
  return next !== undefined && next.includes(to);
}

type PhaseListener = (to: FinalePhase, from: FinalePhase) => void;

/** Owns the phase and nothing else. A rejected request changes nothing. */
export class PhaseMachine {
  private current: FinalePhase;
  private readonly listeners = new Set<PhaseListener>();

  constructor(initial: FinalePhase = 'calm') {
    this.current = initial;
  }

  get phase(): FinalePhase {
    return this.current;
  }

  /** False and no change at all when the transition is not listed. Never throws. */
  request(to: FinalePhase): boolean {
    const from = this.current;
    if (!canTransition(from, to)) return false;
    this.current = to;
    for (const fn of [...this.listeners]) {
      try {
        fn(to, from);
      } catch {
        // a failing listener must not undo the transition or reach the caller
      }
    }
    return true;
  }

  subscribe(fn: PhaseListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export type FinderSettled =
  | { readonly kind: 'possession'; readonly possession: Possession }
  | { readonly kind: 'fallback-unavailable' };

/**
 * Pure. The transition out of calm. `elapsedMs` is now minus the mount time on the injected clock.
 * Null when the phase is not calm, nothing has settled, or the minimum has not passed (a settled result is held).
 */
export function calmExit(
  phase: FinalePhase,
  settled: FinderSettled | null,
  elapsedMs: number,
  minMs: number,
): 'possession' | 'unavailable' | null {
  if (phase !== 'calm' || settled === null) return null;
  if (!(elapsedMs >= minMs)) return null;
  return settled.kind === 'possession' ? 'possession' : 'unavailable';
}
