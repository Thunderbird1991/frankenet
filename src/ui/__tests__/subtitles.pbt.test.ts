import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { UI_CONFIG } from '../config';
import {
  SubtitleController,
  hasUnresolvedToken,
  pageSeconds,
  paginate,
  planPages,
  splitAtSentences,
  type SubtitleSink,
} from '../subtitles';

const RUNS = { numRuns: 200 };
const text = fc.stringMatching(/^[a-zA-Z0-9 \n\t.,!?'-]{0,400}$/);
const noWs = (s: string): string => s.replace(/\s/g, '');

describe('subtitle pagination', () => {
  // Feature: ui-kit-and-title, Property 7: Subtitle pagination keeps every character
  it('Property 7: pages fit the line and page limits and keep every character', () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 1, max: 80 }), fc.integer({ min: 1, max: 4 }), (t, width, height) => {
        const pages = paginate(t, width, height);
        for (const page of pages) {
          expect(page.length).toBeGreaterThanOrEqual(1);
          expect(page.length).toBeLessThanOrEqual(height);
          for (const line of page) {
            expect(line.length).toBeGreaterThanOrEqual(1);
            expect(line.length).toBeLessThanOrEqual(width);
          }
        }
        expect(pages.flat().map(noWs).join('')).toBe(noWs(t));
      }),
      RUNS,
    );
  });

  it('Property 7: arbitrary unicode text also keeps every character', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 200 }), fc.integer({ min: 1, max: 40 }), (t, width) => {
        const pages = paginate(t, width, UI_CONFIG.subtitles.maxLines);
        expect(pages.flat().map(noWs).join('')).toBe(noWs(t));
        for (const line of pages.flat()) expect(line.length).toBeLessThanOrEqual(width);
      }),
      RUNS,
    );
  });

  it('Property 7: the configured limits give at most 2 lines of at most maxCharsPerLine characters', () => {
    fc.assert(
      fc.property(text, (t) => {
        for (const page of paginate(t, UI_CONFIG.subtitles.maxCharsPerLine, UI_CONFIG.subtitles.maxLines)) {
          expect(page.length).toBeLessThanOrEqual(2);
          for (const line of page) expect(line.length).toBeLessThanOrEqual(UI_CONFIG.subtitles.maxCharsPerLine);
        }
      }),
      RUNS,
    );
  });

  it('Property 7: a page stays at least the minimum time and at least its reading time', () => {
    fc.assert(
      fc.property(text, (t) => {
        for (const page of paginate(t, UI_CONFIG.subtitles.maxCharsPerLine, UI_CONFIG.subtitles.maxLines)) {
          const s = pageSeconds(page);
          expect(s).toBeGreaterThanOrEqual(UI_CONFIG.subtitles.minSeconds);
          expect(s).toBeGreaterThanOrEqual((page.join(' ').length * UI_CONFIG.subtitles.msPerChar) / 1000);
        }
      }),
      RUNS,
    );
  });

  it('empty or blank text gives no pages, a short line gives one', () => {
    expect(paginate('', 52, 2)).toEqual([]);
    expect(paginate(' \n\t ', 52, 2)).toEqual([]);
    expect(paginate('A pulse! One gigabit.', 52, 2)).toEqual([['A pulse! One gigabit.']]);
  });

  it('a long word is cut at the line width', () => {
    expect(paginate('abcdefgh', 3, 5)).toEqual([['abc', 'def', 'gh']]);
  });
});

describe('sentence parts', () => {
  const LOWER =
    'Lower than the hop before it? Routers forward packets in fast hardware, but answering a traceroute is a low-priority chore for their CPU. A slow reply is not always a slow road.';
  const GRIMOIRE =
    'The Holy Seal is a ROA, signed by the true owner at their registry. It names who may announce these addresses, and how specific they may be.';

  it('splits only at sentence ends and keeps every part in order', () => {
    const parts = splitAtSentences(LOWER, 104);
    expect(parts[0]?.startsWith('Lower than the hop')).toBe(true);
    expect(parts.join(' ')).toBe(LOWER);
    for (const p of parts) expect(/[.!?]$/.test(p)).toBe(true);
    expect(splitAtSentences(GRIMOIRE, 104).join(' ')).toBe(GRIMOIRE);
  });

  it('a sentence longer than the capacity stays whole', () => {
    const parts = splitAtSentences(LOWER, 20);
    expect(parts.join(' ')).toBe(LOWER);
    expect(parts.every((p) => /[.!?]$/.test(p))).toBe(true);
  });

  it('every page keeps all text in order and starts at the first words', () => {
    const pages = planPages(LOWER, 52, 2);
    expect(pages[0]?.[0]?.startsWith('Lower than')).toBe(true);
    expect(pages.flat().join(' ')).toBe(LOWER);
  });

  it('page time is 60 ms per character with a 2.5 s minimum', () => {
    expect(pageSeconds(['Hi.'])).toBe(2.5);
    expect(pageSeconds(['x'.repeat(100)])).toBeCloseTo(6, 6);
  });
});

