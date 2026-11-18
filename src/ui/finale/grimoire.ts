import type { Provenance } from '../../adapters';
import type { GrimoireView } from '../../floors/finale/deps';
import type { CauseChoice } from '../../floors/finale/possession';
import { FINALE_TEXT } from '../../floors/finale/strings';
import { ClayButton } from '../clayButton';
import { toDataMode, type BadgeState } from '../dataMode';
import { DataModeBadge } from '../screens/dataModeBadge';
import { BUTTONS } from '../strings';
import { trapTab } from './focusTrap';

export interface GrimoireHandlers {
  onChoose(c: CauseChoice): void;
  onClose(): void;
}

const CHECK_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

const SEALS: ReadonlyArray<{ choice: CauseChoice; label: string }> = [
  { choice: 'wrong-origin', label: FINALE_TEXT.grimoire.sealWrongOrigin },
  { choice: 'too-specific', label: FINALE_TEXT.grimoire.sealTooSpecific },
];

interface SealRef {
  choice: CauseChoice;
  button: HTMLButtonElement;
  mark: HTMLSpanElement;
}

/**
 * The Grimoire: a modal dialog with the ROA page, the announcement page, the footer and the two seals.
 * Takes `doc` and the overlay root as parameters. Focus moves in on open and returns to the opener on close.
 */
export class Grimoire {
  private root: HTMLDivElement | null = null;
  private seals: SealRef[] = [];
  private badges: DataModeBadge[] = [];
  private closeButton: ClayButton | null = null;
  private opener: HTMLElement | null = null;
  private view: GrimoireView | null = null;
  private handlers: GrimoireHandlers | null = null;
  private dialog: HTMLElement | null = null;

  constructor(
    private readonly parent: HTMLElement,
    private readonly doc: Document,
  ) {}

  get isOpen(): boolean {
    return this.root !== null;
  }

  open(view: GrimoireView, handlers: GrimoireHandlers): void {
    if (this.root !== null) {
      this.update(view);
      return;
    }
    const doc = this.doc;
    this.opener = doc.activeElement as HTMLElement | null;
    this.view = view;
    this.handlers = handlers;

    const wrap = doc.createElement('div');
    wrap.className = 'fn-modal-backdrop fn-finale-grimoire-backdrop';
    const dialog = doc.createElement('div');
    dialog.className = 'fn-panel fn-finale-grimoire';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fn-finale-grimoire-title');
    this.dialog = dialog;

    const h = doc.createElement('h2');
    h.id = 'fn-finale-grimoire-title';
    h.className = 'fn-panel-title fn-finale-display';
    h.textContent = FINALE_TEXT.grimoire.title;
    dialog.appendChild(h);

    const pages = doc.createElement('div');
    pages.className = 'fn-finale-pages';
    pages.append(this.buildRoaPage(view), this.buildAnnouncementPage(view));
    dialog.appendChild(pages);

    const sealRow = doc.createElement('div');
    sealRow.className = 'fn-finale-seals';
    sealRow.setAttribute('role', 'group');
    sealRow.setAttribute('aria-label', FINALE_TEXT.grimoire.sealsLabel);
    this.seals = SEALS.map(({ choice, label }) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'fn-finale-seal';
      button.dataset['choice'] = choice;
      const icon = doc.createElement('span');
      icon.className = 'fn-finale-seal-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = CHECK_ICON;
      const text = doc.createElement('span');
      text.className = 'fn-finale-seal-label fn-finale-display';
      text.textContent = label;
      const mark = doc.createElement('span');
      mark.className = 'fn-finale-correct-label';
      mark.textContent = FINALE_TEXT.grimoire.correctAnswer;
      mark.hidden = true;
      button.append(icon, text, mark);
      button.addEventListener('click', this.onSealClick);
      sealRow.appendChild(button);
      return { choice, button, mark };
    });
    dialog.appendChild(sealRow);

    const footer = doc.createElement('div');
    footer.className = 'fn-finale-grimoire-footer';
    const footText = doc.createElement('p');
    footText.className = 'fn-finale-footer-text';
    footText.textContent = view.footer;
    footer.appendChild(footText);
    if (view.pages.beaconNote !== null) {
      const note = doc.createElement('p');
      note.className = 'fn-finale-beacon-note';
      note.textContent = view.pages.beaconNote;
      footer.appendChild(note);
    }
    dialog.appendChild(footer);

    this.closeButton = new ClayButton({ label: BUTTONS.close, onActivate: () => this.handlers?.onClose() }, doc);
    dialog.appendChild(this.closeButton.element);

