import { ASSETS } from '../assets';
import { ClayButton } from '../clayButton';
import { UI_CONFIG } from '../config';
import { BUTTONS, TITLE } from '../strings';
import type { ScreenState } from '../screenState';
import { createBackdrop } from './backdrop';
import { DataModeBadge, type BadgeSource } from './dataModeBadge';
import type { UiScreen } from './loadingScreen';
import { ClaySwitch } from './switch';

export interface TitleActions {
  onStart(): void;
  onPossessed(): void;
  onQuit(): void;
  onToggleTour(): void;
  onSettings(): void;
}

/**
 * The title screen: stepped 2% zoom on the mansion, the three clay buttons, the Judge Tour
 * switch, the data-mode badge and SETTINGS. Tab order: START, POSSESSED, QUIT, tour, SETTINGS.
 */
export class TitleScreen implements UiScreen {
  readonly element: HTMLElement;
  private readonly start: ClayButton;
  private readonly possessed: ClayButton;
  private readonly quit: ClayButton;
  private readonly tour: ClaySwitch;
  private readonly settings: ClayButton;
  private readonly badge: DataModeBadge;
  private readonly notice: HTMLParagraphElement;

  constructor(
    actions: TitleActions,
    badgeSource: BadgeSource,
    initial: Pick<ScreenState, 'judgeTour' | 'notice'>,
    doc: Document = document,
  ) {
    const el = doc.createElement('section');
    el.className = 'fn-screen fn-title';
    el.setAttribute('aria-label', TITLE.name);
    el.lang = 'en';

    const backdrop = createBackdrop(doc, 'title');
    backdrop.classList.add('fn-zoom');
    const z = UI_CONFIG.titleZoom;
    backdrop.style.setProperty('--fn-zoom-from', String(z.from));
    backdrop.style.setProperty('--fn-zoom-to', String(z.to));
    backdrop.style.setProperty('--fn-zoom-seconds', `${z.seconds}s`);
    backdrop.style.setProperty('--fn-zoom-steps', String(Math.round(z.seconds * 12))); // 12 FPS steps

    const h1 = doc.createElement('h1');
    h1.className = 'fn-visually-hidden';
    h1.textContent = TITLE.name;

    const menu = doc.createElement('nav');
    menu.className = 'fn-menu';
    menu.setAttribute('aria-label', TITLE.name);
    const b = UI_CONFIG.buttons;
    this.start = new ClayButton(
      { label: BUTTONS.start, images: ASSETS.buttons.start, maxWidthPx: b.startMaxWidthPx, onActivate: actions.onStart },
      doc,
    );
    this.possessed = new ClayButton(
      { label: BUTTONS.possessed, images: ASSETS.buttons.possessed, maxWidthPx: b.possessedMaxWidthPx, onActivate: actions.onPossessed },
      doc,
    );
    this.quit = new ClayButton(
      { label: BUTTONS.quit, images: ASSETS.buttons.quit, maxWidthPx: b.quitMaxWidthPx, onActivate: actions.onQuit },
      doc,
    );
    this.tour = new ClaySwitch(doc, TITLE.judgeTour, initial.judgeTour, () => actions.onToggleTour());
    menu.append(this.start.element, this.possessed.element, this.quit.element, this.tour.element);

    this.notice = doc.createElement('p');
    this.notice.className = 'fn-notice';
    this.notice.setAttribute('role', 'alert');
    this.notice.hidden = true;

    const corner = doc.createElement('div');
    corner.className = 'fn-title-badge';
    this.badge = new DataModeBadge(badgeSource, doc);
    corner.appendChild(this.badge.element);

    this.settings = new ClayButton({ label: BUTTONS.settings, onActivate: actions.onSettings }, doc);
    const settingsHolder = doc.createElement('div');
    settingsHolder.className = 'fn-title-settings';
    settingsHolder.appendChild(this.settings.element);

    // DOM order is Tab order: menu first, then the settings button, then the badge.
    el.append(backdrop, h1, menu, this.notice, settingsHolder, corner);
    this.element = el;
    this.update(initial);
  }

  /** Focus goes to START EXORCISM once the screen is in the page. */
  activate(): void {
    this.start.focus();
  }

  /** Brings the Judge Tour switch and the notice up to date. */
  update(state: Pick<ScreenState, 'judgeTour' | 'notice'>): void {
    this.tour.set(state.judgeTour);
    this.notice.textContent = state.notice ?? '';
    this.notice.hidden = state.notice === null;
  }

  focusSettings(): void {
    this.settings.focus();
  }

  dispose(): void {
    this.start.destroy();
    this.possessed.destroy();
    this.quit.destroy();
    this.tour.dispose();
    this.settings.destroy();
    this.badge.dispose();
    this.element.remove();
  }
}
