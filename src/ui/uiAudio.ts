/**
 * Minimal UI sound. There is no audio engine and no sound file yet, so this only does two things:
 * unlockAudio() creates and resumes one AudioContext inside a user gesture (browsers need that),
 * and playUiSound() plays a clip that the sound spec registered with registerUiSound().
 * Until then playUiSound() is a silent no-op. The button hooks (hover squish, press thud) already call it.
 * Planned files: sfx-btn-hover and sfx-btn-press (docs/STORYBOARD_AND_GAME_SCRIPT.md section 10).
 */

export type UiSound = 'hover' | 'press';

let ctx: AudioContext | null = null;
let unlocked = false;
const buffers = new Map<UiSound, AudioBuffer>();

/** Call from a click or key handler. Safe to call many times. Never throws. */
export function unlockAudio(): void {
  if (unlocked) return;
  try {
    const Ctor = typeof AudioContext === 'undefined' ? undefined : AudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    void ctx.resume().catch(() => undefined);
    unlocked = true;
  } catch {
    // No audio. The game stays silent.
  }
}

/** The shared context once unlocked, so the sound spec can decode its files with it. Null before the first gesture. */
export function uiAudioContext(): AudioContext | null {
  return ctx;
}

/** The sound spec registers a decoded clip here. */
export function registerUiSound(name: UiSound, buffer: AudioBuffer): void {
  buffers.set(name, buffer);
}

/** Plays a registered UI sound. Silent before unlockAudio() or when no clip is registered. */
export function playUiSound(name: UiSound): void {
  const buffer = buffers.get(name);
  if (!ctx || !buffer) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start();
  } catch {
    // Ignore: a sound must never break a button.
  }
}
