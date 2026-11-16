import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, type EngineOptions } from '../engine';
import type { Fader } from '../fader';
import { SensitivityStore } from '../sensitivity';
import { safeLocalStorage } from '../storage';
import { CountingTarget, ResourceTracker, stubFloor } from './helpers/stubFloors';

const canvas = {} as HTMLCanvasElement; // node has no WebGL, so the engine runs without a renderer

const recipe = { geometries: 1, materials: 1, textures: 0, objects: 1, listeners: 0 };

function floors() {
  const tracker = new ResourceTracker();
  const target = new CountingTarget();
  return {
    floor1: () => stubFloor('floor1', recipe, tracker, target),
    floor2: () => stubFloor('floor2', recipe, tracker, target),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  // Remove anything the tests defined on globalThis.
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('EngineOptions', () => {
  it('type-checks with and without the new optional fields', () => {
    const base: EngineOptions = { canvas, floors: {} };
    const full: EngineOptions = {
      canvas,
      floors: {},
      sensitivity: new SensitivityStore(null),
      fader: { fadeOut: async () => {}, fadeIn: async () => {} },
      onWebglUnavailable: () => {},
    };
    expect(base.sensitivity).toBeUndefined();
    expect(full.sensitivity).toBeDefined();
  });

  it('calls onWebglUnavailable instead of writing the built-in message when WebGL cannot be created', () => {
    const cb = vi.fn();
    const engine = new Engine({ canvas, floors: {}, onWebglUnavailable: cb });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(engine.renderer).toBeNull();
    engine.dispose();
  });

  it('without the option, a missing WebGL context still does not throw', () => {
    expect(() => new Engine({ canvas, floors: {} }).dispose()).not.toThrow();
  });

  it('start returns null without a renderer, so the host can report the failure', async () => {
    const engine = new Engine({ canvas, floors: floors(), onWebglUnavailable: () => {} });
    await expect(engine.start('floor1')).resolves.toBeNull();
    engine.dispose();
  });

  it('uses the given Fader for floor transitions, in cover then reveal order', async () => {
    const log: string[] = [];
    const fader: Fader = {
      fadeOut: async (s) => void log.push(`out:${s}`),
      fadeIn: async (s) => void log.push(`in:${s}`),
    };
    const engine = new Engine({ canvas, floors: floors(), fader, onWebglUnavailable: () => {} });
    expect((await engine.goTo('floor1')).ok).toBe(true);
    const result = await engine.sceneManager.startExitTransition();
    expect(result?.ok).toBe(true);
    expect(engine.sceneManager.current).toBe('floor2');
    expect(log.map((l) => l.split(':')[0])).toEqual(['out', 'in']);
    engine.dispose();
  });
});

describe('safeLocalStorage', () => {
  it('returns null when localStorage does not exist', () => {
    expect(safeLocalStorage()).toBeNull();
  });

  it('returns null when reading localStorage throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    expect(safeLocalStorage()).toBeNull();
  });

  it('returns the storage when it works', () => {
    const fake = { getItem: () => null, setItem: () => {} };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fake });
    expect(safeLocalStorage()).toBe(fake);
  });
});
