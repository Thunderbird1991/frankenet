import type { CardId, CardView, Floor2HudView, Floor2UiPort, HudBadge } from '../../floors/floor2/deps';
import { ASSETS } from '../assets';
import { ClayButton } from '../clayButton';
import { Announcer } from '../finale/announcer';
import { installTrap } from '../finale/focusTrap';
import { releasePointer } from '../finale/modeMark';
import './floor2.css';

const BADGE_ICON: Readonly<Record<HudBadge, string>> = {
  LIVE: '<circle cx="8" cy="8" r="5" fill="currentColor"/>',
  CACHED: '<rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor"/>',
  HISTORICAL_GHOST:
    '<path d="M3 14V7a5 5 0 0 1 10 0v7l-2-1.5L9.5 14 8 12.5 6.5 14 5 12.5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
};
const BADGE_KIND: Readonly<Record<HudBadge, string>> = { LIVE: 'live', CACHED: 'cached', HISTORICAL_GHOST: 'ghost' };

const UNAVAILABLE_TEXT = 'No outage could be read and no saved one exists. No number is invented. The door is open.';

function svg(inner: string): string {
  return `<svg viewBox="0 0 16 16" width="18" height="18" focusable="false">${inner}</svg>`;
}

/**
 * The DOM side of Floor 2 (`Floor2UiPort`): HUD badge with the candle values, the Tarot card overlay with a focus trap,
 * and the unavailable dialog. The overlay is resolved lazily on every call. `dispose()` removes everything this object
 * added and leaves it ready for the next mount. Every percent shown carries the provenance badge word.
 */
export class Floor2Ui implements Floor2UiPort {
  private root: HTMLDivElement | null = null;
  private badge: HTMLDivElement | null = null;
  private label: HTMLDivElement | null = null;
  private candles: HTMLUListElement | null = null;
  private loading: HTMLDivElement | null = null;
  private mistakes: HTMLDivElement | null = null;
  private announcer: Announcer | null = null;
  private cards: { element: HTMLElement; untrap: () => void; buttons: HTMLButtonElement[]; offEsc: () => void } | null = null;
  private panel: { element: HTMLElement; untrap: () => void; buttons: ClayButton[] } | null = null;

  constructor(
    private readonly overlay: () => HTMLElement | null,
    private readonly doc: Document,
  ) {}

  setHud(v: Floor2HudView): void {
    this.ensure();
    if (!this.badge || !this.label || !this.candles || !this.loading || !this.mistakes) return;

    this.loading.hidden = v.loadingText === null;
    this.loading.textContent = v.loadingText ?? '';

    this.badge.replaceChildren();
    this.badge.hidden = v.badge === null;
    if (v.badge !== null) {
      const el = this.doc.createElement('span');
      el.className = 'fn-badge';
      el.dataset['kind'] = BADGE_KIND[v.badge];
      const icon = this.doc.createElement('span');
      icon.className = 'fn-badge-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = svg(BADGE_ICON[v.badge]);
      const text = this.doc.createElement('span');
      text.textContent = v.badge;
      el.append(icon, text);
      this.badge.appendChild(el);
      if (v.capturedAt !== null) {
        const when = this.doc.createElement('span');
        when.className = 'fn-floor2-captured';
        when.textContent = `captured ${v.capturedAt}`;
        this.badge.appendChild(when);
      }
    }

    // The label also carries the badge word, so the entity and start time are never shown without provenance.
    this.label.hidden = v.label === null;
    this.label.textContent = v.label === null || v.badge === null ? (v.label ?? '') : `${v.label} \u00b7 ${v.badge}`;

    this.candles.replaceChildren();
    this.candles.hidden = v.candles.length === 0;
    for (const c of v.candles) {
      const li = this.doc.createElement('li');
      li.textContent =
        c.pct === null
          ? `${c.name}: no signal`
          : `${c.name}: ${c.pct}% of its normal${v.badge !== null ? ` \u00b7 ${v.badge}` : ''}`;
      this.candles.appendChild(li);
    }

    this.mistakes.hidden = v.mistakes === 0;
    this.mistakes.textContent = `Mistakes: ${v.mistakes}`;
  }

