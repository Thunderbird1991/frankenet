import type { StorageLike } from '../engine/sensitivity';
import { UI_CONFIG } from './config';
import { parsePossessedParam, parseTourParam } from './screenState';
import { BOOT } from './strings';

/** Pure boot-screen logic. No DOM global is read here, so it runs in node tests. */

/** With `?tour=1` or `?possessed=<value>` the boot reveal and the Click to enter screen are skipped. */
export function skipBootScreen(search: string): boolean {
  return parseTourParam(search) || parsePossessedParam(search) !== null;
}

/** True when the reveal already played on an earlier visit. Storage errors count as "not seen". */
export function hasSeenReveal(storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(UI_CONFIG.boot.seenKey) === '1';
  } catch {
    return false;
  }
}

/** Remembers that the reveal played. Never throws. */
export function markRevealSeen(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(UI_CONFIG.boot.seenKey, '1');
  } catch {
    // Private mode: the reveal plays again next visit.
  }
}

export interface BootState {
  /** The reveal video ended, was skipped, failed, or is not played on this visit. */
  revealDone: boolean;
  assetsDone: boolean;
  /** The player pressed "Click to enter". */
  entered: boolean;
}

export type BootEvent =
  | { type: 'reveal-ended' } // video ended or failed to play
  | { type: 'assets-done' }
  | { type: 'press' }; // any click, tap or key

export function initialBoot(opts: { revealSeen: boolean }): BootState {
  return { revealDone: opts.revealSeen, assetsDone: false, entered: false };
}

/** The prompt shows when the reveal is over and loading is done. */
export function promptVisible(s: BootState): boolean {
  return s.revealDone && s.assetsDone && !s.entered;
}

/** True while the last frame (or the heartbeat loop) is held because assets are still loading. */
export function holdingFrame(s: BootState): boolean {
  return s.revealDone && !s.assetsDone;
}

/**
 * Pure. A press skips the reveal first. Only a press after the prompt is visible enters, so the
 * click that skips the reveal never also enters.
 */
export function reduceBoot(s: BootState, e: BootEvent): BootState {
  switch (e.type) {
    case 'reveal-ended':
      return s.revealDone ? s : { ...s, revealDone: true };
    case 'assets-done':
      return s.assetsDone ? s : { ...s, assetsDone: true };
    case 'press':
      if (!s.revealDone) return { ...s, revealDone: true };
      return promptVisible(s) ? { ...s, entered: true } : s;
    default:
      return s;
  }
}

/** "Tap to enter" on touch devices, "Click to enter" otherwise. */
export function enterPrompt(touch: boolean): string {
  return touch ? BOOT.enterTap : BOOT.enterClick;
}
