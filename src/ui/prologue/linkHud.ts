const LINK_ICON =
  '<svg viewBox="0 0 16 16" width="20" height="20" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';

/** The LINK UP text of the HUD, with an icon so colour is not the only signal. */
export class LinkHud {
  readonly element: HTMLDivElement;

  constructor(parent: HTMLElement, doc: Document, text: string) {
    const el = doc.createElement('div');
    el.className = 'fn-prologue-link';
    el.setAttribute('role', 'status');
    const icon = doc.createElement('span');
    icon.className = 'fn-prologue-link-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = LINK_ICON;
    const label = doc.createElement('span');
    label.className = 'fn-prologue-link-text';
    label.textContent = text;
    el.append(icon, label);
    parent.appendChild(el);
    this.element = el;
  }

  dispose(): void {
    this.element.remove();
  }
}
