import { INITIAL_BUTTON, reduceButton, visualOf, type ButtonEvent, type ButtonState, type Visual } from './button';
import { UI_CONFIG } from './config';
import { BUTTONS } from './strings';

export interface ClayButtonOptions {
  /** The accessible name. Also the text of a Plate_Button. */
  label: string;
  /** The one image of an Image_Button (label baked in). Leave out for a Plate_Button. Hover and pressed are CSS only. */
  image?: string;
  maxWidthPx?: number;
  onActivate(): void;
  /** Sound hooks (clay squish on hover, clay thud on press). */
  onHover?(): void;
  onPress?(): void;
}

let plateUrl: string | null = null;
let nextId = 0;

/** Set once the optional blank plate image has loaded. Plate buttons then use it, else CSS draws the plate. */
export function setPlateImage(url: string | null): void {
  plateUrl = url;
}

/**
 * The reusable clay button: a real <button> with an image or a CSS plate. Activation is the
 * native click event, so Enter, Space and "release outside does not click" come from the browser.
 * The state logic in button.ts only decides what the button looks like.
 */
export class ClayButton {
  readonly element: HTMLButtonElement;
  private state: ButtonState = INITIAL_BUTTON;
  private visual: Visual = 'idle';
  private img: HTMLImageElement | null = null;
  private readonly describedBy: HTMLSpanElement;
  private readonly removers: Array<() => void> = [];

  constructor(
    private readonly opts: ClayButtonOptions,
    private readonly doc: Document = document,
  ) {
    const el = doc.createElement('button');
    this.element = el;
    el.type = 'button';
    el.className = 'fn-btn';
    el.setAttribute('aria-label', opts.label);
    el.style.setProperty('--fn-hover-scale', String(UI_CONFIG.buttons.hoverScale));
    if (opts.maxWidthPx !== undefined) el.style.maxWidth = `${opts.maxWidthPx}px`;

    this.describedBy = doc.createElement('span');
    this.describedBy.className = 'fn-visually-hidden';
    this.describedBy.id = `fn-btn-desc-${nextId++}`;
    this.describedBy.textContent = BUTTONS.unavailable;

    if (opts.image) this.buildImage(opts.image);
    else this.buildPlate();

    this.listen(el, 'pointerenter', () => {
      this.apply({ type: 'pointerenter' });
      opts.onHover?.();
    });
    this.listen(el, 'pointerleave', () => this.apply({ type: 'pointerleave' }));
    this.listen(el, 'pointerdown', () => {
      this.apply({ type: 'pointerdown' });
      if (!this.state.disabled) opts.onPress?.();
    });
    this.listen(el, 'pointercancel', () => this.apply({ type: 'pointerup' }));
    // A press released outside the button must still clear the pressed look.
    this.listen(doc, 'pointerup', () => this.apply({ type: 'pointerup' }));
    this.listen(el, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      this.apply({ type: 'keydown', key: k.key, repeat: k.repeat });
      if ((k.key === 'Enter' || k.key === ' ') && !k.repeat && !this.state.disabled) opts.onPress?.();
    });
    this.listen(el, 'keyup', (e) => this.apply({ type: 'keyup', key: (e as KeyboardEvent).key }));
    this.listen(el, 'focus', () => this.apply({ type: 'focus', visible: this.isFocusVisible() }));
    this.listen(el, 'blur', () => this.apply({ type: 'blur' }));
    this.listen(el, 'click', () => {
      if (!this.state.disabled) opts.onActivate();
    });

    this.render();
  }

  setDisabled(value: boolean): void {
    this.apply({ type: 'disabled', value });
    const el = this.element;
    if (value) {
      el.setAttribute('aria-disabled', 'true');
      if (!this.describedBy.parentNode) el.appendChild(this.describedBy);
      el.setAttribute('aria-describedby', this.describedBy.id);
    } else {
      el.removeAttribute('aria-disabled');
      el.removeAttribute('aria-describedby');
      this.describedBy.remove();
    }
  }

  focus(): void {
    this.element.focus();
  }

  /** Removes the node and every listener this button added. */
  destroy(): void {
    for (const r of this.removers) r();
    this.removers.length = 0;
    this.element.remove();
  }

  private apply(e: ButtonEvent): void {
    const next = reduceButton(this.state, e);
    if (next === this.state) return;
    this.state = next;
    this.render();
  }

  private render(): void {
    const v = visualOf(this.state);
    if (v === this.visual && this.element.dataset['visual'] !== undefined) return;
    this.visual = v;
    this.element.dataset['visual'] = v; // CSS draws hover, pressed and disabled from this attribute
  }

  private buildImage(src: string): void {
    const img = this.doc.createElement('img');
    img.alt = ''; // the label is baked into the image, the button has the accessible name
    img.draggable = false;
    img.decoding = 'async';
    img.setAttribute('src', src);
    this.listen(img, 'error', () => this.switchToPlate());
    this.img = img;
    this.element.appendChild(img);
  }

  private switchToPlate(): void {
    this.img?.remove();
    this.img = null;
    this.buildPlate();
    this.render();
  }

  private buildPlate(): void {
    this.element.classList.add('fn-plate');
    if (plateUrl) {
      // border-image plate: the rounded ends keep their size, the middle stretches (docs/TITLE_REDO.md).
      this.element.classList.add('fn-plate--image');
      this.element.style.setProperty('--fn-plate-url', `url(${plateUrl})`);
    }
    const text = this.doc.createElement('span');
    text.className = 'fn-plate-label';
    text.textContent = this.opts.label;
    text.setAttribute('aria-hidden', 'true'); // the button's aria-label already names it
    this.element.appendChild(text);
  }

  private isFocusVisible(): boolean {
    try {
      return this.element.matches(':focus-visible');
    } catch {
      return false;
    }
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.removers.push(() => target.removeEventListener(type, fn));
  }
}
