import type { FinaleHudView } from '../../floors/finale/deps';
import { FINALE_TEXT } from '../../floors/finale/strings';
import { ClayButton } from '../clayButton';
import type { BadgeState } from '../dataMode';
import { DataModeBadge, type BadgeSource } from '../screens/dataModeBadge';

/** A badge source the HUD pushes into. */
class BadgeFeed implements BadgeSource {
  state: BadgeState = { kind: 'checking' };
  private readonly listeners = new Set<(s: BadgeState) => void>();
  subscribe(fn: (s: BadgeState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  push(s: BadgeState): void {
    this.state = s;
    for (const fn of [...this.listeners]) fn(s);
  }
}

function sameBadge(a: BadgeState, b: BadgeState): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'no-data' && b.kind === 'no-data') return a.detail === b.detail;
  if (a.kind === 'mode' && b.kind === 'mode') {
    return (
      a.mode === b.mode &&
      a.provenance.source === b.provenance.source &&
      a.provenance.capturedAt === b.provenance.capturedAt &&
      a.provenance.note === b.provenance.note
    );
  }
  return true;
}

const ALERT_ICON =
  '<svg viewBox="0 0 16 16" width="18" height="18" focusable="false"><path d="M8 1.5l7 12.5H1z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 6v4" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="12" r="0.9" fill="currentColor"/></svg>';
const STRAP_WHOLE =
  '<svg viewBox="0 0 16 16" width="18" height="18" focusable="false"><rect x="2" y="6" width="12" height="4" fill="currentColor"/></svg>';
const STRAP_BROKEN =
  '<svg viewBox="0 0 16 16" width="18" height="18" focusable="false"><path d="M2 6h4l1 2-1 2H2zM14 6h-4l-1 2 1 2h4z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

export interface FinaleHudDeps {
  onSkip(): void;
}

/**
 * The Finale HUD. `render` writes only what changed since the last call, so a 60 FPS caller costs
 * nothing when the view is the same. Takes `doc` and the overlay root as parameters.
 */
export class FinaleHud {
  readonly element: HTMLDivElement;
  private readonly feed = new BadgeFeed();
  private readonly badge: DataModeBadge;
  private readonly alertEl: HTMLDivElement;
  private readonly alertText: HTMLSpanElement;
  private readonly cachedEl: HTMLSpanElement;
  private readonly resultEl: HTMLDivElement;
  private readonly resultText: HTMLSpanElement;
  private readonly resultDetail: HTMLSpanElement;
  private readonly straps: HTMLSpanElement[] = [];
  private readonly holdEl: HTMLDivElement;
  private readonly holdFill: HTMLDivElement;
  private readonly holdLabel: HTMLSpanElement;
  private readonly holdValue: HTMLSpanElement;
  private readonly skip: ClayButton;

  private lastBadge: BadgeState | null = null;
  private lastAlertText: string | null | undefined;
  private lastAlertCached: boolean | undefined;
  private lastResultText: string | null | undefined;
  private lastResultDetail: string | null | undefined;
  private lastStraps = -1;
  private lastHold = -1;
  private lastSkip: boolean | undefined;

