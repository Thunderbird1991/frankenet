import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { parseSensitivity, SensitivityStore, type StorageLike } from '../sensitivity';

const RUNS = { numRuns: 200 };
const { min, max, default: def, storageKey } = CONFIG.sensitivity;
const inRange = fc.double({ min, max, noNaN: true });

describe('sensitivity parsing', () => {
  // Feature: engine-and-greybox, Property 13: Sensitivity parsing
  it('Property 13: any input yields a finite number inside the range', () => {
    const anything = fc.oneof(
      fc.double(),
      fc.string(),
      fc.constant(null),
      fc.constant(undefined),
      fc.object(),
      fc.boolean(),
    );
    fc.assert(
      fc.property(anything, (raw) => {
        const v = parseSensitivity(raw);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(min);
        expect(v).toBeLessThanOrEqual(max);
      }),
      RUNS,
    );
  });

  it('Property 13: in-range numbers and numeric strings are returned unchanged', () => {
    fc.assert(
      fc.property(inRange, (n) => {
        expect(parseSensitivity(n)).toBe(n);
        expect(parseSensitivity(String(n))).toBe(n);
      }),
      RUNS,
    );
  });

  it('Property 13: out-of-range or non-numeric input returns the default', () => {
    const outOfRange = fc.oneof(
      fc.double({ min: max, max: 1e9, noNaN: true }).filter((n) => n > max),
      fc.double({ min: -1e9, max: min, noNaN: true }).filter((n) => n < min),
      fc.constant(Number.NaN),
      fc.constant(Number.POSITIVE_INFINITY),
      fc.constant(Number.NEGATIVE_INFINITY),
      fc.constant('abc'),
      fc.constant(''),
      fc.constant(null),
      fc.constant(undefined),
      fc.constant({}),
    );
    fc.assert(
      fc.property(outOfRange, (raw) => {
        expect(parseSensitivity(raw)).toBe(def);
      }),
      RUNS,
    );
  });
});

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('sensitivity store', () => {
  // Feature: engine-and-greybox, Property 14: Sensitivity persistence round trip
  it('Property 14: a value set on one store is read by a new store over the same storage', () => {
    fc.assert(
      fc.property(inRange, (v) => {
        const storage = fakeStorage();
        new SensitivityStore(storage).set(v);
        expect(new SensitivityStore(storage).value).toBe(v);
        expect(storage.data.get(storageKey)).toBe(String(v));
      }),
      RUNS,
    );
  });

  it('Property 14: throwing storage never throws and keeps the last accepted value', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    fc.assert(
      fc.property(fc.array(fc.oneof(inRange, fc.constant(Number.NaN)), { maxLength: 10 }), (values) => {
        const store = new SensitivityStore(throwing);
        expect(store.value).toBe(def);
        let expected: number = def;
        for (const v of values) {
          expect(() => store.set(v)).not.toThrow();
          if (!Number.isNaN(v)) expected = v;
          expect(store.value).toBe(expected);
        }
      }),
      RUNS,
    );
  });

  it('works with null storage and clamps out-of-range set()', () => {
    const store = new SensitivityStore(null);
    expect(store.value).toBe(def);
    store.set(1000);
    expect(store.value).toBe(max);
    store.set(-5);
    expect(store.value).toBe(min);
  });

  it('treats junk in storage as missing', () => {
    const storage = fakeStorage();
    storage.data.set(storageKey, 'junk');
    expect(new SensitivityStore(storage).value).toBe(def);
  });
});
