import { FINALE_CONFIG } from './config';

const cues = FINALE_CONFIG.dawn.cuesSeconds;

export const DAWN_CUES = Object.freeze([
  { atSeconds: cues[0], id: 'sleep' },
  { atSeconds: cues[1], id: 'dawn' },
  { atSeconds: cues[2], id: 'camera' },
  { atSeconds: cues[3], id: 'autopsy' },
] as const);

export interface DawnView {
  readonly cue: 0 | 1 | 2 | 3;
  /** How many letters of the sign are lit. */
  readonly litLetters: number;
  /** 0 to 1, in a few steps. Always 0 under reduced motion. */
  readonly cameraRise: number;
  readonly showTicker: boolean;
}

/**
 * Pure. `elapsedSeconds` since the dawn started; `scale` is 1 normally and `tour.dawnScale` in the Judge Tour.
 * `tickerItems` is the number of real ticker items: the ticker is shown only with items, from the camera cue on.
 */
export function dawnState(
  elapsedSeconds: number,
  scale: number,
  reducedMotion: boolean,
  tickerItems = 0,
): DawnView {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const t = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
  const at = (i: 0 | 1 | 2 | 3): number => DAWN_CUES[i].atSeconds * s;

  const cue: 0 | 1 | 2 | 3 = t >= at(3) ? 3 : t >= at(2) ? 2 : t >= at(1) ? 1 : 0;

  const total = FINALE_CONFIG.dawn.sign.length;
  let litLetters = 0;
  if (t >= at(1)) {
    litLetters = reducedMotion
      ? total
      : Math.min(total, Math.floor((t - at(1)) / (FINALE_CONFIG.dawn.letterSeconds * s)) + 1);
  }

  let cameraRise = 0;
  if (!reducedMotion && t >= at(2)) {
    const span = at(3) - at(2);
    const p = span > 0 ? Math.min(1, (t - at(2)) / span) : 1;
    const steps = FINALE_CONFIG.dawn.cameraRiseSteps;
    cameraRise = Math.floor(p * steps) / steps;
  }

  return { cue, litLetters, cameraRise, showTicker: tickerItems > 0 && cue >= 2 };
}
