import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { clampDelta, clampPitch, computeMove, type KeyState, type Move2 } from '../movement';

const RUNS = { numRuns: 200 };

const keys: fc.Arbitrary<KeyState> = fc.record({
  w: fc.boolean(),
  a: fc.boolean(),
  s: fc.boolean(),
  d: fc.boolean(),
});
const yaw = fc.double({ min: -100, max: 100, noNaN: true });
const dt = fc.double({ min: 0, max: CONFIG.player.maxDelta, noNaN: true });

describe('movement', () => {
  // Feature: engine-and-greybox, Property 6: Diagonal normalisation
  it('Property 6: displacement length is 0 or walkSpeed * dt', () => {
    fc.assert(
      fc.property(keys, yaw, dt, (k, y, d) => {
        const out: Move2 = { x: 0, z: 0 };
        computeMove(k, y, d, out);
        const len = Math.hypot(out.x, out.z);
        const forward = (k.w ? 1 : 0) - (k.s ? 1 : 0);
        const strafe = (k.d ? 1 : 0) - (k.a ? 1 : 0);
        if (forward === 0 && strafe === 0) {
          expect(len).toBe(0);
        } else {
          expect(Math.abs(len - CONFIG.player.walkSpeed * d)).toBeLessThan(1e-9);
        }
      }),
      RUNS,
    );
  });
});

describe('frame-rate independence', () => {
  function walk(k: KeyState, y: number, total: number, frames: number): Move2 {
    const pos: Move2 = { x: 0, z: 0 };
    const step: Move2 = { x: 0, z: 0 };
    for (let i = 0; i < frames; i++) {
      computeMove(k, y, total / frames, step);
      pos.x += step.x;
      pos.z += step.z;
    }
    return pos;
  }

  // Feature: engine-and-greybox, Property 7: Frame-rate independence
  it('Property 7: the same duration gives the same position at any valid frame rate', () => {
    const minFrames = (total: number) => Math.ceil(total / CONFIG.player.maxDelta);
    fc.assert(
      fc.property(
        keys,
        yaw,
        fc.double({ min: 0.1, max: 5, noNaN: true }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 300 }),
        (k, y, total, extra1, extra2) => {
          const a = walk(k, y, total, minFrames(total) + extra1);
          const b = walk(k, y, total, minFrames(total) + extra2);
          expect(Math.abs(a.x - b.x)).toBeLessThan(1e-6);
          expect(Math.abs(a.z - b.z)).toBeLessThan(1e-6);
        },
      ),
      RUNS,
    );
  });

  it('Property 7: clampDelta stays within [0, maxDelta]', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.double(), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY)),
        (raw) => {
          const d = clampDelta(raw);
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d).toBeLessThanOrEqual(CONFIG.player.maxDelta);
        },
      ),
      RUNS,
    );
    expect(clampDelta(Number.NaN)).toBe(0);
    expect(clampDelta(-1)).toBe(0);
    expect(clampDelta(60)).toBe(CONFIG.player.maxDelta);
  });
});

describe('pitch clamp', () => {
  const limit = (CONFIG.player.pitchLimitDeg * Math.PI) / 180;

  // Feature: engine-and-greybox, Property 8: Pitch clamp
  it('Property 8: pitch stays within the limit after any sequence of deltas', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -10, max: 10, noNaN: true }), { maxLength: 50 }), (deltas) => {
        let pitch = 0;
        for (const d of deltas) {
          pitch = clampPitch(pitch + d);
          expect(Math.abs(pitch)).toBeLessThanOrEqual(limit + 1e-12);
        }
      }),
      RUNS,
    );
  });

  it('Property 8: a pitch already inside the range is unchanged', () => {
    fc.assert(
      fc.property(fc.double({ min: -limit, max: limit, noNaN: true }), (p) => {
        expect(clampPitch(p)).toBe(p);
      }),
      RUNS,
    );
  });
});
