// Small DOM helpers for the Possessed screen. User text goes in only through textContent.

import type { Stamp } from '../../possessed/deps';

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

const BADGE_ICON = { LIVE_STREAM: '●', CACHED_SNAPSHOT: '▣', HISTORICAL_GHOST: '☠' } as const;

/** A provenance badge: icon plus the badge name. Cached and ghost values also show source and capturedAt. */
export function badge(doc: Document, stamp: Stamp | null): HTMLElement {
  if (stamp === null) return el(doc, 'span', 'fn-badge fn-poss-badge', 'no data');
  const span = el(doc, 'span', 'fn-badge fn-poss-badge');
  span.dataset['kind'] = stamp.badge === 'LIVE_STREAM' ? 'live' : stamp.badge === 'CACHED_SNAPSHOT' ? 'cached' : 'ghost';
  const icon = el(doc, 'span', 'fn-badge-icon', BADGE_ICON[stamp.badge]);
  icon.setAttribute('aria-hidden', 'true');
  span.append(icon, doc.createTextNode(` ${stamp.badge}`));
  if (stamp.badge !== 'LIVE_STREAM') {
    span.title = `${stamp.source}, captured ${stamp.capturedAt}`;
    span.append(el(doc, 'span', 'fn-poss-stamp', ` captured ${stamp.capturedAt} from ${stamp.source}`));
  } else {
    span.append(el(doc, 'span', 'fn-poss-stamp', ` ${stamp.capturedAt}`));
  }
  return span;
}

/** A status line shown while a station loads. */
export function statusLine(doc: Document, text: string): HTMLElement {
  return el(doc, 'p', 'fn-poss-status', text);
}

/** A failure message with a Try again button. `retryButton` is built by the caller (ClayButton). */
export function failureBlock(doc: Document, message: string, retryButton: HTMLElement): HTMLElement {
  const box = el(doc, 'div', 'fn-poss-failure');
  box.setAttribute('role', 'status');
  box.append(el(doc, 'p', 'fn-poss-status', message), retryButton);
  return box;
}

import { ClayButton } from '../clayButton';
import type { ClayButtonOptions } from '../clayButton';

/** Owns the ClayButtons of one re-rendered area, so each is destroyed (its document listener removed) before the next render. */
export class ButtonScope {
  private readonly buttons: ClayButton[] = [];
  constructor(private readonly doc: Document) {}

  make(opts: ClayButtonOptions): ClayButton {
    const b = new ClayButton(opts, this.doc);
    this.buttons.push(b);
    return b;
  }

  destroyAll(): void {
    for (const b of this.buttons) b.destroy();
    this.buttons.length = 0;
  }
}