describe('unresolved tokens', () => {
  // Feature: ui-kit-and-title, Property 8: Unresolved tokens are never shown
  it('Property 8: text with no curly brace is never flagged, text with a {word} always is', () => {
    fc.assert(
      fc.property(text, fc.stringMatching(/^[a-zA-Z]{1,10}$/), text, (a, word, b) => {
        expect(hasUnresolvedToken(a)).toBe(false);
        expect(hasUnresolvedToken(`${a}{${word}}${b}`)).toBe(true);
      }),
      RUNS,
    );
  });

  function setup(subtitles = true) {
    const pages: Array<{ speaker: string; lines: readonly string[] }> = [];
    let cleared = 0;
    const sink: SubtitleSink = {
      setPage: (speaker, lines) => void pages.push({ speaker, lines }),
      clear: () => void cleared++,
    };
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const settings = { current: { subtitles } };
    const warn = vi.fn();
    const ctl = new SubtitleController({
      settings: { get: () => settings.current },
      sink,
      schedule: (fn, ms) => {
        const t = { fn, ms, live: true };
        timers.push(t);
        return t;
      },
      cancel: (h) => {
        (h as { live: boolean }).live = false;
      },
      warn,
    });
    const fire = () => {
      const t = timers.find((x) => x.live);
      if (!t) return false;
      t.live = false;
      t.fn();
      return true;
    };
    return { ctl, pages, sink, warn, timers, settings, fire, cleared: () => cleared };
  }

  it('Property 8: a flagged line shows nothing, warns once per text, and resolves at once', async () => {
    await fc.assert(
      fc.asyncProperty(text, fc.stringMatching(/^[a-zA-Z]{1,10}$/), async (a, word) => {
        const s = setup();
        const line = { text: `${a} {${word}}` };
        await s.ctl.show(line);
        await s.ctl.show(line);
        expect(s.pages).toEqual([]);
        expect(s.warn).toHaveBeenCalledTimes(1);
        expect(s.timers.length).toBe(0);
      }),
      RUNS,
    );
  });

  it('Property 8: with subtitles off, any text shows nothing and resolves at once', async () => {
    await fc.assert(
      fc.asyncProperty(text, async (t) => {
        const s = setup(false);
        await s.ctl.show({ text: t });
        expect(s.pages).toEqual([]);
        expect(s.timers.length).toBe(0);
      }),
      RUNS,
    );
  });

  it('shows the pages one after another with the speaker, then clears and resolves', async () => {
    const s = setup();
    const long = Array.from({ length: 12 }, (_, i) => `Word${i} is here now.`).join(' ');
    const expected = planPages(long, UI_CONFIG.subtitles.maxCharsPerLine, UI_CONFIG.subtitles.maxLines);
    expect(expected.length).toBeGreaterThan(1);
    let done = false;
    const p = s.ctl.show({ text: long }).then(() => void (done = true));
    expect(s.pages.length).toBe(1);
    expect(s.pages[0]?.speaker).toBe('The Doctor');
    expect(s.timers[0]?.ms).toBeCloseTo(pageSeconds(expected[0]!) * 1000, 6);
    while (s.fire()) {
      await Promise.resolve();
    }
    await p;
    expect(done).toBe(true);
    expect(s.pages.map((x) => x.lines)).toEqual(expected);
    expect(s.cleared()).toBeGreaterThanOrEqual(1);
  });

  it('a new line replaces the line in progress and resolves its promise', async () => {
    const s = setup();
    const first = s.ctl.show({ text: 'First line of the Doctor.' });
    const second = s.ctl.show({ text: 'Second line.', speaker: 'Somebody' });
    await first; // resolved by the replacement
    expect(s.pages.at(-1)).toEqual({ speaker: 'Somebody', lines: ['Second line.'] });
    s.ctl.clear();
    await second;
  });

  it('turning subtitles off while a line is shown clears it', async () => {
    const s = setup();
    const p = s.ctl.show({ text: 'Hello there.' });
    s.settings.current = { subtitles: false };
    s.ctl.settingsChanged();
    await p;
    expect(s.cleared()).toBeGreaterThanOrEqual(1);
    expect(s.timers.every((t) => !t.live)).toBe(true);
  });
});
