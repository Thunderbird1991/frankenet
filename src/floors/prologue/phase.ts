export type ProloguePhase = 'walking' | 'board' | 'crimping' | 'failed' | 'solved';

/** The seven transitions of requirement 1.1. */
const NEXT: Readonly<Record<ProloguePhase, readonly ProloguePhase[]>> = {
  walking: ['board'],
  board: ['walking', 'crimping'],
  crimping: ['board', 'failed', 'solved'],
  failed: ['board'],
  solved: [],
};

export function canTransition(from: ProloguePhase, to: ProloguePhase): boolean {
  return NEXT[from].includes(to);
}

export class PhaseMachine {
  private current: ProloguePhase = 'walking';

  get phase(): ProloguePhase {
    return this.current;
  }

  /** False and no change when the transition is not listed. Never throws. */
  request(to: ProloguePhase): boolean {
    if (!canTransition(this.current, to)) return false;
    this.current = to;
    return true;
  }
}
