import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { computeHud, EKey, type HudInput, type HudTarget } from '../hud';
import { UI } from '../strings';

const RUNS = { numRuns: 200 };

const target: fc.Arbitrary<HudTarget> = fc.record({
  prompt: fc.string({ minLength: 1 }),
  lockedPrompt: fc.option(fc.string({ minLength: 1 }), { nil: undefined }),
  locked: fc.boolean(),
});
const hudInput: fc.Arbitrary<HudInput> = fc.record({
  locked: fc.boolean(),
  target: fc.option(target, { nil: null }),
});

describe('HUD follows pointer lock', () => {
  // Feature: engine-and-greybox, Property 16: HUD follows pointer lock
  it('Property 16: visibility flags follow lock and target', () => {
    fc.assert(
      fc.property(hudInput, (input) => {
        const s = computeHud(input);
        expect(s.crosshairVisible).toBe(input.locked);
        expect(s.clickToEnterVisible).toBe(!input.locked);
        expect(s.promptVisible).toBe(input.locked && input.target !== null);
        if (s.promptVisible && input.target) {
          if (input.target.locked) {
            expect(s.promptText).toBe(input.target.lockedPrompt ?? input.target.prompt);
            expect(s.promptText.startsWith(`[${UI.interactKeyLabel}]`)).toBe(
              (input.target.lockedPrompt ?? input.target.prompt).startsWith(`[${UI.interactKeyLabel}]`),
            );
          } else {
            expect(s.promptText).toContain(UI.interactKeyLabel);
            expect(s.promptText).toContain(input.target.prompt);
          }
        } else {
          expect(s.promptText).toBe('');
        }
      }),
      RUNS,
    );
  });

  it('Property 16: a sequence of inputs ends in the state of the last input alone', () => {
    fc.assert(
      fc.property(fc.array(hudInput, { minLength: 1, maxLength: 20 }), (inputs) => {
        let last = computeHud(inputs[0] as HudInput);
        for (const i of inputs) last = computeHud(i);
        expect(last).toEqual(computeHud(inputs[inputs.length - 1] as HudInput));
      }),
      RUNS,
    );
  });
});

describe('interact key', () => {
  type Ev =
    | { type: 'down'; repeat: boolean; state: 'none' | 'open' | 'locked' }
    | { type: 'up' };
  const ev: fc.Arbitrary<Ev> = fc.oneof(
    fc.record({
      type: fc.constant('down' as const),
      repeat: fc.boolean(),
      state: fc.constantFrom('none' as const, 'open' as const, 'locked' as const),
    }),
    fc.record({ type: fc.constant('up' as const) }),
  );

  // Feature: engine-and-greybox, Property 17: Interact fires once per key press
  it('Property 17: interact fires only on non-repeat keydown with an unlocked target', () => {
    fc.assert(
      fc.property(fc.array(ev, { maxLength: 80 }), (events) => {
        const key = new EKey();
        let fired = 0;
        let expected = 0;
        for (const e of events) {
          if (e.type === 'up') {
            key.onKeyUp();
            continue;
          }
          const edge = key.onKeyDown(e.repeat);
          if (edge && e.state === 'open') fired++;
          if (!e.repeat && e.state === 'open') expected++;
        }
        expect(fired).toBe(expected);
      }),
      RUNS,
    );
  });

  it('a held key (repeat keydowns) fires once', () => {
    const key = new EKey();
    expect(key.onKeyDown(false)).toBe(true);
    expect(key.onKeyDown(true)).toBe(false);
    expect(key.onKeyDown(true)).toBe(false);
    key.onKeyUp();
    expect(key.onKeyDown(false)).toBe(true);
  });
});
