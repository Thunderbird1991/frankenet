import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { StorageLike } from '../../engine/sensitivity';
import { SETTINGS_KEYS, SettingsStore, lightFlashMode, parseBool } from '../settings';

const RUNS = { numRuns: 200 };

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
};

const stored = fc.option(fc.oneof(fc.constantFrom('true', 'false'), fc.string()), { nil: undefined });

describe('boolean settings', () => {
  // Feature: ui-kit-and-title, Property 6: Boolean settings
  it('Property 6: parseBool accepts only the strings true and false', () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const r = parseBool(raw);
        if (raw === 'true') expect(r).toBe(true);
        else if (raw === 'false') expect(r).toBe(false);
        else expect(r).toBeNull();
      }),
      RUNS,
    );
  });

  it('Property 6: stored values win when valid, otherwise the defaults apply', () => {
    fc.assert(
      fc.property(stored, stored, fc.boolean(), (subs, flash, reduced) => {
        const init: Record<string, string> = {};
        if (subs !== undefined) init[SETTINGS_KEYS.subtitles] = subs;
        if (flash !== undefined) init[SETTINGS_KEYS.reduceFlashing] = flash;
        const s = new SettingsStore(fakeStorage(init), reduced).get();
        expect(s.subtitles).toBe(parseBool(subs) ?? true);
        expect(s.reduceFlashing).toBe(parseBool(flash) ?? reduced);
      }),
      RUNS,
    );
  });

  it('Property 6: the last set values survive in a new store over the same storage', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ subtitles: fc.option(fc.boolean(), { nil: undefined }), reduceFlashing: fc.option(fc.boolean(), { nil: undefined }) }), { maxLength: 10 }),
        fc.boolean(),
        (patches, reduced) => {
          const storage = fakeStorage();
          const a = new SettingsStore(storage, reduced);
          const expected = { ...a.get() };
          for (const p of patches) {
            const patch: Record<string, boolean> = {};
            if (p.subtitles !== undefined) {
              patch.subtitles = p.subtitles;
              expected.subtitles = p.subtitles;
            }
            if (p.reduceFlashing !== undefined) {
              patch.reduceFlashing = p.reduceFlashing;
              expected.reduceFlashing = p.reduceFlashing;
            }
            a.set(patch);
          }
          expect(a.get()).toEqual(expected);
          // A value is only stored once it was set, otherwise the default applies again.
          const b = new SettingsStore(storage, reduced).get();
          const wasSet = (k: 'subtitles' | 'reduceFlashing') => patches.some((p) => p[k] !== undefined);
          if (wasSet('subtitles')) expect(b.subtitles).toBe(expected.subtitles);
          if (wasSet('reduceFlashing')) expect(b.reduceFlashing).toBe(expected.reduceFlashing);
        },
      ),
      RUNS,
    );
  });

  it('Property 6: throwing or missing storage never throws and keeps the last accepted values', () => {
    for (const storage of [throwing, null]) {
      fc.assert(
        fc.property(fc.array(fc.record({ subtitles: fc.boolean(), reduceFlashing: fc.boolean() }), { maxLength: 8 }), fc.boolean(), (patches, reduced) => {
          const s = new SettingsStore(storage, reduced);
          expect(s.get()).toEqual({ subtitles: true, reduceFlashing: reduced });
          let last = s.get();
          for (const p of patches) {
            expect(() => s.set(p)).not.toThrow();
            last = p;
            expect(s.get()).toEqual(last);
          }
        }),
        RUNS,
      );
    }
  });

  it('Property 6: lightFlashMode is pulse exactly when reduceFlashing is on', () => {
    fc.assert(
      fc.property(fc.boolean(), (reduceFlashing) => {
        expect(lightFlashMode({ reduceFlashing })).toBe(reduceFlashing ? 'pulse' : 'strobe');
      }),
      RUNS,
    );
  });

  it('subtitles default ON, reduce flashing follows reduced motion, and the keys are the documented ones', () => {
    expect(new SettingsStore(null, false).get()).toEqual({ subtitles: true, reduceFlashing: false });
    expect(new SettingsStore(null, true).get().reduceFlashing).toBe(true);
    expect(SETTINGS_KEYS.subtitles).toBe('frankenet.settings.subtitles');
    expect(SETTINGS_KEYS.reduceFlashing).toBe('frankenet.settings.reduceFlashing');
  });

  it('notifies subscribers once per real change and stops after unsubscribe', () => {
    const s = new SettingsStore(null, false);
    const fn = vi.fn();
    const off = s.subscribe(fn);
    s.set({ subtitles: false });
    s.set({ subtitles: false }); // no change
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith({ subtitles: false, reduceFlashing: false });
    off();
    s.set({ subtitles: true });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('writes the strings true and false to storage', () => {
    const storage = fakeStorage();
    new SettingsStore(storage, false).set({ subtitles: false, reduceFlashing: true });
    expect(storage.data.get(SETTINGS_KEYS.subtitles)).toBe('false');
    expect(storage.data.get(SETTINGS_KEYS.reduceFlashing)).toBe('true');
  });
});
