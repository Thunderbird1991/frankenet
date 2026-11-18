import { FINALE_TEXT } from '../../floors/finale/strings';
import { ClayButton } from '../clayButton';
import { installTrap } from './focusTrap';
import { releasePointer } from './modeMark';

export interface BadEndingHandlers {
  onRetry(): void;
  onTitle(): void;
}

/**
 * The bad ending: a dark layer with the CSS world-map stand-in (class `fn-finale-map`, no strobe) and, after
 * `showButtons()`, two Plate_Buttons. A clay world-map asset can replace the content of `.fn-finale-map` later
 * without touching the controller. Escape does nothing: there is no back action.
 */
export class BadEnding {
  readonly element: HTMLDivElement;
  readonly map: HTMLDivElement;
  private readonly actions: HTMLDivElement;
  private readonly retry: ClayButton;
  private readonly title: ClayButton;
  private untrap: (() => void) | null = null;
  private shown = false;

  constructor(
    parent: HTMLElement,
    private readonly doc: Document,
    handlers: BadEndingHandlers,
  ) {
    const root = doc.createElement('div');
    root.className = 'fn-finale-layer fn-finale-bad';

    this.map = doc.createElement('div');
    this.map.className = 'fn-finale-map';
    this.map.setAttribute('role', 'img');
    this.map.setAttribute('aria-label', FINALE_TEXT.badEnding.mapLabel);
    const grid = doc.createElement('div');
    grid.className = 'fn-finale-map-grid';
    grid.setAttribute('aria-hidden', 'true');
    const spread = doc.createElement('div');
    spread.className = 'fn-finale-map-spread';
    spread.setAttribute('aria-hidden', 'true');
    this.map.append(grid, spread);

    this.actions = doc.createElement('div');
    this.actions.className = 'fn-finale-actions';
    this.actions.hidden = true;
    this.retry = new ClayButton({ label: FINALE_TEXT.badEnding.retry, onActivate: () => handlers.onRetry() }, doc);
    this.title = new ClayButton({ label: FINALE_TEXT.badEnding.title, onActivate: () => handlers.onTitle() }, doc);
    this.actions.append(this.retry.element, this.title.element);

    root.append(this.map, this.actions);
    parent.appendChild(root);
    this.element = root;
  }

  get buttonsShown(): boolean {
    return this.shown;
  }

  /** The two buttons appear and stay until one is activated. Focus goes to TRY THE FINALE AGAIN. */
  showButtons(): void {
    if (this.shown) return;
    this.shown = true;
    this.actions.hidden = false;
    releasePointer(this.doc);
    this.untrap = installTrap(this.element, this.doc);
    this.retry.focus();
  }

  dispose(): void {
    this.untrap?.();
    this.untrap = null;
    this.retry.destroy();
    this.title.destroy();
    this.element.remove();
  }
}
