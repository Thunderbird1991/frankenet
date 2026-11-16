import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { resolveMove, type Aabb, type Circle } from '../collision';
import { clampDelta, computeMove, type KeyState, type Move2 } from '../movement';

const RUNS = { numRuns: 200 };
const R = CONFIG.player.radius;
const TOL = 1e-9;
const MAX_STEP = CONFIG.player.walkSpeed * CONFIG.player.maxDelta;

/** Boxes in a 20 m square, including walls thinner than one frame step. */
const box: fc.Arbitrary<Aabb> = fc
  .record({
    x: fc.double({ min: -10, max: 10, noNaN: true }),
    z: fc.double({ min: -10, max: 10, noNaN: true }),
    w: fc.double({ min: 0.001, max: 4, noNaN: true }),
    d: fc.double({ min: 0.001, max: 4, noNaN: true }),
  })
  .map(({ x, z, w, d }) => ({ minX: x, maxX: x + w, minZ: z, maxZ: z + d }));

const boxes = fc.array(box, { minLength: 1, maxLength: 8 });

function strictlyInside(p: Circle, b: Aabb): boolean {
  return (
    p.x > b.minX - R + TOL &&
    p.x < b.maxX + R - TOL &&
    p.z > b.minZ - R + TOL &&
    p.z < b.maxZ + R - TOL
  );
}

function outsideAll(p: Circle, list: readonly Aabb[]): boolean {
  return !list.some((b) => strictlyInside(p, b));
}

/** Start positions that are outside every expanded box. */
const validStart = (list: readonly Aabb[]) =>
  fc
    .record({
      x: fc.double({ min: -12, max: 12, noNaN: true }),
      z: fc.double({ min: -12, max: 12, noNaN: true }),
    })
    .filter((p) => outsideAll(p, list));

const stepVec = fc
  .record({
    angle: fc.double({ min: 0, max: Math.PI * 2, noNaN: true }),
    len: fc.double({ min: 0, max: MAX_STEP, noNaN: true }),
  })
  .map(({ angle, len }) => ({ dx: Math.cos(angle) * len, dz: Math.sin(angle) * len }));

describe('collision', () => {
  // Feature: engine-and-greybox, Property 5: No tunnelling
  it('Property 5: the circle stays outside every box after every step', () => {
    fc.assert(
      fc.property(
        boxes.chain((list) =>
          fc.tuple(
            fc.constant(list),
            validStart(list),
            fc.array(stepVec, { minLength: 1, maxLength: 60 }),
          ),
        ),
        ([list, start, steps]) => {
          const pos: Circle = { x: start.x, z: start.z };
          for (const s of steps) {
            const before = { x: pos.x, z: pos.z };
            resolveMove(pos, s.dx, s.dz, list, R, pos);
            expect(outsideAll(pos, list)).toBe(true);
            expect(Math.hypot(pos.x - before.x, pos.z - before.z)).toBeLessThanOrEqual(
              Math.hypot(s.dx, s.dz) + TOL,
            );
          }
        },
      ),
      RUNS,
    );
  });

  it('Property 5: an oversized single-axis move stops at the face and never crosses', () => {
    fc.assert(
      fc.property(
        box,
        fc.double({ min: 0.5, max: 20, noNaN: true }),
        (b, dist) => {
          const z = (b.minZ + b.maxZ) / 2;
          const x = b.minX - R - 0.1;
          const out: Circle = { x: 0, z: 0 };
          resolveMove({ x, z }, dist, 0, [b], R, out);
          expect(out.x).toBeLessThanOrEqual(b.minX - R + TOL);
          const outL: Circle = { x: 0, z: 0 };
          resolveMove({ x: b.maxX + R + 0.1, z }, -dist, 0, [b], R, outL);
          expect(outL.x).toBeGreaterThanOrEqual(b.maxX + R - TOL);
        },
      ),
      RUNS,
    );
  });

  it('slides along a wall: a diagonal move keeps the parallel component', () => {
    const wall: Aabb = { minX: 1, maxX: 1.05, minZ: -5, maxZ: 5 };
    const out: Circle = { x: 0, z: 0 };
    resolveMove({ x: 0, z: 0 }, 1, 0.5, [wall], R, out);
    expect(out.x).toBeCloseTo(wall.minX - R, 9);
    expect(out.z).toBeCloseTo(0.5, 9);
  });

  it('depenetrates a start inside a collider', () => {
    const b: Aabb = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
    const out: Circle = { x: 0, z: 0 };
    resolveMove({ x: 0.9, z: 0 }, 0, 0, [b], R, out);
    expect(strictlyInside(out, b)).toBe(false);
  });
});

describe('stalled frames', () => {
  const keys: fc.Arbitrary<KeyState> = fc.record({
    w: fc.boolean(),
    a: fc.boolean(),
    s: fc.boolean(),
    d: fc.boolean(),
  });
  const rawDelta = fc.oneof(
    fc.constantFrom(1, 60),
    fc.double({ min: 0, max: 100, noNaN: true }),
  );

  // Feature: engine-and-greybox, Property 21: Stalled frame never tunnels
  it('Property 21: a huge raw delta moves the player at most one clamped step and never into a box', () => {
    fc.assert(
      fc.property(
        boxes.chain((list) => fc.tuple(fc.constant(list), validStart(list))),
        keys,
        fc.double({ min: -10, max: 10, noNaN: true }),
        rawDelta,
        ([list, start], k, yaw, dtRaw) => {
          const move: Move2 = { x: 0, z: 0 };
          const pos: Circle = { x: start.x, z: start.z };
          computeMove(k, yaw, clampDelta(dtRaw), move);
          resolveMove(pos, move.x, move.z, list, R, pos);
          expect(outsideAll(pos, list)).toBe(true);
          expect(Math.hypot(pos.x - start.x, pos.z - start.z)).toBeLessThanOrEqual(MAX_STEP + TOL);
        },
      ),
      RUNS,
    );
  });
});
