import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../../engine/sensitivity';
import {
  enterPrompt,
  hasSeenReveal,
  holdingFrame,
  initialBoot,
  markRevealSeen,
  promptVisible,
  reduceBoot,
  skipBootScreen,
  type BootEvent,
  type BootState,
} from '../bootPlan';
import { UI_CONFIG } from '../config';
import { initialState, parseTourParam } from '../screenState';
import { nextMenuIndex, shouldPlayTitleVideo, titleBackdropMode } from '../titleBackdropPlan';

const run = (from: BootState, events: readonly BootEvent[]): BootState => events.reduce(reduceBoot, from);

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
}

describe('boot screen', () => {
  it('first visit: the reveal plays, then the prompt shows when assets are done', () => {
    let s = initialBoot({ revealSeen: false });
    expect(s.revealDone).toBe(false);
    expect(promptVisible(s)).toBe(false);
    s = run(s, [{ type: 'assets-done' }]);
    expect(promptVisible(s)).toBe(false); // the reveal is still playing
    s = run(s, [{ type: 'reveal-ended' }]);
    expect(promptVisible(s)).toBe(true);
  });

  it('repeat visit: the reveal is skipped, the last frame is held while assets load', () => {
    const s = initialBoot({ revealSeen: true });
    expect(s.revealDone).toBe(true);
    expect(holdingFrame(s)).toBe(true);
    expect(promptVisible(s)).toBe(false);
    expect(promptVisible(run(s, [{ type: 'assets-done' }]))).toBe(true);
  });

  it('any click or key skips the reveal, and that press does not also enter', () => {
    let s = initialBoot({ revealSeen: false });
    s = run(s, [{ type: 'assets-done' }, { type: 'press' }]);
    expect(s.revealDone).toBe(true);
    expect(s.entered).toBe(false);
    expect(promptVisible(s)).toBe(true);
    s = run(s, [{ type: 'press' }]);
    expect(s.entered).toBe(true);
  });

  it('a press while assets still load does not enter', () => {
    const s = run(initialBoot({ revealSeen: true }), [{ type: 'press' }, { type: 'press' }]);
    expect(s.entered).toBe(false);
    expect(promptVisible(run(s, [{ type: 'assets-done' }]))).toBe(true);
  });

  it('a video that fails to play behaves like an ended reveal', () => {
    const s = run(initialBoot({ revealSeen: false }), [{ type: 'reveal-ended' }, { type: 'assets-done' }]);
    expect(promptVisible(s)).toBe(true);
  });

  it('the prompt says Tap on touch devices and Click otherwise', () => {
    expect(enterPrompt(true)).toBe('Tap to enter');
    expect(enterPrompt(false)).toBe('Click to enter');
  });

  it('remembers the first visit in storage, and survives storage that throws', () => {
    const storage = memoryStorage();
    expect(hasSeenReveal(storage)).toBe(false);
    markRevealSeen(storage);
    expect(storage.map.get(UI_CONFIG.boot.seenKey)).toBe('1');
    expect(hasSeenReveal(storage)).toBe(true);

    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(hasSeenReveal(broken)).toBe(false);
    expect(() => markRevealSeen(broken)).not.toThrow();
    expect(hasSeenReveal(null)).toBe(false);
    expect(() => markRevealSeen(null)).not.toThrow();
  });
});

describe('?tour=1', () => {
  it('skips the boot screen', () => {
    expect(skipBootScreen('?tour=1')).toBe(true);
    expect(skipBootScreen('?a=b&tour=1')).toBe(true);
  });

  it('does not skip it for anything else', () => {
    for (const q of ['', '?tour=0', '?tour=true', '?tour=', '?tours=1']) expect(skipBootScreen(q)).toBe(false);
  });

  it('keeps the existing Judge Tour behaviour: the toggle starts ON', () => {
    expect(parseTourParam('?tour=1')).toBe(true);
    expect(initialState({ judgeTour: parseTourParam('?tour=1') }).judgeTour).toBe(true);
    expect(skipBootScreen('?tour=1')).toBe(parseTourParam('?tour=1'));
  });
});

describe('title video fallback', () => {
  it('plays the video by default', () => {
    expect(titleBackdropMode({ reduceFlashing: false, videoFailed: false })).toBe('video');
  });

  it('shows the poster when flashing lights are off', () => {
    expect(titleBackdropMode({ reduceFlashing: true, videoFailed: false })).toBe('poster');
  });

  it('shows the poster when the video fails', () => {
    expect(titleBackdropMode({ reduceFlashing: false, videoFailed: true })).toBe('poster');
  });

  it('plays only while the title is visible and the mode is video', () => {
    expect(shouldPlayTitleVideo({ mode: 'video', titleVisible: true })).toBe(true);
    expect(shouldPlayTitleVideo({ mode: 'video', titleVisible: false })).toBe(false);
    expect(shouldPlayTitleVideo({ mode: 'poster', titleVisible: true })).toBe(false);
  });
});

describe('menu keyboard navigation', () => {
  it('arrow keys move through the items and wrap', () => {
    expect(nextMenuIndex('ArrowDown', 0, 4)).toBe(1);
    expect(nextMenuIndex('ArrowDown', 3, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 0, 4)).toBe(3);
    expect(nextMenuIndex('ArrowRight', 1, 4)).toBe(2);
    expect(nextMenuIndex('ArrowLeft', 1, 4)).toBe(0);
    expect(nextMenuIndex('Home', 2, 4)).toBe(0);
    expect(nextMenuIndex('End', 1, 4)).toBe(3);
  });

  it('Enter and other keys are left to the button', () => {
    for (const k of ['Enter', ' ', 'Tab', 'a']) expect(nextMenuIndex(k, 1, 4)).toBeNull();
    expect(nextMenuIndex('ArrowDown', 0, 0)).toBeNull();
  });
});
