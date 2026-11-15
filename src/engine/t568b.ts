// T568B wiring. Pure module: no DOM, Three.js or network imports.

/** Pin 1 to pin 8, in order. */
export const T568B_ORDER = [
  'white-orange', // pin 1
  'orange', // pin 2
  'white-green', // pin 3
  'blue', // pin 4
  'white-blue', // pin 5
  'green', // pin 6
  'white-brown', // pin 7
  'brown', // pin 8
] as const;

export type WireColor = (typeof T568B_ORDER)[number];

export const T568B_PAIRS = {
  1: { color: 'blue', pins: [4, 5] },
  2: { color: 'orange', pins: [1, 2] },
  3: { color: 'green', pins: [3, 6] },
  4: { color: 'brown', pins: [7, 8] },
} as const;

/** 1000BASE-T uses all four pairs (100BASE-TX uses two). */
export const GIGABIT_1000BASE_T_PAIRS_USED = 4;

export type T568BProblem = 'wrong-length' | 'duplicate' | 'unknown-color';

export interface T568BMismatch {
  readonly pin: number; // 1-based
  readonly expected: WireColor;
  readonly actual: WireColor;
}

export type T568BResult =
  | { readonly valid: true; readonly mismatches: readonly [] }
  | { readonly valid: false; readonly mismatches: readonly T568BMismatch[]; readonly problems: readonly [] }
  | { readonly valid: false; readonly problems: readonly T568BProblem[]; readonly mismatches: readonly [] };

function isWireColor(value: unknown): value is WireColor {
  return typeof value === 'string' && (T568B_ORDER as readonly string[]).includes(value);
}

/**
 * Checks an 8 wire order against T568B. Structural problems (length, duplicates, unknown
 * colors) are all reported together. A real 8 wire permutation gets a mismatch list instead.
 * Never throws.
 */
export function validateT568B(order: readonly string[]): T568BResult {
  if (!Array.isArray(order)) return { valid: false, problems: ['wrong-length'], mismatches: [] };

  const problems: T568BProblem[] = [];
  if (order.length !== T568B_ORDER.length) problems.push('wrong-length');
  if (new Set(order).size !== order.length) problems.push('duplicate');
  if (!order.every(isWireColor)) problems.push('unknown-color');
  if (problems.length > 0) return { valid: false, problems, mismatches: [] };

  const mismatches: T568BMismatch[] = [];
  T568B_ORDER.forEach((expected, i) => {
    const actual = order[i] as WireColor;
    if (actual !== expected) mismatches.push({ pin: i + 1, expected, actual });
  });
  if (mismatches.length === 0) return { valid: true, mismatches: [] };
  return { valid: false, mismatches, problems: [] };
}
