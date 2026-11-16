import type { ButtonImages } from './assets';

export type Visual = 'idle' | 'hover' | 'pressed' | 'disabled';

export interface ButtonState {
  hover: boolean;
  pointerDown: boolean;
  /** Enter or Space is held down. */
  keyDown: boolean;
  focusVisible: boolean;
  disabled: boolean;
}

export type ButtonEvent =
  | { type: 'pointerenter' }
  | { type: 'pointerleave' }
  | { type: 'pointerdown' }
  | { type: 'pointerup' }
  | { type: 'keydown'; key: string; repeat: boolean }
  | { type: 'keyup'; key: string }
  | { type: 'focus'; visible: boolean }
  | { type: 'blur' }
  | { type: 'disabled'; value: boolean };

export const INITIAL_BUTTON: ButtonState = Object.freeze({
  hover: false,
  pointerDown: false,
  keyDown: false,
  focusVisible: false,
  disabled: false,
});

const isActivationKey = (key: string): boolean => key === 'Enter' || key === ' ' || key === 'Spacebar';

/** Pure. Tracks what the button looks like. Activation itself is the native `click` event. */
export function reduceButton(s: ButtonState, e: ButtonEvent): ButtonState {
  switch (e.type) {
    case 'pointerenter':
      return { ...s, hover: true };
    case 'pointerleave':
      return { ...s, hover: false };
    case 'pointerdown':
      return s.disabled ? s : { ...s, pointerDown: true };
    case 'pointerup':
      return { ...s, pointerDown: false };
    case 'keydown':
      if (s.disabled || e.repeat || !isActivationKey(e.key)) return s;
      return { ...s, keyDown: true };
    case 'keyup':
      return isActivationKey(e.key) ? { ...s, keyDown: false } : s;
    case 'focus':
      return { ...s, focusVisible: e.visible };
    case 'blur':
      // Losing focus cancels a held key, the keyup would go elsewhere.
      return { ...s, focusVisible: false, keyDown: false };
    case 'disabled':
      return e.value
        ? { ...s, disabled: true, pointerDown: false, keyDown: false }
        : { ...s, disabled: false };
    default:
      return s;
  }
}

/** disabled, then pressed, then hover (pointer or keyboard focus), then idle. */
export function visualOf(s: ButtonState): Visual {
  if (s.disabled) return 'disabled';
  if ((s.pointerDown && s.hover) || s.keyDown) return 'pressed';
  if (s.hover || s.focusVisible) return 'hover';
  return 'idle';
}

/** The image for a visual. Disabled shows the idle image, CSS desaturates it. */
export function buttonImage(set: ButtonImages, v: Visual): string {
  switch (v) {
    case 'hover':
      return set.hover;
    case 'pressed':
      return set.pressed;
    default:
      return set.idle;
  }
}
