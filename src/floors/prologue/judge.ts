// T568B judging. Pure module: no DOM, no clock, no randomness, no Three.js.

/** The T568B pin of a strand: 1 White/Orange ... 8 Brown. */
export type StrandId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const STRAND_IDS: readonly StrandId[] = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8] as const);

/** T568B pin order. Index 0 is pin 1. The one place that states the order and the display spelling. */
export const T568B_PINS: readonly string[] = Object.freeze([
  'White/Orange',
  'Orange',
  'White/Green',
  'Blue',
  'White/Blue',
  'Green',
  'White/Brown',
  'Brown',
]);

/** The four pairs of 1000BASE-T, which uses all four. Orange 1+2, blue 4+5, green 3+6, brown 7+8. */
export const T568B_PAIRS = Object.freeze({
  orange: [1, 2],
  blue: [4, 5],
  green: [3, 6],
  brown: [7, 8],
} as const);

/** A full placement is 8 entries, entry n-1 is the Strand_Id in Slot n. */
export type JudgeInput = ReadonlyArray<StrandId | null>;

export type JudgeResult =
  | { readonly ok: true; readonly correct: boolean; readonly wrongPins: readonly number[] }
  | { readonly ok: false; readonly error: 'incomplete' | 'duplicate' };

function isStrandId(v: unknown): v is StrandId {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 8;
}

/** Slot n holds Strand n for every n means correct. `wrongPins` lists the other slots, ascending. */
export function judgeT568B(placement: JudgeInput): JudgeResult {
  if (!Array.isArray(placement) || placement.length !== 8 || !placement.every(isStrandId)) {
    return { ok: false, error: 'incomplete' };
  }
  if (new Set(placement).size !== 8) return { ok: false, error: 'duplicate' };
  const wrongPins: number[] = [];
  for (let n = 1; n <= 8; n++) {
    if (placement[n - 1] !== n) wrongPins.push(n);
  }
  return { ok: true, correct: wrongPins.length === 0, wrongPins };
}
