import { FINALE_CONFIG } from '../../floors/finale/config';
import type { DawnView } from '../../floors/finale/dawn';
import { FINALE_TEXT } from '../../floors/finale/strings';
import type { TickerItem } from '../../floors/finale/ticker';
import { ClayButton } from '../clayButton';
import { createModeMark, releasePointer } from './modeMark';

export interface DawnEndingDeps {
  onSkip(): void;
}

/**
 * The dawn: dawn picture, a green cable strip, the sign letters, a stepped camera rise and the
 * ticker of real prefixes. Everything shown comes from the pure `dawnState` view. `update` writes only what
 * changed, and the camera rise has `cameraRiseSteps` steps over the whole dawn, far below 12 writes a second.
 * SKIP stays until `dispose()`.
 */
export class DawnEnding {
  readonly element: HTMLDivElement;
  private readonly scene: HTMLDivElement;
  private readonly letters: HTMLSpanElement[] = [];
  private readonly ticker: HTMLDivElement;
  private readonly list: HTMLUListElement;
  private readonly skip: ClayButton;

  private lastLit = -1;
  private lastRise = -1;
  private lastCue = -1;
  private lastTickerKey = '';
  private lastShowTicker: boolean | undefined;

  constructor(
    parent: HTMLElement,
    private readonly doc: Document,
    deps: DawnEndingDeps,
  ) {
    const root = doc.createElement('div');
    root.className = 'fn-finale-layer fn-finale-dawn';

    this.scene = doc.createElement('div');
    this.scene.className = 'fn-finale-dawn-scene';
    // The good-ending picture (ending-dawn-mansion.webp) is a CSS background with a dark scrim over it, so the sign letters,
    // the ticker and the SKIP button stay readable. If the file is missing the layer stays black.
    const backdrop = doc.createElement('div');
    backdrop.className = 'fn-finale-dawn-backdrop fn-finale-dawn-art';
    backdrop.setAttribute('aria-hidden', 'true');

    const cable = doc.createElement('div');
    cable.className = 'fn-finale-cable';
    cable.setAttribute('aria-hidden', 'true');

    const sign = doc.createElement('div');
    sign.className = 'fn-finale-sign fn-finale-display';
    sign.setAttribute('role', 'img');
    sign.setAttribute('aria-label', FINALE_CONFIG.dawn.sign);
    for (const ch of FINALE_CONFIG.dawn.sign) {
      const span = doc.createElement('span');
      span.className = 'fn-finale-sign-letter';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = ch;
      this.letters.push(span);
      sign.appendChild(span);
    }
    this.scene.append(backdrop, cable, sign);

    this.ticker = doc.createElement('div');
    this.ticker.className = 'fn-finale-ticker';
    this.ticker.setAttribute('role', 'region');
    this.ticker.setAttribute('aria-label', FINALE_TEXT.dawn.tickerLabel);
    this.ticker.hidden = true;
    this.list = doc.createElement('ul');
    this.list.className = 'fn-finale-ticker-list';
    this.ticker.appendChild(this.list);

    this.skip = new ClayButton({ label: FINALE_TEXT.hud.skip, onActivate: () => deps.onSkip() }, doc);
    this.skip.element.classList.add('fn-finale-skip', 'fn-finale-dawn-skip');

    root.append(this.scene, this.ticker, this.skip.element);
    parent.appendChild(root);
    this.element = root;
    releasePointer(doc);
    this.update(
      { cue: 0, litLetters: 0, cameraRise: 0, showTicker: false },
      [],
    );
  }

  update(view: DawnView, items: readonly TickerItem[]): void {
    if (view.cue !== this.lastCue) {
      this.lastCue = view.cue;
      this.element.dataset['cue'] = String(view.cue);
    }

    const lit = Math.max(0, Math.min(this.letters.length, view.litLetters));
    if (lit !== this.lastLit) {
      this.lastLit = lit;
      this.letters.forEach((l, i) => l.classList.toggle('is-lit', i < lit));
    }

    if (view.cameraRise !== this.lastRise) {
      this.lastRise = view.cameraRise;
      this.scene.style.setProperty('--fn-dawn-rise', String(view.cameraRise));
    }

    const show = view.showTicker && items.length > 0;
    if (show !== this.lastShowTicker) {
      this.lastShowTicker = show;
      this.ticker.hidden = !show;
    }
    const key = items.map((i) => `${i.kind}|${i.badge}|${i.text}`).join(',');
    if (key !== this.lastTickerKey) {
      this.lastTickerKey = key;
      this.renderTicker(items);
    }
  }

  dispose(): void {
    this.skip.destroy();
    this.element.remove();
  }

  private renderTicker(items: readonly TickerItem[]): void {
    const doc = this.doc;
    this.list.textContent = '';
    for (const item of items) {
      const li = doc.createElement('li');
      li.className = 'fn-finale-ticker-item';
      const prefix = doc.createElement('span');
      prefix.className = 'fn-finale-number';
      prefix.textContent = item.text;
      const kind = doc.createElement('span');
      kind.className = 'fn-finale-ticker-kind';
      kind.textContent = item.kind === 'announce' ? FINALE_TEXT.dawn.announced : FINALE_TEXT.dawn.withdrawn;
      li.append(prefix, kind, createModeMark(doc, item.badge));
      this.list.appendChild(li);
    }
  }
}
