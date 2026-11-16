import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UI_CONFIG } from '../config';
import { cursorCss } from '../assets';
import { SETTINGS_KEYS } from '../settings';
import { BADGE, BUTTONS, ERRORS, FAREWELL, POSSESSED_PLACEHOLDER, SETTINGS, SPEAKER, TITLE } from '../strings';
import { applyTheme } from '../theme';

const css = readFileSync(join(process.cwd(), 'src', 'ui', 'style.css'), 'utf8');

/** The text of one CSS rule, found by its selector. */
function rule(selector: string): string {
  const i = css.indexOf(`${selector} {`);
  expect(i, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i) + 1);
}

function allStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  [TITLE, BUTTONS, FAREWELL, POSSESSED_PLACEHOLDER, SETTINGS, BADGE, ERRORS, SPEAKER].forEach(walk);
  return out;
}

describe('title strings', () => {
  it('has the three button labels, in this exact wording', () => {
    expect(BUTTONS.start).toBe('START EXORCISM');
    expect(BUTTONS.possessed).toBe('IS YOUR NETWORK POSSESSED?');
    expect(BUTTONS.quit).toBe('QUIT');
    expect(TITLE.judgeTour).toBe('90 SECOND JUDGE TOUR');
    expect(FAREWELL).toBe('The Doctor will wait.');
    expect(SPEAKER).toBe('The Doctor');
  });

  it('the three button labels contain no digits', () => {
    for (const label of [BUTTONS.start, BUTTONS.possessed, BUTTONS.quit]) expect(label).not.toMatch(/\d/);
  });

  it('shows no invented telemetry: the only digits are in the Judge Tour label', () => {
    for (const s of allStrings()) {
      if (s === TITLE.judgeTour) continue;
      expect(s, s).not.toMatch(/\d/);
      expect(s, s).not.toMatch(/\bAS\d+\b|%|\bms\b/);
    }
  });

  it('the badge texts are the five documented ones', () => {
    expect([BADGE.live, BADGE.cached, BADGE.ghost, BADGE.checking, BADGE.noData]).toEqual(['LIVE', 'CACHED', 'GHOST', 'CHECKING', 'NO DATA']);
  });

  it('the settings storage keys are the documented ones', () => {
    expect(SETTINGS_KEYS.subtitles).toBe('frankenet.settings.subtitles');
    expect(SETTINGS_KEYS.reduceFlashing).toBe('frankenet.settings.reduceFlashing');
  });
});

describe('style rules', () => {
  it('the display font is never used for the badge, the subtitles or the switch state text', () => {
    for (const sel of ['.fn-badge', '.fn-subtitles', '.fn-switch-state', '.fn-range-value']) {
      expect(rule(sel)).not.toContain('--fn-font-display');
    }
    expect(rule('.fn-badge')).toContain('--fn-font-body');
    expect(rule('.fn-subtitles')).toContain('--fn-font-body');
  });

  it('the subtitle text is at least the configured minimum size', () => {
    const m = /font-size:\s*([\d.]+)rem/.exec(rule('.fn-subtitles'));
    expect(m).not.toBeNull();
    expect(Number(m![1]) * 16).toBeGreaterThanOrEqual(UI_CONFIG.subtitles.minFontPx);
  });

  it('the subtitle bar does not block the pointer, and the smear blocks it only while active', () => {
    expect(rule('.fn-subtitles')).toContain('pointer-events: none');
    expect(rule('.fn-smear')).toContain('pointer-events: none');
    expect(rule('.fn-smear.is-active')).toContain('pointer-events: auto');
  });

  it('the cursor comes from one variable, written from the config hotspot', () => {
    expect(rule('.fn-ui, .fn-ui *')).toContain('var(--fn-cursor');
    const set = new Map<string, string>();
    applyTheme({ style: { setProperty: (k, v) => void set.set(k, v) } });
    expect(set.get('--fn-cursor')).toBe(cursorCss());
    expect(set.get('--fn-cursor')).toContain(`${UI_CONFIG.cursor.hotspotX} ${UI_CONFIG.cursor.hotspotY}`);
  });

  it('the title zoom is stepped, and is turned off under reduced motion', () => {
    expect(rule('.fn-zoom img')).toMatch(/steps\(/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.fn-zoom img \{ animation: none; \}/);
  });

  it('the game overlay lets clicks through to the canvas', () => {
    expect(rule('.fn-game-overlay')).toContain('pointer-events: none');
    expect(rule('#ui-root')).toContain('pointer-events: none');
  });
});
