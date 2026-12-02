import type { FloorId } from '../floors/types';

/** Every sound file in public/assets/audio/, without the .mp3 extension. */
export const LOOP_NAMES = [
  'title-ambience-loop',
  'lab-ambience-loop',
  'corridor-drone-loop',
  'seance-ambience-loop',
  'breathing-loop',
] as const;

export const ONE_SHOT_NAMES = [
  'ui-click',
  'transition-whoosh',
  'strand-drop',
  'wire-wrong',
  'crimp',
  'heart-thump',
  'spark-crackle',
  'door-rise',
  'footstep-1',
  'card-burn',
  'possession-sting',
  'lever-pull',
  'exorcism-chime',
] as const;

export type LoopName = (typeof LOOP_NAMES)[number];
export type OneShotName = (typeof ONE_SHOT_NAMES)[number];
export type SoundName = LoopName | OneShotName;

export const AUDIO_BASE_URL = '/assets/audio/';

export function soundUrl(name: SoundName): string {
  return `${AUDIO_BASE_URL}${name}.mp3`;
}

/** The title screen set, and one set per floor. A floor's set is loaded together with that floor's code chunk. */
export type SoundSetId = 'title' | FloorId;

export const SOUND_SETS: Readonly<Record<SoundSetId, readonly SoundName[]>> = Object.freeze({
  title: ['title-ambience-loop', 'ui-click'],
  // The whoosh plays when the player leaves a floor, so it belongs to every floor that has a next one.
  prologue: [
    'lab-ambience-loop',
    'strand-drop',
    'wire-wrong',
    'crimp',
    'heart-thump',
    'spark-crackle',
    'door-rise',
    'footstep-1',
    'transition-whoosh',
  ],
  floor1: ['corridor-drone-loop', 'door-rise', 'footstep-1', 'transition-whoosh'],
  floor2: ['seance-ambience-loop', 'card-burn', 'door-rise', 'footstep-1', 'transition-whoosh'],
  finale: ['breathing-loop', 'heart-thump', 'possession-sting', 'lever-pull', 'exorcism-chime', 'wire-wrong', 'footstep-1'],
});

/** The ambience loop of each place. */
export const LOOP_FOR: Readonly<Record<SoundSetId, LoopName>> = Object.freeze({
  title: 'title-ambience-loop',
  prologue: 'lab-ambience-loop',
  floor1: 'corridor-drone-loop',
  floor2: 'seance-ambience-loop',
  finale: 'breathing-loop',
});
