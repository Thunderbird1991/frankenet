import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../../engine/config';
import { getStopMotionTime } from '../../engine/stopMotion';
import { SMEAR_HALF_SECONDS, UI_CONFIG } from '../config';
import { coveredArea, smearFrame, smearPolygon, smearRimPolygon, toClipPath, type Phase } from '../smear';

const RUNS = { numRuns: 200 };
const FPS = CONFIG.stopMotion.fps;
const HALVES = [SMEAR_HALF_SECONDS, UI_CONFIG.smear.reducedMotionHalfSeconds] as const;
const PHASES: readonly Phase[] = ['cover', 'reveal'];

/** The frames a half goes through: one per 1/12 s, then the final frame at the end. */
function framesOf(half: number): Array<{ step: number; progress: number }> {
  const out: Array<{ step: number; progress: number }> = [];
  for (let k = 0; k / FPS < half; k++) out.push(smearFrame(k / FPS, half));
  out.push(smearFrame(half, half));
  return out;
}

describe('smear frames', () => {
  // Feature: ui-kit-and-title, Property 1: Smear progress is stepped, monotonic and complete
  it('Property 1: progress never decreases, starts at 0 and is 1 from the end of the half on', () => {
    for (const half of HALVES) {
      fc.assert(
        fc.property(fc.array(fc.double({ min: 0, max: half * 1.5, noNaN: true }), { maxLength: 40 }), (times) => {
          const sorted = [...times].sort((a, b) => a - b);
          let last = 0;
          for (const t of sorted) {
            const f = smearFrame(t, half);
            expect(f.progress).toBeGreaterThanOrEqual(last);
            expect(f.progress).toBeGreaterThanOrEqual(0);
            expect(f.progress).toBeLessThanOrEqual(1);
            last = f.progress;
            if (t >= half) expect(f.progress).toBe(1);
            else expect(f.progress).toBeCloseTo(getStopMotionTime(t) / half, 12);
          }
          expect(smearFrame(0, half).progress).toBe(0);
          expect(smearFrame(half, half).progress).toBe(1);
        }),
        RUNS,
      );
    }
  });

  it('Property 1: a half has at most ceil(half * fps) + 1 distinct progress values', () => {
    for (const half of HALVES) {
      fc.assert(
        fc.property(fc.array(fc.double({ min: 0, max: half * 1.3, noNaN: true }), { minLength: 1, maxLength: 200 }), (times) => {
          const values = new Set(times.map((t) => smearFrame(t, half).progress));
          expect(values.size).toBeLessThanOrEqual(Math.ceil(half * FPS) + 1);
        }),
        RUNS,
      );
    }
  });

  it('Property 1: negative and NaN time give progress 0', () => {
    for (const t of [-1, -0.0001, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(smearFrame(t, SMEAR_HALF_SECONDS)).toEqual({ step: 0, progress: 0 });
    }
  });

  it('the total is 0.8 s at 12 FPS, so the cover half has 5 steps below 1 and then the end frame', () => {
    expect(UI_CONFIG.smear.seconds).toBe(0.8);
    expect(FPS).toBe(12);
    const f = framesOf(SMEAR_HALF_SECONDS);
    expect(f.length).toBe(Math.ceil(SMEAR_HALF_SECONDS * FPS) + 1);
    expect(f.at(-1)?.progress).toBe(1);
  });

  it('the step number counts 1/12 s steps', () => {
    expect(smearFrame(0.0, 1).step).toBe(0);
    expect(smearFrame(1 / FPS, 1).step).toBe(1);
    expect(smearFrame(3 / FPS + 0.001, 1).step).toBe(3);
  });
});

describe('smear polygon', () => {
  const cfg = fc.integer({ min: 0, max: 0xffffffff }).map((seed) => ({ ...UI_CONFIG.smear, seed }));

  // Feature: ui-kit-and-title, Property 2: Smear polygon is valid, deterministic and covers correctly
  it('Property 2: every point lies inside the viewport and the result is identical on a second call', () => {
    fc.assert(
      fc.property(cfg, fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 0, max: 1000 }), fc.constantFrom(...PHASES), (c, p, step, phase) => {
        for (const poly of [smearPolygon(p, step, phase, c), smearRimPolygon(p, step, phase, c)]) {
          expect(poly.length).toBe(c.rows + 1 + 2);
          for (const [x, y] of poly) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(100);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(100);
          }
        }
        expect(smearPolygon(p, step, phase, c)).toEqual(smearPolygon(p, step, phase, c));
      }),
      RUNS,
    );
  });

  it('Property 2: the covered area is empty at the start of a cover and full at its end, and the reverse for a reveal', () => {
    fc.assert(
      fc.property(cfg, fc.integer({ min: 0, max: 1000 }), (c, step) => {
        expect(coveredArea(smearPolygon(0, step, 'cover', c))).toBeCloseTo(0, 9);
        expect(coveredArea(smearPolygon(1, step, 'cover', c))).toBeCloseTo(1, 9);
        expect(coveredArea(smearPolygon(0, step, 'reveal', c))).toBeCloseTo(1, 9);
        expect(coveredArea(smearPolygon(1, step, 'reveal', c))).toBeCloseTo(0, 9);
      }),
      RUNS,
    );
  });

  it('Property 2: from one step to the next, a cover never loses area and a reveal never gains area', () => {
    for (const half of HALVES) {
      const frames = framesOf(half);
      fc.assert(
        fc.property(cfg, (c) => {
          for (let i = 1; i < frames.length; i++) {
            const a = frames[i - 1]!;
            const b = frames[i]!;
            expect(coveredArea(smearPolygon(b.progress, b.step, 'cover', c))).toBeGreaterThanOrEqual(coveredArea(smearPolygon(a.progress, a.step, 'cover', c)) - 1e-12);
            expect(coveredArea(smearPolygon(b.progress, b.step, 'reveal', c))).toBeLessThanOrEqual(coveredArea(smearPolygon(a.progress, a.step, 'reveal', c)) + 1e-12);
          }
        }),
        RUNS,
      );
    }
  });

  it('Property 2: the rim reaches at least as far as the clay', () => {
    fc.assert(
      fc.property(cfg, fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 0, max: 100 }), fc.constantFrom(...PHASES), (c, p, step, phase) => {
        expect(coveredArea(smearRimPolygon(p, step, phase, c))).toBeGreaterThanOrEqual(coveredArea(smearPolygon(p, step, phase, c)) - 1e-12);
      }),
      RUNS,
    );
  });

  it('Property 2: the edge changes shape from step to step (stop-motion boil) at the same progress', () => {
    const shapes = new Set<string>();
    for (let step = 0; step < 12; step++) shapes.add(toClipPath(smearPolygon(0.5, step, 'cover')));
    expect(shapes.size).toBeGreaterThan(1);
  });

  it('Property 2: out-of-range progress is clamped and never gives a point outside the viewport', () => {
    for (const p of [-5, 5, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const [x, y] of smearPolygon(p, 3, 'cover')) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
    }
  });

  it('formats a CSS clip-path polygon in percent', () => {
    const css = toClipPath(smearPolygon(0.5, 2, 'cover'));
    expect(css).toMatch(/^polygon\((-?\d+(\.\d+)?% -?\d+(\.\d+)?%(, )?)+\)$/);
    expect(toClipPath([[0, 0], [100, 0], [100, 100]])).toBe('polygon(0% 0%, 100% 0%, 100% 100%)');
  });
});
