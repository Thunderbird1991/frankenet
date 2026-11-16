import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { CONFIG } from '../config';
import { clampPixelRatio, createWebGLRenderer, showWebglMessage } from '../renderer';

const canvas = {} as HTMLCanvasElement;

describe('clampPixelRatio', () => {
  it('never exceeds the configured maximum', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 100, noNaN: true }), (dpr) => {
        const r = clampPixelRatio(dpr);
        expect(r).toBeLessThanOrEqual(CONFIG.renderer.maxPixelRatio);
        expect(r).toBeGreaterThan(0);
        if (dpr <= CONFIG.renderer.maxPixelRatio) expect(r).toBe(dpr);
      }),
      { numRuns: 200 },
    );
  });

  it('falls back to 1 for invalid values', () => {
    expect(clampPixelRatio(Number.NaN)).toBe(1);
    expect(clampPixelRatio(0)).toBe(1);
    expect(clampPixelRatio(-2)).toBe(1);
  });
});

describe('createWebGLRenderer failure path', () => {
  it('returns null and shows the message when the factory throws', () => {
    const show = vi.fn();
    const result = createWebGLRenderer(
      canvas,
      () => {
        throw new Error('no webgl');
      },
      show,
    );
    expect(result).toBeNull();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('does not throw even when showing the message throws', () => {
    expect(() =>
      createWebGLRenderer(
        canvas,
        () => {
          throw new Error('no webgl');
        },
        () => {
          throw new Error('no dom');
        },
      ),
    ).not.toThrow();
  });

  it('showWebglMessage is safe without a document', () => {
    expect(() => showWebglMessage(undefined)).not.toThrow();
  });
});
