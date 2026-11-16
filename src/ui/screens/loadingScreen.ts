import { LOADING } from '../strings';
import { createBackdrop } from './backdrop';

/** A screen the App can mount: a node, an `activate` after it is in the DOM, and `dispose`. */
export interface UiScreen {
  readonly element: HTMLElement;
  activate(): void;
  dispose(): void;
}

/**
 * The loading screen: the loading-mansion backdrop, a status line and a stepped (12 FPS) clay
 * indicator. Its numbers are real counts, never an invented percentage.
 */
export class LoadingScreen implements UiScreen {
  readonly element: HTMLElement;
  private readonly status: HTMLParagraphElement;

  constructor(doc: Document = document, initialStatus: string = LOADING.game) {
    const el = doc.createElement('section');
    el.className = 'fn-screen fn-loading';
    el.setAttribute('aria-busy', 'true');
    el.setAttribute('aria-label', 'Loading');

    const panel = doc.createElement('div');
    panel.className = 'fn-loading-panel';

    const dots = doc.createElement('div');
    dots.className = 'fn-dots';
    dots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) dots.appendChild(doc.createElement('span'));

    this.status = doc.createElement('p');
    this.status.className = 'fn-loading-status';
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');
    this.status.textContent = initialStatus;

    panel.append(dots, this.status);
    el.append(createBackdrop(doc, 'loading'), panel);
    this.element = el;
  }

  activate(): void {
    // Nothing to focus: the screen has no controls.
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** Real counts from the preload counter. */
  setProgress(settled: number, total: number): void {
    this.setStatus(LOADING.boot(settled, total));
  }

  dispose(): void {
    this.element.remove();
  }
}
