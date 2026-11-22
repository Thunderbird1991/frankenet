import { TARGETS, type Target } from '../../floors/floor1/config';
import type { HopCard, LanternState } from '../../floors/floor1/corridorModel';
import type { Floor1HudView, Floor1UiPort, HudBadge } from '../../floors/floor1/deps';
import { ClayButton } from '../clayButton';
import { Announcer } from '../finale/announcer';
import { installTrap } from '../finale/focusTrap';
import { releasePointer } from '../finale/modeMark';

const BADGE_ICON: Readonly<Record<HudBadge, string>> = {
  LIVE: '<circle cx="8" cy="8" r="5" fill="currentColor"/>',
  CACHED: '<rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor"/>',
  HISTORICAL_GHOST:
    '<path d="M3 14V7a5 5 0 0 1 10 0v7l-2-1.5L9.5 14 8 12.5 6.5 14 5 12.5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
};

const BADGE_KIND: Readonly<Record<HudBadge, string>> = { LIVE: 'live', CACHED: 'cached', HISTORICAL_GHOST: 'ghost' };

/** One icon per lantern state, so the state is never shown by colour alone. */
const STATE_ICON: Readonly<Record<LanternState, string>> = {
  steady: '<circle cx="8" cy="8" r="4.5" fill="currentColor"/>',
  flicker: '<path d="M8 2c1 3 4 4 4 7.5A4 4 0 0 1 4 9.5C4 7 6 6 6 4.5 7 5 7.5 4 8 2z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  strobe: '<path d="M9 1L3 9h4l-1 6 7-9H9z" fill="currentColor"/>',
  dark: '<circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2"/>',
};

const UNAVAILABLE_TEXT = 'The roads could not be measured and no saved road exists. No hop is invented.';

function svg(inner: string): string {
  return `<svg viewBox="0 0 16 16" width="18" height="18" focusable="false">${inner}</svg>`;
}

/**
 * The DOM side of Floor 1 (`Floor1UiPort`). The overlay is resolved lazily on every call, so a floor mounted
 * before the overlay exists simply has no HUD. `dispose()` removes everything this object added and leaves it
 * ready for the next mount.
 */
export class Floor1Ui implements Floor1UiPort {
  private root: HTMLDivElement | null = null;
  private badge: HTMLDivElement | null = null;
  private loading: HTMLDivElement | null = null;
  private notice: HTMLDivElement | null = null;
  private choice: HTMLDivElement | null = null;
  private choiceButtons = new Map<Target, HTMLButtonElement>();
  private choiceHandler: ((t: Target) => void) | null = null;
  private card: HTMLDivElement | null = null;
  private announcer: Announcer | null = null;
  private panel: { element: HTMLElement; untrap: () => void; buttons: ClayButton[] } | null = null;

  constructor(
    private readonly overlay: () => HTMLElement | null,
    private readonly doc: Document,
  ) {}

  setHud(v: Floor1HudView): void {
    this.ensure();
    if (!this.badge || !this.loading || !this.notice) return;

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
      text.textContent = `${v.target} \u00b7 ${v.badge}`;
      el.append(icon, text);
      this.badge.appendChild(el);
      if (v.capturedAt !== null) {
        const when = this.doc.createElement('span');
        when.className = 'fn-floor1-captured';
        when.textContent = `captured ${v.capturedAt}`;
        this.badge.appendChild(when);
      }
    }

    this.notice.hidden = v.notice === null;
    this.notice.textContent = v.notice ?? '';
  }

  setTargetChoice(selected: Target, enabled: boolean, onPick: (t: Target) => void): void {
    this.ensure();
    this.choiceHandler = onPick;
    for (const [t, btn] of this.choiceButtons) {
      btn.setAttribute('aria-checked', String(t === selected));
      btn.disabled = !enabled;
      btn.dataset['selected'] = String(t === selected);
    }
  }

  showHopCard(card: HopCard | null): void {
    this.ensure();
    if (!this.card) return;
    this.card.replaceChildren();
    this.card.hidden = card === null;
    if (card === null) return;
    const head = this.doc.createElement('div');
    head.className = 'fn-floor1-card-head';
    const icon = this.doc.createElement('span');
    icon.className = 'fn-floor1-state-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.dataset['state'] = card.state;
    icon.innerHTML = svg(STATE_ICON[card.state]);
    const title = this.doc.createElement('strong');
    title.textContent = `Hop ${card.hop}`;
    head.append(icon, title);
    const rows = this.doc.createElement('dl');
    rows.className = 'fn-floor1-card-rows';
    const add = (k: string, val: string): void => {
      const dt = this.doc.createElement('dt');
      dt.textContent = k;
      const dd = this.doc.createElement('dd');
      dd.textContent = val;
      rows.append(dt, dd);
    };
    add('Address', card.address);
    add('ASN', card.asnText);
    add('Round trip', card.rttText);
    add('State', card.stateText);
    this.card.append(head, rows);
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
    dialog.setAttribute('aria-labelledby', 'fn-floor1-unavailable-text');
    const text = this.doc.createElement('p');
    text.id = 'fn-floor1-unavailable-text';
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
    this.hideUnavailable();
    this.root?.remove();
    this.announcer?.dispose();
    this.root = null;
    this.badge = null;
    this.loading = null;
    this.notice = null;
    this.choice = null;
    this.choiceButtons = new Map();
    this.choiceHandler = null;
    this.card = null;
    this.announcer = null;
  }

  private ensure(): void {
    if (this.root) return;
    const parent = this.overlay();
    if (parent === null) return;
    const root = this.doc.createElement('div');
    root.className = 'fn-floor1-hud';

    this.badge = this.doc.createElement('div');
    this.badge.className = 'fn-floor1-badge';
    this.badge.hidden = true;

    this.loading = this.doc.createElement('div');
    this.loading.className = 'fn-floor1-loading';
    this.loading.setAttribute('role', 'status');
    this.loading.hidden = true;

    this.notice = this.doc.createElement('div');
    this.notice.className = 'fn-floor1-notice';
    this.notice.setAttribute('role', 'status');
    this.notice.hidden = true;

    this.choice = this.doc.createElement('div');
    this.choice.className = 'fn-floor1-choice';
    this.choice.setAttribute('role', 'radiogroup');
    this.choice.setAttribute('aria-label', 'Traceroute target');
    for (const t of TARGETS) {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'fn-floor1-choice-btn';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.setAttribute('aria-label', `Trace the roads to ${t}`);
      b.textContent = t;
      b.addEventListener('click', () => this.choiceHandler?.(t));
      this.choiceButtons.set(t, b);
      this.choice.appendChild(b);
    }

    this.card = this.doc.createElement('div');
    this.card.className = 'fn-floor1-card';
    this.card.hidden = true;

    root.append(this.badge, this.loading, this.notice, this.choice, this.card);
    parent.appendChild(root);
    this.root = root;
  }
}
