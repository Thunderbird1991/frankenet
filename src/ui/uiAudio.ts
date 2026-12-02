/**
 * UI sound entry points. The audio engine is src/audio (one AudioContext, buses, limiter, settings). This file keeps
 * the older names the boot screen and the button hooks already use:
 * unlockAudio() creates the AudioContext inside a user gesture (browsers need that),
 * and playUiSound() plays a clip that was registered with registerUiSound() (hover and press clips, not shipped yet).
 * Every button press already plays ui-click through the document listener in App, so no hook needs to play it again.
 */
import { getAudio } from '../audio';

export type UiSound = 'hover' | 'press';

const buffers = new Map<UiSound, AudioBuffer>();

/** Call from a click or key handler. Safe to call many times. Never throws. */
export function unlockAudio(): void {
  getAudio().unlock();
}

/** The shared context once unlocked. Null before the first gesture. */
export function uiAudioContext(): AudioContext | null {
  return getAudio().context;
}

/** Registers a decoded clip. */
export function registerUiSound(name: UiSound, buffer: AudioBuffer): void {
  buffers.set(name, buffer);
}

/** Plays a registered UI sound through the effects bus. Silent before unlockAudio() or when no clip is registered. */
export function playUiSound(name: UiSound): void {
  const audio = getAudio();
  const ctx = audio.context;
  const out = audio.effectsOutput;
  const buffer = buffers.get(name);
  if (!ctx || !out || !buffer) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.start();
  } catch {
    // Ignore: a sound must never break a button.
  }
}