  showCards(cards: readonly CardView[], onPick: (id: CardId) => void, onDismiss?: () => void): void {
    this.hideCards();
    const parent = this.overlay();
    if (parent === null) return;
    const layer = this.doc.createElement('div');
    layer.className = 'fn-finale-layer fn-floor2-cards-layer';
    const dialog = this.doc.createElement('div');
    dialog.className = 'fn-panel fn-floor2-cards';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fn-floor2-cards-title');
    const title = this.doc.createElement('p');
    title.id = 'fn-floor2-cards-title';
    title.className = 'fn-panel-text';
    title.textContent = 'Place one Tarot card on the planchette.';
    const row = this.doc.createElement('div');
    row.className = 'fn-floor2-card-row';
    const buttons: HTMLButtonElement[] = [];
    for (const c of cards) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'fn-floor2-card';
      b.dataset['burned'] = String(c.burned);
      // The art (decorative: the card name under it says everything). If the file is missing the card is text only.
      const art = this.doc.createElement('img');
      art.className = 'fn-floor2-card-art';
      art.alt = '';
      art.decoding = 'async';
      art.draggable = false;
      art.src = ASSETS.art.tarot[c.id];
      art.addEventListener('error', () => art.remove());
      const name = this.doc.createElement('strong');
      name.textContent = c.burned ? `${c.title} (burned)` : c.title;
      const desc = this.doc.createElement('span');
      desc.textContent = c.description;
      b.append(art, name, desc);
      if (c.burned) b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', () => {
        if (c.burned) return;
        onPick(c.id);
      });
      buttons.push(b);
      row.appendChild(b);
    }
    const hint = this.doc.createElement('p');
    hint.className = 'fn-floor2-cards-hint';
    hint.textContent = 'Esc to close, E to reopen';
    dialog.append(title, row, hint);
    layer.appendChild(dialog);
    parent.appendChild(layer);
    releasePointer(this.doc);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && onDismiss) {
        e.preventDefault();
        onDismiss();
      }
    };
    this.doc.addEventListener('keydown', onKey);
    this.cards = {
      element: layer,
      untrap: installTrap(dialog, this.doc),
      buttons,
      offEsc: () => this.doc.removeEventListener('keydown', onKey),
    };
    (buttons.find((b) => b.getAttribute('aria-disabled') !== 'true') ?? buttons[0])?.focus();
  }

  hideCards(): void {
    if (!this.cards) return;
    this.cards.untrap();
    this.cards.offEsc();
    this.cards.element.remove();
    this.cards = null;
  }

  announce(text: string): void {
    const parent = this.overlay();
    if (parent === null) return;
    this.announcer ??= new Announcer(parent, this.doc);
    this.announcer.announce(text);
  }

  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void {
    this.hideUnavailable();
    const parent = this.overlay();
    if (parent === null) return;
    const layer = this.doc.createElement('div');
    layer.className = 'fn-finale-layer fn-finale-unavailable-layer';
    const dialog = this.doc.createElement('div');
    dialog.className = 'fn-panel fn-finale-unavailable';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fn-floor2-unavailable-text');
    const text = this.doc.createElement('p');
    text.id = 'fn-floor2-unavailable-text';
    text.className = 'fn-panel-text';
    text.textContent = UNAVAILABLE_TEXT;
    const row = this.doc.createElement('div');
    row.className = 'fn-finale-actions';
    const again = new ClayButton({ label: 'TRY AGAIN', onActivate: () => h.onTryAgain() }, this.doc);
    const title = new ClayButton({ label: 'BACK TO TITLE', onActivate: () => h.onTitle() }, this.doc);
    row.append(again.element, title.element);
    dialog.append(text, row);
    layer.appendChild(dialog);
    parent.appendChild(layer);
    releasePointer(this.doc);
    this.panel = { element: layer, untrap: installTrap(dialog, this.doc), buttons: [again, title] };
    again.focus();
  }

  hideUnavailable(): void {
    if (!this.panel) return;
    this.panel.untrap();
    for (const b of this.panel.buttons) b.destroy();
    this.panel.element.remove();
    this.panel = null;
  }

  dispose(): void {
    this.hideCards();
    this.hideUnavailable();
    this.root?.remove();
    this.announcer?.dispose();
    this.root = null;
    this.badge = null;
    this.label = null;
    this.candles = null;
    this.loading = null;
    this.mistakes = null;
    this.announcer = null;
  }

  private ensure(): void {
    if (this.root) return;
    const parent = this.overlay();
    if (parent === null) return;
    const root = this.doc.createElement('div');
    root.className = 'fn-floor2-hud';

    this.badge = this.doc.createElement('div');
    this.badge.className = 'fn-floor2-badge';
    this.badge.hidden = true;

    this.label = this.doc.createElement('div');
    this.label.className = 'fn-floor2-label';
    this.label.setAttribute('role', 'status');
    this.label.hidden = true;

    this.candles = this.doc.createElement('ul');
    this.candles.className = 'fn-floor2-candles';
    this.candles.setAttribute('aria-label', 'Candle readings');
    this.candles.hidden = true;

    this.loading = this.doc.createElement('div');
    this.loading.className = 'fn-floor2-loading';
    this.loading.setAttribute('role', 'status');
    this.loading.hidden = true;

    this.mistakes = this.doc.createElement('div');
    this.mistakes.className = 'fn-floor2-mistakes';
    this.mistakes.hidden = true;

    root.append(this.badge, this.label, this.candles, this.loading, this.mistakes);
    parent.appendChild(root);
    this.root = root;
  }
}
