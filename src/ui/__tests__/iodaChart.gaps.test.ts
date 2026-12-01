import { describe, expect, it } from 'vitest';
import { gaps, segments } from '../possessed/iodaChart';

describe('IODA chart gaps', () => {
  it('finds every run of missing points, including the start and the end', () => {
    expect(gaps([null, null, 4, 5, null, 7, null])).toEqual([
      [0, 1],
      [4, 4],
      [6, 6],
    ]);
  });

  it('has no gap for a full series and one gap for an empty one', () => {
    expect(gaps([1, 2, 3])).toEqual([]);
    expect(gaps([null, null, null])).toEqual([[0, 2]]);
    expect(gaps([])).toEqual([]);
  });

  it('is the exact complement of the line segments: every index is in a segment or in a gap, never both', () => {
    const values = [3, null, null, 8, 9, null, 1, null];
    const inSegment = new Set(segments(values).flat());
    const inGap = new Set(gaps(values).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k)));
    for (let i = 0; i < values.length; i++) expect(inSegment.has(i) !== inGap.has(i)).toBe(true);
  });
});
