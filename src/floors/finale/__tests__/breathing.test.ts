import { describe, expect, it } from 'vitest';
import { FINALE_CONFIG } from '../config';
import { breathingSpeed } from '../rateMeter';

const { slowUpdatesPerMinute: slow, fastUpdatesPerMinute: fast, maxSpeed } = FINALE_CONFIG.breathing;

describe('breathingSpeed', () => {
  it('is normal speed at or below the slow rate and a little faster at or above the fast rate', () => {
    expect(breathingSpeed(0, slow, fast, maxSpeed)).toBe(1);
    expect(breathingSpeed(slow, slow, fast, maxSpeed)).toBe(1);
    expect(breathingSpeed(fast, slow, fast, maxSpeed)).toBe(maxSpeed);
    expect(breathingSpeed(fast * 10, slow, fast, maxSpeed)).toBe(maxSpeed);
  });

  it('rises in a straight line between, never decreasing', () => {
    let last = 1;
    for (let r = slow; r <= fast; r += 50) {
      const v = breathingSpeed(r, slow, fast, maxSpeed);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(breathingSpeed((slow + fast) / 2, slow, fast, maxSpeed)).toBeCloseTo(1 + (maxSpeed - 1) / 2, 9);
  });

  it('gives normal speed for a bad number or a bad range', () => {
    expect(breathingSpeed(Number.NaN, slow, fast, maxSpeed)).toBe(1);
    expect(breathingSpeed(500, fast, slow, maxSpeed)).toBe(1);
  });
});
