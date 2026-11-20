import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { judgeT568B, T568B_PINS, type JudgeInput, type StrandId } from '../judge';

const SOLVED: JudgeInput = [1, 2, 3, 4, 5, 6, 7, 8];

describe('T568B judging', () => {
  it('has the exact T568B pin order (requirement 6.1)', () => {
    expect(T568B_PINS).toEqual([
      'White/Orange',
      'Orange',
      'White/Green',
      'Blue',
      'White/Blue',
      'Green',
      'White/Brown',
      'Brown',
    ]);
  });

  it('judges the solved placement correct with no wrong pins', () => {
    expect(judgeT568B(SOLVED)).toEqual({ ok: true, correct: true, wrongPins: [] });
  });

  it('flags exactly the two swapped pins (3 and 6)', () => {
    const swapped: JudgeInput = [1, 2, 6, 4, 5, 3, 7, 8];
    expect(judgeT568B(swapped)).toEqual({ ok: true, correct: false, wrongPins: [3, 6] });
  });

  it('Property 1: correct iff slot n holds strand n, wrongPins is the ascending mismatch list', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray([1, 2, 3, 4, 5, 6, 7, 8] as StrandId[], { minLength: 8, maxLength: 8 }), (perm) => {
        const r = judgeT568B(perm);
        const expected = perm.map((v, i) => (v !== i + 1 ? i + 1 : 0)).filter((n) => n > 0);
        expect(r).toEqual({ ok: true, correct: expected.length === 0, wrongPins: expected });
        expect(judgeT568B(perm)).toEqual(r);
      }),
    );
  });

  it('Property 2: swapping any two pins flags exactly those two', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), fc.integer({ min: 1, max: 8 }), (i, j) => {
        fc.pre(i !== j);
        const p = [...SOLVED] as StrandId[];
        p[i - 1] = j as StrandId;
        p[j - 1] = i as StrandId;
        expect(judgeT568B(p)).toEqual({ ok: true, correct: false, wrongPins: [Math.min(i, j), Math.max(i, j)] });
      }),
    );
  });
});
