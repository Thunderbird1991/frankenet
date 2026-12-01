import { parsePossessedParam } from '../possessed/deepLink';

export { parsePossessedParam };

export type ScreenId = 'boot' | 'title' | 'loading-game' | 'game' | 'possessed' | 'farewell';

export interface ScreenState {
  screen: ScreenId;
  settingsOpen: boolean;
  /** The 90 Second Judge Tour toggle. Kept in state, never saved. */
  judgeTour: boolean;
  /** True while a transition runs. User actions are ignored. */
  busy: boolean;
  /** A short text for the title screen, for example why the game did not start. */
  notice: string | null;
  /** The `?possessed=` value the page opened with, or null. Cleared by open-possessed and back. */
  possessedQuery: string | null;
}

export type Action =
  | { type: 'boot-done' }
  | { type: 'start' }
  | { type: 'game-ready' }
  | { type: 'game-failed'; reason: string }
  | { type: 'open-possessed' }
  | { type: 'return-to-title' }
  | { type: 'back' }
  | { type: 'quit' }
  | { type: 'farewell-done' }
  | { type: 'toggle-tour' }
  | { type: 'open-settings' }
  | { type: 'close-settings' }
  | { type: 'set-busy'; busy: boolean };

/** True only when the query has `tour` and its first value is exactly `1`. Never throws. */
export function parseTourParam(search: string): boolean {
  try {
    return new URLSearchParams(search).get('tour') === '1';
  } catch {
    return false;
  }
}

export function initialState(opts: { judgeTour?: boolean; possessedQuery?: string | null } = {}): ScreenState {
  return {
    screen: 'boot',
    settingsOpen: false,
    judgeTour: opts.judgeTour === true,
    busy: false,
    notice: null,
    possessedQuery: opts.possessedQuery ?? null,
  };
}

/** Actions a person causes. They are ignored while busy or while the settings dialog is open. */
const USER_ACTIONS: ReadonlySet<Action['type']> = new Set(['start', 'open-possessed', 'return-to-title', 'quit', 'back', 'toggle-tour', 'open-settings']);

/** Pure. A disallowed action returns the same state object. Never throws. */
export function reduce(s: ScreenState, a: Action): ScreenState {
  if (a.type === 'set-busy') return s.busy === a.busy ? s : { ...s, busy: a.busy };
  if (USER_ACTIONS.has(a.type) && (s.busy || s.settingsOpen)) return s;

  switch (a.type) {
    case 'boot-done':
      return s.screen === 'boot' ? { ...s, screen: s.possessedQuery !== null ? 'possessed' : 'title' } : s;
    case 'start':
      return s.screen === 'title' ? { ...s, screen: 'loading-game', notice: null } : s;
    case 'game-ready':
      return s.screen === 'loading-game' ? { ...s, screen: 'game' } : s;
    case 'game-failed':
      return s.screen === 'loading-game' ? { ...s, screen: 'title', notice: a.reason } : s;
    case 'open-possessed':
      return s.screen === 'title' || s.screen === 'game' ? { ...s, screen: 'possessed', possessedQuery: null } : s;
    case 'return-to-title':
      return s.screen === 'game' ? { ...s, screen: 'title', settingsOpen: false, notice: null } : s;
    case 'back':
      return s.screen === 'possessed' ? { ...s, screen: 'title', possessedQuery: null } : s;
    case 'quit':
      return s.screen === 'title' ? { ...s, screen: 'farewell' } : s;
    case 'farewell-done':
      return s.screen === 'farewell' ? { ...s, screen: 'title' } : s;
    case 'toggle-tour':
      return s.screen === 'title' ? { ...s, judgeTour: !s.judgeTour } : s;
    case 'open-settings':
      return s.screen === 'title' || s.screen === 'game' ? { ...s, settingsOpen: true } : s;
    case 'close-settings':
      return s.settingsOpen ? { ...s, settingsOpen: false } : s;
    default:
      return s;
  }
}
