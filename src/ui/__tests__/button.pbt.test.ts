import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ASSETS } from '../assets';
import { INITIAL_BUTTON, buttonImage, reduceButton, visualOf, type ButtonEvent, type ButtonState, type Visual } from '../button';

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

describe('button image', () => {
  const visuals: Visual[] = ['idle', 'hover', 'pressed', 'disabled'];

  // Feature: ui-kit-and-title, Property 5: Button image choice
  it('Property 5: every visual maps to one of the three paths, disabled shows the idle image', () => {
    for (const set of Object.values(ASSETS.buttons)) {
      const paths = new Set<string>([set.idle, set.hover, set.pressed]);
      expect(paths.size).toBe(3);
      for (const v of visuals) expect(paths.has(buttonImage(set, v))).toBe(true);
      expect(buttonImage(set, 'idle')).toBe(set.idle);
      expect(buttonImage(set, 'disabled')).toBe(set.idle);
      expect(buttonImage(set, 'hover')).toBe(set.hover);
      expect(buttonImage(set, 'pressed')).toBe(set.pressed);
    }
  });

  it('Property 5: keyboard focus shows the hover image', () => {
    const set = ASSETS.buttons.start;
    expect(buttonImage(set, visualOf(run([{ type: 'focus', visible: true }])))).toBe(set.hover);
  });

  it('Property 5: the image of any event sequence is one of the set', () => {
    const set = ASSETS.buttons.quit;
    fc.assert(
      fc.property(fc.array(event, { maxLength: 30 }), (events) => {
        const paths: string[] = [set.idle, set.hover, set.pressed];
        expect(paths).toContain(buttonImage(set, visualOf(run(events))));
      }),
      RUNS,
    );
  });
});
