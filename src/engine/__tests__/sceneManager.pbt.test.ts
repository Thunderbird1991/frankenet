import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { FloorId } from '../../floors/types';
import { ids, makeRig, type Recipe } from './helpers/stubFloors';

const RUNS = { numRuns: 200 };

const recipe: fc.Arbitrary<Recipe> = fc.record({
  geometries: fc.integer({ min: 0, max: 5 }),
  materials: fc.integer({ min: 0, max: 5 }),
  textures: fc.integer({ min: 0, max: 3 }),
  objects: fc.integer({ min: 0, max: 5 }),
  listeners: fc.integer({ min: 0, max: 3 }),
});
const recipes: fc.Arbitrary<Record<FloorId, Recipe>> = fc.record({
  prologue: recipe,
  floor1: recipe,
  floor2: recipe,
  finale: recipe,
});
const sequence = fc.array(fc.constantFrom(...ids), { minLength: 20, maxLength: 40 });

describe('scene manager leaks', () => {
  // Feature: engine-and-greybox, Property 11: Leak-free scene manager
  it('Property 11: after 20+ goTo calls the live counts equal one fresh mount of the final floor', async () => {
    await fc.assert(
      fc.asyncProperty(recipes, sequence, async (rec, seq) => {
        const a = makeRig(rec);
        for (const id of seq) {
          const r = await a.manager.goTo(id);
          expect(r.ok).toBe(true);
        }
        const last = seq[seq.length - 1] as FloorId;

        const fresh = makeRig(rec);
        await fresh.manager.goTo(last);

        expect(a.scene.children.length).toBe(fresh.scene.children.length);
        expect(a.registry.counts()).toEqual(fresh.registry.counts());
        expect(a.target.live).toBe(fresh.target.live);

        // Every resource except those of the still-mounted floor was disposed exactly once.
        const liveCount = fresh.tracker.created;
        let disposed = 0;
        for (const n of a.tracker.disposeCounts.values()) {
          expect(n).toBeLessThanOrEqual(1);
          disposed += n;
        }
        expect(a.tracker.created - disposed).toBe(liveCount);

        // After disposing the final floor, everything was disposed exactly once.
        a.manager.disposeCurrent();
        expect(a.tracker.allDisposedExactlyOnce()).toBe(true);
        expect(a.scene.children.length).toBe(0);
        expect(a.target.live).toBe(0);
        expect(a.registry.counts().colliders).toBe(0);
      }),
      RUNS,
    );
  });

  // Feature: engine-and-greybox, Property 12: Double dispose is harmless
  it('Property 12: a second dispose() does not throw and changes nothing', async () => {
    await fc.assert(
      fc.asyncProperty(recipes, fc.constantFrom(...ids), async (rec, id) => {
        const r = makeRig(rec);
        await r.manager.goTo(id);
        const floor = r.floors[id][0];
        expect(floor).toBeDefined();
        floor?.dispose();
        const afterFirst = {
          children: r.scene.children.length,
          live: r.target.live,
          counts: [...r.tracker.disposeCounts.values()],
        };
        expect(() => floor?.dispose()).not.toThrow();
        expect(r.scene.children.length).toBe(afterFirst.children);
        expect(r.target.live).toBe(afterFirst.live);
        expect([...r.tracker.disposeCounts.values()]).toEqual(afterFirst.counts);
        // The manager's own cleanup afterwards is also harmless.
        expect(() => r.manager.disposeCurrent()).not.toThrow();
        expect(r.tracker.allDisposedExactlyOnce()).toBe(true);
      }),
      RUNS,
    );
  });
});
