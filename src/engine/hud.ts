import { UI } from './strings';

export interface HudTarget {
  prompt: string;
  lockedPrompt?: string;
  locked: boolean;
}

export interface HudInput {
  locked: boolean;
  target: HudTarget | null;
}

export interface HudState {
  crosshairVisible: boolean;
  clickToEnterVisible: boolean;
  promptVisible: boolean;
  /** Includes the "E" label unless the target is locked. Empty when hidden. */
  promptText: string;
}

/**
 * Pure HUD state. `locked` here means pointer lock is active.
 * Hide on lock loss, return on regain, nothing stored (decision D2).
 */
export function computeHud(input: HudInput): HudState {
  const { locked, target } = input;
  const promptVisible = locked && target !== null;
  let promptText = '';
  if (promptVisible && target) {
    promptText = target.locked
      ? (target.lockedPrompt ?? target.prompt)
      : `[${UI.interactKeyLabel}] ${target.prompt}`;
  }
  return {
    crosshairVisible: locked,
    clickToEnterVisible: !locked,
    promptVisible,
    promptText,
  };
}

/** Edge detector for the interact key: true only on the first non-repeat keydown. */
export class EKey {
  private held = false;

  onKeyDown(repeat: boolean): boolean {
    if (repeat) return false;
    this.held = true;
    return true;
  }

  onKeyUp(): void {
    this.held = false;
  }

  get isHeld(): boolean {
    return this.held;
  }
}
