import type { ProvenanceBadge } from '../../adapters';
import { toDataMode, type DataMode } from '../dataMode';
import { BADGE } from '../strings';

const ICONS: Readonly<Record<DataMode, string>> = {
  LIVE: '<circle cx="8" cy="8" r="5" fill="currentColor"/>',
  CACHED: '<rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor"/>',
  GHOST:
    '<path d="M3 14V7a5 5 0 0 1 10 0v7l-2-1.5L9.5 14 8 12.5 6.5 14 5 12.5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
};

const TEXT: Readonly<Record<DataMode, string>> = { LIVE: BADGE.live, CACHED: BADGE.cached, GHOST: BADGE.ghost };

/** The words LIVE, CACHED or GHOST, so a mode is never shown by colour or icon alone. */
export function modeText(mode: DataMode): string {
  return TEXT[mode];
}

/**
 * An inline mode mark: an icon plus the mode text, as one element. Used by the dawn ticker and the Autopsy table.
 * Takes `doc` as a parameter.
 */
export function createModeMark(doc: Document, badge: ProvenanceBadge): HTMLSpanElement {
  const mode = toDataMode(badge);
  const el = doc.createElement('span');
  el.className = 'fn-finale-mode';
  el.dataset['kind'] = mode.toLowerCase();
  const icon = doc.createElement('span');
  icon.className = 'fn-finale-mode-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" focusable="false">${ICONS[mode]}</svg>`;
  const text = doc.createElement('span');
  text.className = 'fn-finale-mode-text';
  text.textContent = modeText(mode);
  el.append(icon, text);
  return el;
}

/** Releases pointer lock so the player can reach a button with the mouse. Safe when no lock is held. */
export function releasePointer(doc: Document): void {
  try {
    if (doc.pointerLockElement) doc.exitPointerLock();
  } catch {
    // Not available here. The player can still use the keyboard.
  }
}
