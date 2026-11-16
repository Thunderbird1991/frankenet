import { ClayButton } from '../clayButton';
import { BUTTONS, POSSESSED_PLACEHOLDER } from '../strings';
import { createBackdrop } from './backdrop';
import type { UiScreen } from './loadingScreen';

/** The "Is your network possessed?" placeholder: a Doctor line and a BACK button. */
export class PlaceholderScreen implements UiScreen {
  readonly element: HTMLElement;
  private readonly back: ClayButton;

  constructor(onBack: () => void, doc: Document = document) {
    const el = doc.createElement('section');
    el.className = 'fn-screen fn-placeholder';
    el.setAttribute('aria-label', BUTTONS.possessed);

    const panel = doc.createElement('div');
    panel.className = 'fn-panel';
    const line = doc.createElement('p');
    line.className = 'fn-panel-text';
    line.textContent = POSSESSED_PLACEHOLDER.line;
    this.back = new ClayButton({ label: BUTTONS.back, onActivate: onBack }, doc);
    panel.append(line, this.back.element);

    el.append(createBackdrop(doc, 'loading'), panel);
    this.element = el;
  }

  activate(): void {
    this.back.focus();
  }

  dispose(): void {
    this.back.destroy();
    this.element.remove();
  }
}
