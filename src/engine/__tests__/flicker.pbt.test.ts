import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { flickerFactor, tickOf } from '../flicker';
import { getStopMotionTime } from '../stopMotion';
import { selectCandleLights } from '../lightSelection';
import type { Vec3 } from '../../floors/types';

const RUNS = { numRuns: 200 };

describe('flicker range', () => {
  // Feature: engine-and-greybox, Property 9: Flicker range
  it('Property 9: factor stays inside the configured range', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 0, max: 1000 }), (tick, idx) => {
        const f = flickerFactor(tick, idx);
        expect(f).toBeGreaterThanOrEqual(CONFIG.flicker.min);
        expect(f).toBeLessThanOrEqual(CONFIG.flicker.max);
      }),
      RUNS,
    );
  });

  it('the configured range sits within 0.8 to 1.2 (requirement, decision D3)', () => {
    expect(CONFIG.flicker.min).toBeGreaterThanOrEqual(0.8);
    expect(CONFIG.flicker.max).toBeLessThanOrEqual(1.2);
    expect(CONFIG.flicker.min).toBeLessThan(CONFIG.flicker.max);
  });
});

describe('flicker stepping', () => {
  const stepLen = 1 / CONFIG.stopMotion.fps;

  // Feature: engine-and-greybox, Property 10: Flicker steps at the stop-motion rate and is deterministic
  it('Property 10: times inside one stop-motion step give the same factor', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 50 }),
        fc.double({ min: 0, max: 0.9, noNaN: true }),
        fc.double({ min: 0, max: 0.9, noNaN: true }),
        (k, idx, a, b) => {
          const t1 = (k + a) * stepLen;
          const t2 = (k + b) * stepLen;
          const tick1 = tickOf(getStopMotionTime(t1));
          const tick2 = tickOf(getStopMotionTime(t2));
          expect(tick1).toBe(tick2);
          expect(flickerFactor(tick1, idx)).toBe(flickerFactor(tick2, idx));
        },
      ),
      RUNS,
    );
  });

  it('Property 10: the same arguments always give the same value', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 0, max: 50 }), (tick, idx) => {
        expect(flickerFactor(tick, idx)).toBe(flickerFactor(tick, idx));
      }),
      RUNS,
    );
  });
});

describe('candle light selection', () => {
  const vec: fc.Arbitrary<Vec3> = fc.tuple(
    fc.double({ min: -20, max: 20, noNaN: true }),
    fc.double({ min: 0, max: 4, noNaN: true }),
    fc.double({ min: -20, max: 20, noNaN: true }),
  );
  const dist = (a: Vec3, b: Vec3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  // Feature: engine-and-greybox, Property 19: Nearest candles get the real lights
  it('Property 19: the nearest candles are lit and every candle appears exactly once', () => {
    const max = CONFIG.lighting.maxPointLights;
    fc.assert(
      fc.property(fc.array(vec, { maxLength: 30 }), vec, (candles, spawn) => {
        const { lit, emissiveOnly } = selectCandleLights(candles, spawn, max);
        expect(lit.length).toBe(Math.min(candles.length, max));
        expect(lit.some((i) => emissiveOnly.includes(i))).toBe(false);
        expect([...lit, ...emissiveOnly].sort((a, b) => a - b)).toEqual(candles.map((_, i) => i));
        for (const e of emissiveOnly) {
          for (const l of lit) {
            expect(dist(candles[e] as Vec3, spawn)).toBeGreaterThanOrEqual(dist(candles[l] as Vec3, spawn));
          }
        }
      }),
      RUNS,
    );
  });
});
