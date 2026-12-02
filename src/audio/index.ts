import { safeLocalStorage } from '../engine/storage';
import { AudioManager, type PlayOptions } from './audioManager';
import { LOOP_FOR, type LoopName, type SoundName, type SoundSetId } from './sounds';

export { AudioManager, BREATHING_RATE_RANGE, LOOP_FADE_SECONDS } from './audioManager';
export type { AudioDeps, PlayOptions } from './audioManager';
export { AUDIO_DEFAULTS, AudioSettingsStore, parseAudioSettings } from './audioSettings';
export type { AudioSettings } from './audioSettings';
export { LOOP_FOR, SOUND_SETS, soundUrl } from './sounds';
export type { LoopName, OneShotName, SoundName, SoundSetId } from './sounds';

let shared: AudioManager | null = null;

/** The one AudioManager of the page. It creates no AudioContext until the first user gesture. */
export function getAudio(): AudioManager {
  shared ??= new AudioManager({ storage: safeLocalStorage() });
  return shared;
}

/** Replaces the shared manager. For tests. Pass null to drop it. */
export function setAudioForTests(manager: AudioManager | null): void {
  shared = manager;
}

/** Plays a one-shot sound. Silent before the first click and when the file is missing. */
export function playSfx(name: SoundName, opts?: PlayOptions): void {
  shared?.playSfx(name, opts);
}

/** Starts a floor's (or the title's) ambience loop with a crossfade from the previous loop. */
export function setAmbience(place: SoundSetId): void {
  getAudio().setLoop(LOOP_FOR[place]);
}

export function setLoop(name: LoopName | null): void {
  getAudio().setLoop(name);
}

/** Starts loading the sounds of one floor (or the title). Never rejects. */
export function preloadSounds(place: SoundSetId): Promise<void> {
  return getAudio().preloadSet(place);
}

/** Breathing loop speed for the Finale. 1 is normal. */
export function setBreathingRate(rate: number): void {
  shared?.setBreathingRate(rate);
}

/**
 * Unlocks audio on the first click, key press or touch. The listeners remove themselves after the first gesture.
 * Returns a function that removes them earlier.
 */
export function unlockOnFirstGesture(doc: Document = document): () => void {
  const events = ['pointerdown', 'keydown', 'touchend'] as const;
  const off = (): void => {
    for (const e of events) doc.removeEventListener(e, onGesture, true);
  };
  function onGesture(): void {
    getAudio().unlock();
    off();
  }
  for (const e of events) doc.addEventListener(e, onGesture, true);
  return off;
}
