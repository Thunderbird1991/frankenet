// Floor 2 phases. Pure transition table: a request that is not allowed in the current phase changes nothing.
export type Floor2Phase = 'loading' | 'sliding' | 'reading' | 'choosing' | 'solved' | 'lesson' | 'unavailable';

export type PhaseRequest =
  | 'caseReady'
  | 'lessonReady'
  | 'noCase'
  | 'slideDone'
  | 'readDone'
  | 'correctCard'
  | 'retry';

const TABLE: Readonly<Record<Floor2Phase, Partial<Record<PhaseRequest, Floor2Phase>>>> = {
  loading: { caseReady: 'sliding', lessonReady: 'lesson', noCase: 'unavailable' },
  sliding: { slideDone: 'reading' },
  reading: { readDone: 'choosing' },
  choosing: { correctCard: 'solved' },
  solved: {},
  lesson: {},
  unavailable: { retry: 'loading' },
};

/** The next phase, or null when `req` is not allowed in `from`. */
export function nextPhase(from: Floor2Phase, req: PhaseRequest): Floor2Phase | null {
  return TABLE[from][req] ?? null;
}