    wrap.appendChild(dialog);
    this.parent.appendChild(wrap);
    this.root = wrap;
    doc.addEventListener('keydown', this.onKey, true);
    this.renderSeals(view);
    const first = this.seals[0];
    if (first) first.button.focus();
    else this.closeButton.focus();
  }

  /** Refreshes the seals and the highlight. The pages are rebuilt only when they changed. */
  update(view: GrimoireView): void {
    if (this.root === null || this.handlers === null) return;
    if (this.view !== null && this.view.pages !== view.pages) {
      const handlers = this.handlers;
      this.teardown(false);
      this.open(view, handlers);
      return;
    }
    this.view = view;
    this.renderSeals(view);
  }

  close(): void {
    if (this.root === null) return;
    this.teardown(true);
  }

  dispose(): void {
    this.teardown(false);
  }

  private teardown(restoreFocus: boolean): void {
    if (this.root === null) return;
    this.doc.removeEventListener('keydown', this.onKey, true);
    for (const s of this.seals) s.button.removeEventListener('click', this.onSealClick);
    this.seals = [];
    for (const b of this.badges) b.dispose();
    this.badges = [];
    this.closeButton?.destroy();
    this.closeButton = null;
    this.root.remove();
    this.root = null;
    this.dialog = null;
    this.view = null;
    this.handlers = null;
    const opener = this.opener;
    this.opener = null;
    if (restoreFocus && opener !== null && opener.isConnected) opener.focus();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.dialog === null) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.handlers?.onClose();
    } else if (e.key === 'Tab') {
      trapTab(e, this.dialog, this.doc);
    }
  };

  private readonly onSealClick = (e: Event): void => {
    const found = this.seals.find((s) => s.button === e.currentTarget);
    if (found) this.handlers?.onChoose(found.choice);
  };

  private renderSeals(view: GrimoireView): void {
    for (const s of this.seals) {
      s.button.setAttribute('aria-pressed', view.chosen === s.choice ? 'true' : 'false');
      const correct = view.highlight === s.choice;
      s.button.dataset['correct'] = correct ? 'true' : 'false';
      s.mark.hidden = !correct;
    }
  }

  private buildPage(title: string, provenance: Provenance): { page: HTMLElement; list: HTMLDListElement } {
    const doc = this.doc;
    const page = doc.createElement('section');
    page.className = 'fn-finale-page';
    const head = doc.createElement('div');
    head.className = 'fn-finale-page-head';
    const h = doc.createElement('h3');
    h.className = 'fn-finale-page-title fn-finale-display';
    h.textContent = title;
    head.append(h, this.provenanceBadge(provenance));
    const list = doc.createElement('dl');
    list.className = 'fn-finale-facts';
    page.append(head, list);
    return { page, list };
  }

  private provenanceBadge(p: Provenance): HTMLElement {
    const state: BadgeState = { kind: 'mode', mode: toDataMode(p.badge), provenance: p };
    const badge = new DataModeBadge({ state, subscribe: () => () => undefined }, this.doc);
    // The tooltip names the source and the exact capture time (ISO 8601 UTC).
    const tip = `${badge.element.textContent ?? ''}. ${FINALE_TEXT.autopsy.source}: ${p.source}. ${FINALE_TEXT.autopsy.captured}: ${p.capturedAt}`;
    badge.element.title = tip;
    badge.element.setAttribute('aria-label', tip);
    this.badges.push(badge);
    return badge.element;
  }

  private fact(list: HTMLDListElement, label: string, value: string): void {
    const dt = this.doc.createElement('dt');
    dt.textContent = label;
    const dd = this.doc.createElement('dd');
    dd.className = 'fn-finale-number';
    dd.textContent = value;
    list.append(dt, dd);
  }

  private buildRoaPage(view: GrimoireView): HTMLElement {
    const roa = view.pages.roa;
    const { page, list } = this.buildPage(FINALE_TEXT.grimoire.roaTitle, roa.provenance);
    if (roa.notReported) {
      const p = this.doc.createElement('p');
      p.className = 'fn-finale-not-reported';
      p.textContent = FINALE_TEXT.grimoire.roaNotReported;
      page.appendChild(p);
      return page;
    }
    if (roa.prefix !== null) this.fact(list, FINALE_TEXT.grimoire.prefixLabel, roa.prefix);
    if (roa.authorizedAsn !== null) this.fact(list, FINALE_TEXT.grimoire.originLabel, roa.authorizedAsn);
    if (roa.maxLength !== null) this.fact(list, FINALE_TEXT.grimoire.maxLengthLabel, roa.maxLength);
    if (roa.moreCount !== null) {
      const more = this.doc.createElement('p');
      more.className = 'fn-finale-more';
      more.textContent = FINALE_TEXT.grimoire.more(roa.moreCount);
      page.appendChild(more);
    }
    return page;
  }

  private buildAnnouncementPage(view: GrimoireView): HTMLElement {
    const a = view.pages.announcement;
    const { page, list } = this.buildPage(FINALE_TEXT.grimoire.possessionTitle, a.provenance);
    this.fact(list, FINALE_TEXT.grimoire.prefixLabel, a.prefix);
    this.fact(list, FINALE_TEXT.grimoire.originLabel, a.asn);
    this.fact(list, FINALE_TEXT.grimoire.lengthLabel, a.length);
    if (view.pages.causeNote !== null) {
      const note = this.doc.createElement('p');
      note.className = 'fn-finale-cause-note';
      note.textContent = view.pages.causeNote;
      page.appendChild(note);
    }
    return page;
  }
}
