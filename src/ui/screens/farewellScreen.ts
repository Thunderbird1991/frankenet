import { FAREWELL } from '../strings';
import type { UiScreen } from './loadingScreen';

/** Black screen with the Doctor's goodbye. The text is announced once the screen is in the page. */
export class FarewellScreen implements UiScreen {
  readonly element: HTMLElement;
  private readonly text: HTMLParagraphElement;

  constructor(doc: Document = document) {
    const el = doc.createElement('section');
    el.className = 'fn-screen fn-farewell';
    el.setAttribute('aria-label', 'Farewell');
    this.text = doc.createElement('p');
    this.text.className = 'fn-farewell-text';
    this.text.setAttribute('role', 'status');
    this.text.setAttribute('aria-live', 'assertive');
    el.appendChild(this.text);
    this.element = el;
  }

  /** The region is already in the page, so filling it now is announced. */
  activate(): void {
    this.text.textContent = FAREWELL;
  }

  dispose(): void {
    this.element.remove();
  }
}
