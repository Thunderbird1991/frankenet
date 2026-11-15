import { describe, expect, it } from 'vitest';
import {
  GIGABIT_1000BASE_T_PAIRS_USED,
  T568B_ORDER,
  T568B_PAIRS,
  validateT568B,
} from '../t568b';

const T568A = ['white-green', 'green', 'white-orange', 'blue', 'white-blue', 'orange', 'white-brown', 'brown'];

describe('T568B constants', () => {
  it('lists the pins exactly', () => {
    expect([...T568B_ORDER]).toEqual([
      'white-orange',
      'orange',
      'white-green',
      'blue',
      'white-blue',
      'green',
      'white-brown',
      'brown',
    ]);
  });

  it('defines the four pairs', () => {
    expect(T568B_PAIRS[1]).toEqual({ color: 'blue', pins: [4, 5] });
    expect(T568B_PAIRS[2]).toEqual({ color: 'orange', pins: [1, 2] });
    expect(T568B_PAIRS[3]).toEqual({ color: 'green', pins: [3, 6] });
    expect(T568B_PAIRS[4]).toEqual({ color: 'brown', pins: [7, 8] });
  });

  it('states that 1000BASE-T uses all four pairs', () => {
    expect(GIGABIT_1000BASE_T_PAIRS_USED).toBe(4);
  });
});

describe('validateT568B', () => {
  it('accepts the canonical order', () => {
    expect(validateT568B([...T568B_ORDER])).toEqual({ valid: true, mismatches: [] });
  });

  it('reports T568A as mismatches at pins 1, 2, 3 and 6', () => {
    const r = validateT568B(T568A);
    expect(r.valid).toBe(false);
    expect(r.mismatches.map((m) => m.pin)).toEqual([1, 2, 3, 6]);
    expect(r.mismatches[0]).toEqual({ pin: 1, expected: 'white-orange', actual: 'white-green' });
    expect(r.mismatches[3]).toEqual({ pin: 6, expected: 'green', actual: 'orange' });
  });

  it.each([
    ['empty array', [], ['wrong-length']],
    ['7 items', T568B_ORDER.slice(0, 7), ['wrong-length']],
    ['9 items', [...T568B_ORDER, 'brown'], ['wrong-length', 'duplicate']],
    ['a duplicate', [...T568B_ORDER.slice(0, 7), 'white-orange'], ['duplicate']],
    ['an unknown color', [...T568B_ORDER.slice(0, 7), 'purple'], ['unknown-color']],
  ])('%s', (_name, input, problems) => {
    const r = validateT568B(input as string[]);
    expect(r).toEqual({ valid: false, problems, mismatches: [] });
  });
});
