import { PALETTE } from '../engine/palette';
import { ASSETS, cssUrl, cursorCss } from './assets';
import { UI_CONFIG } from './config';

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Colour tokens. Charcoal is the UI neutral listed in the art-style steering. */
export const COLORS = Object.freeze({
  charcoal: '#1c1a1f',
  amber: hex(PALETTE.amberCandle),
  bone: hex(PALETTE.bone),
  blood: hex(PALETTE.driedBlood),
  purple: hex(PALETTE.bruisedPurple),
} as const);

/**
 * Font roles. System stacks for now. The display role is for titles and button labels only,
 * never for telemetry, badges or subtitles.
 */
export const FONTS = Object.freeze({
  display: "Georgia, 'Times New Roman', serif",
  body: "system-ui, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  mono: "ui-monospace, 'Cascadia Mono', Consolas, 'Courier New', monospace",
} as const);

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return 0;
  const n = parseInt(m[1] as string, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Writes the tokens as CSS custom properties on `root`. */
export function applyTheme(root: { style: { setProperty(name: string, value: string): void } }): void {
  const set = (k: string, v: string): void => root.style.setProperty(k, v);
  set('--fn-charcoal', COLORS.charcoal);
  set('--fn-amber', COLORS.amber);
  set('--fn-bone', COLORS.bone);
  set('--fn-blood', COLORS.blood);
  set('--fn-purple', COLORS.purple);
  set('--fn-font-display', FONTS.display);
  set('--fn-font-body', FONTS.body);
  set('--fn-font-mono', FONTS.mono);
  set('--fn-cursor', cursorCss());
  // Overlay art. A custom property holding url() is not fetched until an element uses it, so these cost nothing at the title.
  set('--fn-art-autopsy', cssUrl(ASSETS.art.autopsy));
  set('--fn-art-grimoire', cssUrl(ASSETS.art.grimoire));
  set('--fn-art-scroll', cssUrl(ASSETS.art.scroll));
  set('--fn-art-ending', cssUrl(ASSETS.art.endingDawn));
  set('--fn-hover-scale', String(UI_CONFIG.buttons.hoverScale));
}
