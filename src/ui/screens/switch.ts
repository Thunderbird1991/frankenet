import { ClayButton } from '../clayButton';
import { TITLE } from '../strings';

/**
 * A switch drawn as a clay plate: role="switch" with aria-checked, and the words ON or OFF as
 * text next to the label, so the state is never shown by colour alone.
 */
export class ClaySwitch {
  private readonly button: ClayButton;
  private readonly stateText: HTMLSpanElement;
  private checked: boolean;

  constructor(
    doc: Document,
    label: string,
    initial: boolean,
    private readonly onToggle: (next: boolean) => void,
    image?: string,
    hooks: { onHover?(): void; onPress?(): void } = {},
  ) {
    this.checked = initial;
    this.button = new ClayButton(
      { label, ...(image ? { image } : {}), ...hooks, onActivate: () => this.onToggle(!this.checked) },
      doc,
    );
    const el = this.button.element;
    el.setAttribute('role', 'switch');
    el.classList.add('fn-switch');
    if (image) el.classList.add('fn-switch--sign');
    this.stateText = doc.createElement('span');
    this.stateText.className = 'fn-switch-state';
    this.stateText.setAttribute('aria-hidden', 'true'); // aria-checked carries the state
    el.appendChild(this.stateText);
    this.render();
  }

  get element(): HTMLButtonElement {
    return this.button.element;
  }

  /** The caller owns the state. Call this after a toggle was accepted. */
  set(checked: boolean): void {
    this.checked = checked;
    this.render();
  }

  focus(): void {
    this.button.focus();
  }

  dispose(): void {
    this.button.destroy();
  }

  private render(): void {
    this.element.setAttribute('aria-checked', String(this.checked));
    this.element.dataset['checked'] = String(this.checked);
    this.stateText.textContent = this.checked ? TITLE.on : TITLE.off;
  }
}
