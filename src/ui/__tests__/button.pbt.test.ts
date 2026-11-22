import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { INITIAL_BUTTON, reduceButton, visualOf, type ButtonEvent, type ButtonState } from '../button';

const RUNS = { numRuns: 200 };

const keys = fc.constantFrom('Enter', ' ', 'a', 'Tab', 'Escape', 'ArrowDown');
const event: fc.Arbitrary<ButtonEvent> = fc.oneof(
  fc.constant<ButtonEvent>({ type: 'pointerenter' }),
  fc.constant<ButtonEvent>({ type: 'pointerleave' }),
  fc.constant<ButtonEvent>({ type: 'pointerdown' }),
  fc.constant<ButtonEvent>({ type: 'pointerup' }),
  fc.tuple(keys, fc.boolean()).map(([key, repeat]): ButtonEvent => ({ type: 'keydown', key, repeat })),
  keys.map((key): ButtonEvent => ({ type: 'keyup', key })),
  fc.boolean().map((visible): ButtonEvent => ({ type: 'focus', visible })),
  fc.constant<ButtonEvent>({ type: 'blur' }),
  fc.boolean().map((value): ButtonEvent => ({ type: 'disabled', value })),
);

const run = (events: readonly ButtonEvent[], from: ButtonState = INITIAL_BUTTON): ButtonState =>
  events.reduce(reduceButton, from);

describe('button visual', () => {
  // Feature: ui-kit-and-title, Property 4: Button visual follows the events
  it('Property 4: the visual follows the state after any event sequence', () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 40 }), (events) => {
        let s = INITIAL_BUTTON;
        for (const e of events) {
          s = reduceButton(s, e);
          const v = visualOf(s);
          if (s.disabled) expect(v).toBe('disabled');
          else {
            expect(v).not.toBe('disabled');
            if (v === 'pressed') expect((s.pointerDown && s.hover) || s.keyDown).toBe(true);
            if ((s.pointerDown && s.hover) || s.keyDown) expect(v).toBe('pressed');
            if (s.hover) expect(['hover', 'pressed']).toContain(v);
            if (s.focusVisible && v !== 'pressed') expect(v).toBe('hover');
            if (!s.hover && !s.focusVisible && !s.keyDown) expect(v).toBe('idle');
          }
        }
      }),
      RUNS,
    );
  });

  it('Property 4: after the matching leave, up, key up and blur events the button is idle again', () => {
    const release: ButtonEvent[] = [
      { type: 'disabled', value: false },
      { type: 'pointerup' },
      { type: 'pointerleave' },
      { type: 'keyup', key: 'Enter' },
      { type: 'keyup', key: ' ' },
      { type: 'blur' },
    ];
    fc.assert(
      fc.property(fc.array(event, { maxLength: 40 }), (events) => {
        expect(visualOf(run([...events, ...release]))).toBe('idle');
      }),
      RUNS,
    );
  });

  it('Property 4: only Enter and Space count as key presses, and repeats are ignored', () => {
    for (const key of ['a', 'Tab', 'Escape', 'ArrowDown']) {
      expect(visualOf(run([{ type: 'keydown', key, repeat: false }]))).toBe('idle');
    }
    expect(visualOf(run([{ type: 'keydown', key: 'Enter', repeat: false }]))).toBe('pressed');
    expect(visualOf(run([{ type: 'keydown', key: ' ', repeat: false }]))).toBe('pressed');
    expect(visualOf(run([{ type: 'keydown', key: 'Enter', repeat: true }]))).toBe('idle');
    expect(visualOf(run([{ type: 'keydown', key: ' ', repeat: false }, { type: 'keyup', key: ' ' }]))).toBe('idle');
  });

  it('Property 4: a pointer press released outside the button is not shown as pressed', () => {
    // down on the button, leave, release outside: never pressed once the pointer has left
    const s = run([{ type: 'pointerenter' }, { type: 'pointerdown' }, { type: 'pointerleave' }]);
    expect(visualOf(s)).toBe('idle');
    expect(visualOf(reduceButton(s, { type: 'pointerup' }))).toBe('idle');
  });

  it('Property 4: disabled never produces pressed, and disabling clears a press', () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 30 }), (events) => {
        const s = run([...events, { type: 'disabled', value: true }, { type: 'pointerenter' }, { type: 'pointerdown' }, { type: 'keydown', key: 'Enter', repeat: false }]);
        expect(visualOf(s)).toBe('disabled');
        expect(s.pointerDown).toBe(false);
        expect(s.keyDown).toBe(false);
      }),
      RUNS,
    );
  });

  it('keyboard focus shows the hover look, and a mouse focus does not', () => {
    expect(visualOf(run([{ type: 'focus', visible: true }]))).toBe('hover');
    expect(visualOf(run([{ type: 'focus', visible: false }]))).toBe('idle');
  });
});

describe('button states are CSS only', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'ui', 'style.css'), 'utf8');
  const rule = (selector: string): string => {
    const i = css.indexOf(`${selector} {`);
    expect(i, `rule ${selector}`).toBeGreaterThanOrEqual(0);
    return css.slice(i, css.indexOf('}', i) + 1);
  };

  it('hover: brightness 1.15 and scale from the config (1.04)', () => {
    const r = rule('.fn-btn[data-visual="hover"]');
    expect(r).toContain('brightness(1.15)');
    expect(r).toContain('scale(var(--fn-hover-scale');
  });

  it('pressed: scaleY(0.95)', () => {
    expect(rule('.fn-btn[data-visual="pressed"]')).toContain('scaleY(0.95)');
  });

  it('disabled: desaturated', () => {
    expect(rule('.fn-btn[data-visual="disabled"]')).toContain('grayscale(1)');
  });

  it('no square outline: focus has none, :focus-visible is a soft rounded orange glow', () => {
    expect(rule('.fn-btn:focus')).toContain('outline: none');
    const r = rule('.fn-btn:focus-visible');
    expect(r).toContain('outline: none');
    expect(r).toContain('border-radius');
    expect(r).toContain('box-shadow');
    expect(r).toContain('232, 163, 61'); // candle amber #e8a33d
  });

  it('reduced motion removes the hover and pressed transforms', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.fn-btn\[data-visual="hover"\], \.fn-btn\[data-visual="pressed"\] \{ transform: none; \}/);
  });

  it('the plate button uses Chewy clay text, and border-image when btn-plate-blank.png loads', () => {
    expect(rule('.fn-plate-label')).toContain('--font-clay');
    expect(rule('.fn-btn.fn-plate.fn-plate--image')).toContain('border-image: var(--fn-plate-url)');
  });

  it('no source file loads a deleted hover or pressed button image', () => {
    const files = ['assets.ts', 'clayButton.ts', 'button.ts', join('screens', 'titleScreen.ts')];
    for (const f of files) {
      const src = readFileSync(join(process.cwd(), 'src', 'ui', f), 'utf8');
      expect(src, f).not.toMatch(/btn-[a-z]+-(hover|pressed)/);
    }
  });
});
