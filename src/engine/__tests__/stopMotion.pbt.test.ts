import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { getStopMotionTime, StopMotionClock } from '../stopMotion';

const RUNS = { numRuns: 200 };
const step = 1 / CONFIG.stopMotion.fps;
const TOL = 1e-9;
// Realistic session times: up to about 100 days of seconds.
const nowSeconds = fc.double({ min: 0, max: 1e7, noNaN: true });

describe('stop motion', () => {
  // Feature: engine-and-greybox, Property 1: Stop-motion step bound
  it('Property 1: result is within one step below nowSeconds', () => {
    fc.assert(
      fc.property(nowSeconds, (t) => {
        const r = getStopMotionTime(t);
        expect(r).toBeLessThanOrEqual(t + TOL);
        expect(r).toBeGreaterThan(t - step - TOL);
      }),
      RUNS,
    );
  });
});

describe('stop motion idempotence', () => {
  // Feature: engine-and-greybox, Property 2: Stop-motion idempotence
  it('Property 2: applying the function to its own result changes nothing', () => {
    fc.assert(
      fc.property(nowSeconds, (t) => {
        const once = getStopMotionTime(t);
        expect(getStopMotionTime(once)).toBe(once);
      }),
      RUNS,
    );
  });
});

describe('stop motion monotonic', () => {
  // Feature: engine-and-greybox, Property 3: Stop-motion monotonic
  it('Property 3: a later time never gives an earlier result', () => {
    fc.assert(
      fc.property(nowSeconds, nowSeconds, (x, y) => {
        const a = Math.min(x, y);
        const b = Math.max(x, y);
        expect(getStopMotionTime(a)).toBeLessThanOrEqual(getStopMotionTime(b));
      }),
      RUNS,
    );
  });
});

describe('stop motion invalid input', () => {
  const invalid = fc.oneof(
    fc.constant(Number.NaN),
    fc.constant(Number.POSITIVE_INFINITY),
    fc.constant(Number.NEGATIVE_INFINITY),
    fc.double({ max: -Number.MIN_VALUE, noNaN: true }),
  );

  // Feature: engine-and-greybox, Property 4: Stop-motion invalid input
  it('Property 4: NaN, negatives and infinities return 0 and never throw', () => {
    fc.assert(
      fc.property(invalid, (t) => {
        expect(() => getStopMotionTime(t)).not.toThrow();
        expect(getStopMotionTime(t)).toBe(0);
      }),
      RUNS,
    );
  });

  it('StopMotionClock.tick steps the supplied wall time', () => {
    const clock = new StopMotionClock();
    clock.tick(1000);
    expect(clock.time).toBe(getStopMotionTime(1));
    clock.tick(1000 + 500 / CONFIG.stopMotion.fps);
    expect(clock.time).toBe(getStopMotionTime(1));
    clock.tick(Number.NaN);
    expect(clock.time).toBe(0);
  });
});
