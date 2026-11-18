import { FINALE_TEXT } from '../../floors/finale/strings';
import { ClayButton } from '../clayButton';
import { installTrap } from './focusTrap';
import { releasePointer } from './modeMark';

export interface UnavailableHandlers {
  onTryAgain(): void;
  onTitle(): void;
}

/**
 * Shown when no real Invalid announcement can be loaded. Focus starts on TRY AGAIN and stays inside.
 * Escape does nothing: there is no back action.
 */
export class UnavailablePanel {
  readonly element: HTMLDivElement;
  private readonly again: ClayButton;
  private readonly title: ClayButton;
  private readonly untrap: () => void;

  constructor(
    parent: HTMLElement,
    doc: Document,
    handlers: UnavailableHandlers,
  ) {
    const root = doc.createElement('div');
    root.className = 'fn-finale-layer fn-finale-unavailable-layer';

    const dialog = doc.createElement('div');
    dialog.className = 'fn-panel fn-finale-unavailable';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fn-finale-unavailable-text');

    const text = doc.createElement('p');
    text.id = 'fn-finale-unavailable-text';
    text.className = 'fn-panel-text';
    text.textContent = FINALE_TEXT.unavailable.panel;

    const row = doc.createElement('div');
    row.className = 'fn-finale-actions';
    this.again = new ClayButton({ label: FINALE_TEXT.unavailable.retry, onActivate: () => handlers.onTryAgain() }, doc);
    this.title = new ClayButton({ label: FINALE_TEXT.unavailable.title, onActivate: () => handlers.onTitle() }, doc);
    row.append(this.again.element, this.title.element);

    dialog.append(text, row);
    root.appendChild(dialog);
    parent.appendChild(root);
    this.element = root;
    releasePointer(doc);
    this.untrap = installTrap(dialog, doc);
    this.again.focus();
  }

  dispose(): void {
    this.untrap();
    this.again.destroy();
    this.title.destroy();
    this.element.remove();
  }
}
