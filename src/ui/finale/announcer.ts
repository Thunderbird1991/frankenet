/** A hidden aria-live region. The same text is not announced twice in a row (one announcement per phase). */
export class Announcer {
  readonly element: HTMLDivElement;
  private last = '';

  constructor(parent: HTMLElement, doc: Document) {
    const el = doc.createElement('div');
    el.className = 'fn-visually-hidden fn-finale-announcer';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('role', 'status');
    parent.appendChild(el);
    this.element = el;
  }

  announce(text: string): void {
    if (text === '' || text === this.last) return;
    this.last = text;
    this.element.textContent = text;
  }

  /** Allows the next announcement even if it repeats the last text (a restarted run). */
  reset(): void {
    this.last = '';
    this.element.textContent = '';
  }

  dispose(): void {
    this.element.remove();
  }
}
