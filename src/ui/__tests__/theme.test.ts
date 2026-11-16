import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../engine/config';
import { SMEAR_HALF_SECONDS, UI_CONFIG } from '../config';
import { COLORS, FONTS, applyTheme, contrastRatio } from '../theme';

describe('theme', () => {
  it('bone text on a charcoal plate has a contrast of at least 7 to 1', () => {
    expect(contrastRatio(COLORS.bone, COLORS.charcoal)).toBeGreaterThanOrEqual(7);
  });

  it('amber labels on a charcoal plate have a contrast of at least 4.5 to 1', () => {
    expect(contrastRatio(COLORS.amber, COLORS.charcoal)).toBeGreaterThanOrEqual(4.5);
  });

  it('contrast is symmetric, 1 for equal colours and 21 for black on white', () => {
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 9);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrastRatio(COLORS.bone, COLORS.charcoal)).toBe(contrastRatio(COLORS.charcoal, COLORS.bone));
  });

  it('charcoal is the UI neutral from the art-style steering', () => {
    expect(COLORS.charcoal).toBe('#1c1a1f');
  });

  it('has distinct display, body and mono font roles', () => {
    expect(new Set([FONTS.display, FONTS.body, FONTS.mono]).size).toBe(3);
  });

  it('writes every token as a CSS custom property', () => {
    const set = new Map<string, string>();
    applyTheme({ style: { setProperty: (k, v) => void set.set(k, v) } });
    for (const k of ['--fn-charcoal', '--fn-amber', '--fn-bone', '--fn-blood', '--fn-purple', '--fn-font-display', '--fn-font-body', '--fn-font-mono']) {
      expect(set.has(k)).toBe(true);
    }
  });
});

describe('smear config', () => {
  it('total is 0.8 s, made of two equal halves', () => {
    expect(UI_CONFIG.smear.seconds).toBe(0.8);
    expect(SMEAR_HALF_SECONDS * 2).toBeCloseTo(UI_CONFIG.smear.seconds, 12);
  });

  it('keeps the wobble small enough that the edge never moves backwards between steps', () => {
    const A = UI_CONFIG.smear.wobblePercent;
    for (const half of [SMEAR_HALF_SECONDS, UI_CONFIG.smear.reducedMotionHalfSeconds]) {
      const delta = 1 / (CONFIG.stopMotion.fps * half); // progress increment per step
      expect(2 * A).toBeLessThan(delta * (100 + 2 * A));
    }
  });
});
