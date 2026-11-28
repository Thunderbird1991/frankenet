// The Doctor's Floor 2 lines. Plain data plus a token guard. No DOM, no Three.js.
// Every line gives the technical reason in plain words and claims no cause (network-accuracy steering).
import { PROMPTS } from '../../engine/strings';
import type { CardId } from './deps';

export type TokenValue = string | number | null | undefined;
export type Tokens = Readonly<Record<string, TokenValue>>;

export interface Line {
  readonly text: string;
  /** Used when a token of `text` has no value. It must not use more tokens than `text`. */
  readonly fallback?: string;
}

export const CARD_NAME: Readonly<Record<CardId, string>> = {
  'power-cut': 'Power Cut',
  'broken-route': 'Broken Route',
  firewall: 'Firewall',
};

// The card titles are the Tarot prompts of the engine strings, so the text lives in one place.
export const CARD_TITLE: Readonly<Record<CardId, string>> = {
  'power-cut': PROMPTS.tarotPower,
  'broken-route': PROMPTS.tarotBgp,
  firewall: PROMPTS.tarotFirewall,
};

export const CARD_DESCRIPTION: Readonly<Record<CardId, string>> = {
  'power-cut': 'Routes, hosts and the background hum have all collapsed.',
  'broken-route': 'Routes and hosts collapsed, but the background hum barely moved.',
  firewall: 'Routes are still announced, but nothing answers.',
};

export const VERDICT_TEXT: Readonly<Record<CardId, string>> = {
  'power-cut': 'all three signals fell together',
  'broken-route': 'routes and hosts both fell, the background hum barely moved',
  firewall: 'routes still announced, nothing answering',
};

export const FLOOR2_LINES = {
  planchette: { text: 'The spirits point to {entity}. Something went wrong there {when}.' },
  reading: {
    text:
      'The routes are at {bgpPct} percent of their own normal. The living answer at {probePct} percent. ' +
      'The background hum of the network sits at {telescopePct} percent.',
    fallback: 'The routes are at {bgpPct} percent of their own normal. The living answer at {probePct} percent.',
  },
  hintPowerCut: {
    text:
      'All three flames have fallen together. The routes are gone, the voices are gone, and even the background hum of ' +
      'the network has dropped. That is what a power cut looks like from outside.',
  },
  hintBrokenRoute: {
    text:
      'The routes and the voices have both fallen, but the background hum of the network is barely changed. ' +
      'The roads vanished from the map; the house may still be lit.',
  },
  hintFirewall: {
    text: 'The routes are still announced to the world, yet no one answers. The door exists, but it is as if it were bolted from inside.',
  },
  hintInconclusive: {
    text: 'The evidence is incomplete or mixed, so no outage pattern can be named. The Doctor will not guess.',
  },
  wrongStillUp: { text: 'No. {signal} is still at {value} percent of normal. A {wrongCard} would have taken it down too.' },
  wrongAlreadyDown: {
    text: 'No. {signal} has already fallen to {value} percent of normal. A {wrongCard} needs it to stay close to normal.',
  },
  wrongGeneric: { text: 'No. The three candles do not match what a {wrongCard} needs. Look at them again.' },
  correct: {
    text:
      'Well read. {entity}: {cardName}, {verdictText}. The flames show the pattern, not the cause. ' +
      'Real people lost their connection to the world in this event. Remember that.',
  },
  facebookLesson: {
    text:
      'This is a borrowed memory: in October 2021, a giant social network\u2019s BGP routes were withdrawn, as RIPEstat\u2019s ' +
      'data shows, a Broken Route pattern, told here as a historical ghost. No card to place, no cause to name.',
  },
  unavailable: {
    text: 'Neither the IODA feed nor a stored snapshot could be read tonight, so no outage can be shown. The door is open anyway. Climb.',
  },
} as const satisfies Record<string, Line>;

const TOKEN = /\{([A-Za-z0-9_]+)\}/g;

function tokensOf(text: string): string[] {
  return [...text.matchAll(TOKEN)].map((m) => m[1] as string);
}

function fill(text: string, values: Tokens): string | null {
  for (const t of tokensOf(text)) {
    const v = values[t];
    if (v === null || v === undefined || v === '') return null;
  }
  return text.replace(TOKEN, (_m, t: string) => String(values[t]));
}

/** Token guard: the text, else the fallback, else null. A line is never shown with a hole in it. */
export function fillLine(line: Line, values: Tokens): string | null {
  return fill(line.text, values) ?? (line.fallback !== undefined ? fill(line.fallback, values) : null);
}
