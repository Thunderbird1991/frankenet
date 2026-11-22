export type Floor1Phase = 'loading' | 'hall' | 'corridor' | 'done';
export type PhaseRequest = 'resultReady' | 'pickTarget' | 'enterCorridor' | 'leaveCorridor' | 'reachDoor';

const TABLE: Readonly<Record<Floor1Phase, Readonly<Partial<Record<PhaseRequest, Floor1Phase>>>>> = {
  loading: { resultReady: 'hall' },
  hall: { pickTarget: 'loading', enterCorridor: 'corridor' },
  corridor: { leaveCorridor: 'hall', reachDoor: 'done' },
  done: {},
};

/** The next phase, or null when the request is not listed. Never throws. */
export function nextPhase(phase: Floor1Phase, request: PhaseRequest): Floor1Phase | null {
  return TABLE[phase][request] ?? null;
}