  constructor(parent: HTMLElement, doc: Document, deps: FinaleHudDeps) {
    const root = doc.createElement('div');
    root.className = 'fn-finale-hud';

    // The Finale's stream is RIPE RIS Live, so its live badge names the source.
    this.badge = new DataModeBadge(this.feed, doc, {
      label: (s) => (s.kind === 'mode' && s.mode === 'LIVE' ? FINALE_TEXT.hud.liveBadge : null),
    });
    this.badge.element.classList.add('fn-finale-badge');

    this.alertEl = doc.createElement('div');
    this.alertEl.className = 'fn-finale-alert';
    this.alertEl.setAttribute('role', 'alert');
    this.alertEl.hidden = true;
    const alertIcon = doc.createElement('span');
    alertIcon.className = 'fn-finale-alert-icon';
    alertIcon.setAttribute('aria-hidden', 'true');
    alertIcon.innerHTML = ALERT_ICON;
    this.alertText = doc.createElement('span');
    this.alertText.className = 'fn-finale-alert-text';
    this.cachedEl = doc.createElement('span');
    this.cachedEl.className = 'fn-finale-cached-tag';
    this.cachedEl.textContent = FINALE_TEXT.hud.cachedTag;
    this.cachedEl.hidden = true;
    this.alertEl.append(alertIcon, this.alertText, this.cachedEl);

    this.resultEl = doc.createElement('div');
    this.resultEl.className = 'fn-finale-result';
    this.resultEl.setAttribute('role', 'status');
    this.resultEl.hidden = true;
    this.resultText = doc.createElement('span');
    this.resultText.className = 'fn-finale-result-text';
    this.resultDetail = doc.createElement('span');
    this.resultDetail.className = 'fn-finale-result-detail';
    this.resultEl.append(this.resultText, this.resultDetail);

    const strapRow = doc.createElement('div');
    strapRow.className = 'fn-finale-straps';
    for (let i = 0; i < 3; i++) {
      const s = doc.createElement('span');
      s.className = 'fn-finale-strap';
      s.setAttribute('role', 'img');
      this.straps.push(s);
      strapRow.appendChild(s);
    }

    this.holdEl = doc.createElement('div');
    this.holdEl.className = 'fn-finale-hold';
    this.holdEl.setAttribute('role', 'progressbar');
    this.holdEl.setAttribute('aria-valuemin', '0');
    this.holdEl.setAttribute('aria-valuemax', '100');
    this.holdEl.hidden = true;
    this.holdLabel = doc.createElement('span');
    this.holdLabel.className = 'fn-finale-hold-label';
    this.holdLabel.textContent = FINALE_TEXT.hud.holdBar;
    this.holdEl.setAttribute('aria-label', FINALE_TEXT.hud.holdBar);
    const track = doc.createElement('div');
    track.className = 'fn-finale-hold-track';
    this.holdFill = doc.createElement('div');
    this.holdFill.className = 'fn-finale-hold-fill';
    track.appendChild(this.holdFill);
    this.holdValue = doc.createElement('span');
    this.holdValue.className = 'fn-finale-hold-value';
    this.holdEl.append(this.holdLabel, track, this.holdValue);

    this.skip = new ClayButton({ label: FINALE_TEXT.hud.skip, onActivate: () => deps.onSkip() }, doc);
    this.skip.element.classList.add('fn-finale-skip');
    this.skip.element.hidden = true;

    root.append(this.badge.element, this.alertEl, this.resultEl, strapRow, this.holdEl, this.skip.element);
    parent.appendChild(root);
    this.element = root;
    this.render({
      badge: this.feed.state,
      alert: null,
      result: null,
      strapsBroken: 0,
      hold: null,
      skipVisible: false,
    });
  }

  render(v: FinaleHudView): void {
    if (this.lastBadge === null || !sameBadge(this.lastBadge, v.badge)) {
      this.lastBadge = v.badge;
      this.feed.push(v.badge);
    }

    const alertText = v.alert === null ? null : v.alert.text;
    if (alertText !== this.lastAlertText) {
      this.lastAlertText = alertText;
      this.alertEl.hidden = alertText === null;
      this.alertText.textContent = alertText ?? '';
    }
    const cached = v.alert !== null && v.alert.cached;
    if (cached !== this.lastAlertCached) {
      this.lastAlertCached = cached;
      this.cachedEl.hidden = !cached;
    }

    const resultText = v.result === null ? null : v.result.text;
    if (resultText !== this.lastResultText) {
      this.lastResultText = resultText;
      this.resultEl.hidden = resultText === null;
      this.resultText.textContent = resultText ?? '';
    }
    const detail = v.result === null ? null : v.result.detail;
    if (detail !== this.lastResultDetail) {
      this.lastResultDetail = detail;
      this.resultDetail.textContent = detail ?? '';
    }

    if (v.strapsBroken !== this.lastStraps) {
      this.lastStraps = v.strapsBroken;
      this.straps.forEach((s, i) => {
        const broken = i < v.strapsBroken;
        s.dataset['broken'] = broken ? 'true' : 'false';
        s.innerHTML = broken ? STRAP_BROKEN : STRAP_WHOLE;
        s.setAttribute('aria-label', broken ? FINALE_TEXT.hud.strapBroken : FINALE_TEXT.hud.strapWhole);
      });
    }

    const floored = v.hold === null ? -1 : Math.floor(v.hold.percent);
    const hold = v.hold === null ? -1 : Number.isFinite(floored) ? Math.min(100, Math.max(0, floored)) : 0;
    if (hold !== this.lastHold) {
      this.lastHold = hold;
      this.holdEl.hidden = hold < 0;
      if (hold >= 0) {
        this.holdEl.setAttribute('aria-valuenow', String(hold));
        this.holdFill.style.width = `${hold}%`;
        this.holdValue.textContent = `${hold}%`;
      }
    }

    if (v.skipVisible !== this.lastSkip) {
      this.lastSkip = v.skipVisible;
      this.skip.element.hidden = !v.skipVisible;
    }
  }

  dispose(): void {
    this.badge.dispose();
    this.skip.destroy();
    this.element.remove();
  }
}
