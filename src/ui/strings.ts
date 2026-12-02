/** Every visible UI sentence. Edit text here, not in the components. */
import { UI } from '../engine/strings';

export const TITLE = Object.freeze({
  name: 'FRANKENET',
  tagline: 'Exorcise the internet',
  judgeTour: '90 SECOND JUDGE TOUR',
  on: 'ON',
  off: 'OFF',
} as const);

export const BOOT = Object.freeze({
  enterClick: UI.clickToEnter, // the engine's own string, one wording
  enterTap: 'Tap to enter',
} as const);

export const BUTTONS = Object.freeze({
  start: 'START EXORCISM',
  possessed: 'IS YOUR NETWORK POSSESSED?',
  quit: 'QUIT',
  back: 'BACK',
  close: 'CLOSE',
  settings: 'SETTINGS',
  unavailable: 'unavailable',
} as const);

export const LOADING = Object.freeze({
  boot: (settled: number, total: number): string => `Waking the manor: ${settled} of ${total} files ready`,
  game: 'Climbing down to the crypt',
} as const);

export const FAREWELL = 'The Doctor will wait.';

export const SETTINGS = Object.freeze({
  title: 'SETTINGS',
  subtitles: 'Subtitles',
  reduceFlashing: 'Reduce flashing',
  sensitivity: 'Mouse sensitivity',
  brightness: 'Brightness',
  masterVolume: 'Master volume',
  ambienceVolume: 'Ambience volume',
  effectsVolume: 'Effects volume',
  mute: 'Mute sound',
} as const);

export const BADGE = Object.freeze({
  live: 'LIVE',
  cached: 'CACHED',
  ghost: 'GHOST',
  checking: 'CHECKING',
  noData: 'NO DATA',
  prefix: 'Data mode',
} as const);

export const ERRORS = Object.freeze({
  webglRequired: UI.webglRequired,
  startFailed: 'The Doctor could not open the manor.',
} as const);

export const SPEAKER = 'The Doctor';

