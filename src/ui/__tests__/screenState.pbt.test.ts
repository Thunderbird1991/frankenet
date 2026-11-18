import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { initialState, parseTourParam, reduce, type Action, type ScreenId, type ScreenState } from '../screenState';

const RUNS = { numRuns: 200 };
const SCREENS: readonly ScreenId[] = ['boot', 'title', 'loading-game', 'game', 'possessed-placeholder', 'farewell'];
const USER = new Set(['start', 'open-possessed', 'return-to-title', 'quit', 'back', 'toggle-tour', 'open-settings']);

const action: fc.Arbitrary<Action> = fc.oneof(
  fc.constant<Action>({ type: 'boot-done' }),
  fc.constant<Action>({ type: 'start' }),
  fc.constant<Action>({ type: 'game-ready' }),
  fc.string().map((reason): Action => ({ type: 'game-failed', reason })),
  fc.constant<Action>({ type: 'open-possessed' }),
  fc.constant<Action>({ type: 'return-to-title' }),
  fc.constant<Action>({ type: 'back' }),
  fc.constant<Action>({ type: 'quit' }),
  fc.constant<Action>({ type: 'farewell-done' }),
  fc.constant<Action>({ type: 'toggle-tour' }),
  fc.constant<Action>({ type: 'open-settings' }),
  fc.constant<Action>({ type: 'close-settings' }),
  fc.boolean().map((busy): Action => ({ type: 'set-busy', busy })),
);

/** An independent statement of when an action is allowed. */
function allowed(s: ScreenState, a: Action): boolean {
  if (a.type === 'set-busy') return s.busy !== a.busy;
  if (USER.has(a.type) && (s.busy || s.settingsOpen)) return false;
  switch (a.type) {
    case 'boot-done': return s.screen === 'boot';
    case 'start': return s.screen === 'title';
    case 'game-ready':
    case 'game-failed': return s.screen === 'loading-game';
    case 'open-possessed': return s.screen === 'title' || s.screen === 'game';
    case 'return-to-title': return s.screen === 'game';
    case 'back': return s.screen === 'possessed-placeholder';
    case 'quit': return s.screen === 'title';
    case 'farewell-done': return s.screen === 'farewell';
    case 'toggle-tour': return s.screen === 'title';
    case 'open-settings': return s.screen === 'title' || s.screen === 'game';
    case 'close-settings': return s.settingsOpen;
    default: return false;
  }
}

describe('screen state machine', () => {
  // Feature: ui-kit-and-title, Property 9: Screen state machine
  it('Property 9: any action sequence keeps one valid screen, never throws, and follows the rules', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 60 }), fc.boolean(), (actions, tour) => {
        let s = initialState({ judgeTour: tour });
        expect(s.screen).toBe('boot');
        for (const a of actions) {
          const prev = s;
          s = reduce(prev, a);
          expect(SCREENS).toContain(s.screen);
          if (!allowed(prev, a)) expect(s).toBe(prev); // same object
          // The tour flag changes only on toggle-tour on the title, not busy, settings closed.
          if (s.judgeTour !== prev.judgeTour) {
            expect(a.type).toBe('toggle-tour');
            expect(prev.screen).toBe('title');
            expect(prev.busy).toBe(false);
          }
          if (s.screen === 'game' && prev.screen !== 'game') {
            expect(a.type).toBe('game-ready');
            expect(prev.screen).toBe('loading-game');
          }
          if (a.type === 'game-failed' && prev.screen === 'loading-game') {
            expect(s.screen).toBe('title');
            expect(s.notice).toBe(a.reason);
          }
          if (a.type === 'farewell-done' && prev.screen === 'farewell') expect(s.screen).toBe('title');
          if (a.type === 'start' && allowed(prev, a)) expect(s.screen).toBe('loading-game');
          if ((prev.busy || prev.settingsOpen) && USER.has(a.type)) expect(s).toBe(prev);
        }
      }),
      RUNS,
    );
  });

  it('starts on boot, not busy, no notice, settings closed', () => {
    expect(initialState()).toEqual({ screen: 'boot', settingsOpen: false, judgeTour: false, busy: false, notice: null });
  });

  it('walks the documented flow', () => {
    let s = initialState();
    s = reduce(s, { type: 'boot-done' });
    expect(s.screen).toBe('title');
    s = reduce(s, { type: 'start' });
    s = reduce(s, { type: 'game-failed', reason: 'no webgl' });
    expect(s).toMatchObject({ screen: 'title', notice: 'no webgl' });
    s = reduce(s, { type: 'start' });
    expect(s.notice).toBeNull();
    s = reduce(s, { type: 'game-ready' });
    expect(s.screen).toBe('game');
    s = reduce(s, { type: 'quit' }); // quit is a title action
    expect(s.screen).toBe('game');
    expect(reduce(s, { type: 'return-to-title' })).toMatchObject({ screen: 'title', notice: null, settingsOpen: false });
    expect(reduce(s, { type: 'open-possessed' }).screen).toBe('possessed-placeholder');
  });
});

