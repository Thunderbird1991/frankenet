import { CONFIG } from './config';
import type { HudState } from './hud';
import { PALETTE } from './palette';
import { UI } from './strings';

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

const STYLE = `
.fn-hud { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: Georgia, 'Times New Roman', serif; }
.fn-hud-crosshair { position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px;
  border-radius: 50%; border: 3px solid ${hex(PALETTE.bone)}; box-shadow: 0 0 0 2px ${hex(PALETTE.bruisedPurple)}; display: none; }
.fn-hud-prompt { position: absolute; left: 50%; top: 58%; transform: translateX(-50%); display: none;
  font-size: ${Math.max(CONFIG.hud.minPromptPx, 22)}px; color: ${hex(PALETTE.bone)}; background: ${hex(PALETTE.bruisedPurple)};
  border: 3px solid ${hex(PALETTE.driedBlood)}; border-radius: 14px 18px 12px 16px; padding: 8px 18px; }
.fn-hud-enter { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: none;
  font-size: 32px; color: ${hex(PALETTE.bone)}; background: ${hex(PALETTE.driedBlood)};
  border: 4px solid ${hex(PALETTE.bruisedPurple)}; border-radius: 20px 14px 22px 16px; padding: 14px 30px; }
`;

/** Applies a pure HudState to three DOM elements. Writes only when the state changed. */
export class HudView {
  private readonly root: HTMLElement;
  private readonly crosshair: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly enter: HTMLElement;
  private readonly style: HTMLStyleElement;
  private prev: HudState | null = null;

  constructor(private readonly doc: Document = document) {
    this.style = doc.createElement('style');
    this.style.textContent = STYLE;
    doc.head.appendChild(this.style);

    this.root = doc.createElement('div');
    this.root.className = 'fn-hud';
    this.crosshair = this.add('fn-hud-crosshair');
    this.prompt = this.add('fn-hud-prompt');
    this.enter = this.add('fn-hud-enter');
    this.enter.textContent = UI.clickToEnter;
    doc.body.appendChild(this.root);
    this.apply({ crosshairVisible: false, clickToEnterVisible: true, promptVisible: false, promptText: '' });
  }

  apply(s: HudState): void {
    const p = this.prev;
    if (
      p &&
      p.crosshairVisible === s.crosshairVisible &&
      p.clickToEnterVisible === s.clickToEnterVisible &&
      p.promptVisible === s.promptVisible &&
      p.promptText === s.promptText
    ) {
      return;
    }
    this.prev = { ...s };
    this.crosshair.style.display = s.crosshairVisible ? 'block' : 'none';
    this.enter.style.display = s.clickToEnterVisible ? 'block' : 'none';
    this.prompt.style.display = s.promptVisible ? 'block' : 'none';
    this.prompt.textContent = s.promptText;
    // System cursor is hidden while pointer lock is active.
    this.doc.body.style.cursor = s.crosshairVisible ? 'none' : '';
  }

  /** Hides or shows the whole HUD. The body cursor follows the hidden state. */
  setHidden(hidden: boolean): void {
    this.root.style.display = hidden ? 'none' : '';
    if (hidden) this.doc.body.style.cursor = '';
    else this.doc.body.style.cursor = this.prev?.crosshairVisible ? 'none' : '';
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
    this.doc.body.style.cursor = '';
  }

  private add(className: string): HTMLElement {
    const el = this.doc.createElement('div');
    el.className = className;
    this.root.appendChild(el);
    return el;
  }
}
