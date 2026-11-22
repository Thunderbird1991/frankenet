import { ASSETS } from '../assets';
import { ClayButton } from '../clayButton';
import { BUTTONS, TITLE } from '../strings';
import type { ScreenState } from '../screenState';
import { nextMenuIndex } from '../titleBackdropPlan';
import { playUiSound } from '../uiAudio';
import type { BadgeSource } from './dataModeBadge';
import type { UiScreen } from './loadingScreen';
import { ClaySwitch } from './switch';
import { TitleBackdrop } from './titleBackdrop';
import { TitleBadge } from './titleBadge';

export interface TitleActions {
  onStart(): void;
  onPossessed(): void;
  onQuit(): void;
  onToggleTour(): void;
  onSettings(): void;
}

/** The part of the SettingsStore the title needs: the flashing setting, live. */
export interface TitleSettingsSource {
  get(): { readonly reduceFlashing: boolean };
  subscribe(fn: () => void): () => void;
}

/**
 * The title screen: storm video backdrop (poster when flashing is off or the video fails), the
 * FRANKENET sign, the tagline, the three clay buttons at one width, the Judge Tour sign with its
 * ON/OFF switch, the data-mode badge and SETTINGS. Arrow keys move through the menu, Enter activates.
 * Tab order: START, POSSESSED, QUIT, tour, SETTINGS.
 */
export class TitleScreen implements UiScreen {
  readonly element: HTMLElement;
  private readonly start: ClayButton;
  private readonly possessed: ClayButton;
  private readonly quit: ClayButton;
  private readonly tour: ClaySwitch;
  private readonly settings: ClayButton;
  private readonly badge: TitleBadge;
  private readonly backdrop: TitleBackdrop;
  private readonly notice: HTMLParagraphElement;
  private readonly menuItems: readonly HTMLElement[];
  private readonly removers: Array<() => void> = [];

  constructor(
    actions: TitleActions,
    badgeSource: BadgeSource,
    initial: Pick<ScreenState, 'judgeTour' | 'notice'>,
    doc: Document = document,
    flashing?: TitleSettingsSource,
  ) {
    const el = doc.createElement('section');
    el.className = 'fn-screen fn-title';
    el.setAttribute('aria-label', TITLE.name);
    el.lang = 'en';

    this.backdrop = new TitleBackdrop(doc, flashing?.get().reduceFlashing ?? false);
    if (flashing) {
      const off = flashing.subscribe(() => this.backdrop.setReduceFlashing(flashing.get().reduceFlashing));
      this.removers.push(off);
    }

    const vignette = doc.createElement('div');
    vignette.className = 'fn-title-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    // The h1 is the accessible name. It becomes visible clay text when the logo image fails.
    const h1 = doc.createElement('h1');
    h1.className = 'fn-visually-hidden';
    h1.textContent = TITLE.name;

    const logo = doc.createElement('img');
    logo.className = 'fn-title-logo';
    logo.alt = '';
    logo.draggable = false;
    logo.decoding = 'async';
    logo.src = ASSETS.logo;
    const onLogoError = (): void => {
      logo.remove();
      h1.className = 'fn-title-logo-text clay-text clay-text--horror';
    };
    logo.addEventListener('error', onLogoError);
    this.removers.push(() => logo.removeEventListener('error', onLogoError));

    const tagline = doc.createElement('p');
    tagline.className = 'fn-tagline';
    tagline.textContent = TITLE.tagline;

    const menu = doc.createElement('nav');
    menu.className = 'fn-menu';
    menu.setAttribute('aria-label', TITLE.name);
    const hooks = { onHover: () => playUiSound('hover'), onPress: () => playUiSound('press') };
    this.start = new ClayButton({ label: BUTTONS.start, image: ASSETS.buttons.start, onActivate: actions.onStart, ...hooks }, doc);
    this.possessed = new ClayButton(
      { label: BUTTONS.possessed, image: ASSETS.buttons.possessed, onActivate: actions.onPossessed, ...hooks },
      doc,
    );
    this.quit = new ClayButton({ label: BUTTONS.quit, image: ASSETS.buttons.quit, onActivate: actions.onQuit, ...hooks }, doc);
    menu.append(this.start.element, this.possessed.element, this.quit.element);

    const judge = doc.createElement('div');
    judge.className = 'fn-judge-row';
    this.tour = new ClaySwitch(doc, TITLE.judgeTour, initial.judgeTour, () => actions.onToggleTour(), ASSETS.judgeTourSign, hooks);
    judge.appendChild(this.tour.element);

    this.menuItems = [this.start.element, this.possessed.element, this.quit.element, this.tour.element];
    const onKey = (e: Event): void => {
      const k = e as KeyboardEvent;
      if (k.altKey || k.ctrlKey || k.metaKey) return;
      const at = this.menuItems.findIndex((n) => n === doc.activeElement);
      if (at < 0) return;
      const next = nextMenuIndex(k.key, at, this.menuItems.length);
      if (next === null) return;
      k.preventDefault();
      this.menuItems[next]?.focus();
    };
    el.addEventListener('keydown', onKey);
    this.removers.push(() => el.removeEventListener('keydown', onKey));

    // One 16:9 stage that scales like background-size: cover. Children are placed in % of the stage.
    const stage = doc.createElement('div');
    stage.className = 'fn-title-stage';
    const left = doc.createElement('div');
    left.className = 'fn-title-left';
    left.append(logo, h1, tagline, menu);
    stage.append(left, judge);

    this.notice = doc.createElement('p');
    this.notice.className = 'fn-notice';
    this.notice.setAttribute('role', 'alert');
    this.notice.hidden = true;

    const corner = doc.createElement('div');
    corner.className = 'fn-title-badge';
    this.badge = new TitleBadge(badgeSource, doc);
    corner.appendChild(this.badge.element);

    this.settings = new ClayButton({ label: BUTTONS.settings, onActivate: actions.onSettings, ...hooks }, doc);
    // Inline SVG gear until ui/icon-gear.png exists. The plate label is hidden in CSS.
    const gear = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    gear.setAttribute('viewBox', '0 0 24 24');
    gear.setAttribute('class', 'fn-gear');
    gear.setAttribute('aria-hidden', 'true');
    // Teeth: a thick dashed ring. Body: a disc. Bolt: an orange centre dot.
    const ring = (r: string, attrs: Record<string, string>): SVGCircleElement => {
      const c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', r);
      for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v);
      return c;
    };
    gear.append(
      ring('8.6', { fill: 'none', stroke: '#8a8790', 'stroke-width': '3', 'stroke-dasharray': '3.4 3.4' }),
      ring('6.6', { fill: '#8a8790' }),
      ring('2.4', { fill: '#f08a24' }),
    );
    this.settings.element.appendChild(gear);
    const settingsHolder = doc.createElement('div');
    settingsHolder.className = 'fn-title-settings';
    settingsHolder.appendChild(this.settings.element);

    // DOM order is Tab order: the left column first, then the settings button, then the badge.
    el.append(this.backdrop.element, vignette, stage, this.notice, settingsHolder, corner);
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
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.start.destroy();
    this.possessed.destroy();
    this.quit.destroy();
    this.tour.dispose();
    this.settings.destroy();
    this.badge.dispose();
    this.backdrop.dispose(); // pauses and releases the video
    this.element.remove();
  }
}
