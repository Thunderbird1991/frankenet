/** Screen fade used by floor transitions. */
export interface Fader {
  fadeOut(seconds: number): Promise<void>;
  fadeIn(seconds: number): Promise<void>;
}

/** Resolves at once. Used when no DOM is available. */
export const instantFader: Fader = {
  fadeOut: () => Promise.resolve(),
  fadeIn: () => Promise.resolve(),
};

/** A black full-screen div that fades with a CSS transition. */
export class DomFader implements Fader {
  private readonly el: HTMLDivElement;

  constructor(private readonly doc: Document = document) {
    this.el = doc.createElement('div');
    this.el.style.cssText =
      'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:20;';
    doc.body.appendChild(this.el);
  }

  fadeOut(seconds: number): Promise<void> {
    return this.to(1, seconds);
  }

  fadeIn(seconds: number): Promise<void> {
    return this.to(0, seconds);
  }

  dispose(): void {
    this.el.remove();
  }

  private to(opacity: number, seconds: number): Promise<void> {
    this.el.style.transition = `opacity ${seconds}s linear`;
    // Force a style flush so the transition starts from the current value.
    void this.el.offsetWidth;
    this.el.style.opacity = String(opacity);
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}