describe('tour URL parameter', () => {
  const key = fc.constantFrom('tour', 'Tour', 'tours', 'a', 'x', 'unlock');
  const value = fc.constantFrom('1', '0', 'true', '', '01', ' 1', '1 ', 'yes');
  const pairs = fc.array(fc.tuple(key, value), { maxLength: 6 });
  const toQuery = (p: ReadonlyArray<readonly [string, string]>) => '?' + p.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

  // Feature: ui-kit-and-title, Property 13: Tour URL parameter
  it('Property 13: true exactly when the first tour value is 1, whatever else is in the query', () => {
    fc.assert(
      fc.property(pairs, (p) => {
        const first = p.find(([k]) => k === 'tour');
        const expected = first !== undefined && first[1] === '1';
        expect(parseTourParam(toQuery(p))).toBe(expected);
      }),
      RUNS,
    );
  });

  it('Property 13: unrelated parameters before or after tour=1 do not change the result', () => {
    fc.assert(
      fc.property(pairs.map((p) => p.filter(([k]) => k !== 'tour')), pairs.map((p) => p.filter(([k]) => k !== 'tour')), (before, after) => {
        expect(parseTourParam(toQuery([...before, ['tour', '1'], ...after]))).toBe(true);
        expect(parseTourParam(toQuery([...before, ['tour', '0'], ...after]))).toBe(false);
      }),
      RUNS,
    );
  });

  it('Property 13: any string, even a malformed one, never throws and gives a boolean', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        expect(() => parseTourParam(raw)).not.toThrow();
        expect(typeof parseTourParam(raw)).toBe('boolean');
      }),
      RUNS,
    );
  });

  it('Property 13: initialState takes the flag, starts on boot and is not busy', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const s = initialState({ judgeTour: parseTourParam(raw) });
        expect(s.judgeTour).toBe(parseTourParam(raw));
        expect(s.screen).toBe('boot');
        expect(s.busy).toBe(false);
      }),
      RUNS,
    );
  });

  it('examples: ?tour=1 gives ON, the other forms give OFF', () => {
    expect(parseTourParam('?tour=1')).toBe(true);
    expect(parseTourParam('tour=1')).toBe(true);
    expect(parseTourParam('?a=b&tour=1&c=d')).toBe(true);
    for (const q of ['?tour=0', '?tour=true', '?tour=', '?tour', '', '?', '?tours=1', '?TOUR=1', '?tour=1x', '?tour=0&tour=1', '%']) {
      expect(parseTourParam(q), q).toBe(false);
    }
  });

  it('examples: the flag can be toggled off after a ?tour=1 load', () => {
    let s = reduce(initialState({ judgeTour: parseTourParam('?tour=1') }), { type: 'boot-done' });
    expect(s.judgeTour).toBe(true);
    s = reduce(s, { type: 'toggle-tour' });
    expect(s.judgeTour).toBe(false);
    s = reduce(s, { type: 'toggle-tour' });
    expect(s.judgeTour).toBe(true);
  });
});
