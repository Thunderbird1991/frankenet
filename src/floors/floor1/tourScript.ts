// Judge Tour script for Floor 1. Pure: it reads only the injected clock values it is given.
// Timeline from `startMs` (the moment the phase became `hall`):
//   hallPauseSeconds                       the camera waits in the hall
//   tour.seconds (from flight start)       flight down the corridor, then endPauseSeconds at the door
// So the floor ends `tour.seconds` after the flight starts. No Mistake is ever recorded.
import type { Floor1TourConfig } from './config';
import { CORRIDOR_X, DOOR_FRONT_Z, type CorridorLetter } from './layout';

/** Spawn point of the floor (x, z). The flight starts here. */
export const TOUR_START = { x: 0, z: 2.5 } as const;
/** Inside `target-zone-{letter}` (z from DOOR_FRONT_Z to DOOR_FRONT_Z + 2.5). */
export const TOUR_END_Z = DOOR_FRONT_Z + 1.25;
/** Share of the flight spent sliding sideways to the corridor axis, still before the archway line. */
const ALIGN_SHARE = 0.2;

export interface TourFrame {
  readonly stage: 'wait' | 'fly' | 'end' | 'done';
  /** 0 to 1 along the flight. */
  readonly progress: number;
  readonly x: number;
  readonly z: number;
}

/** Camera position at flight progress `p` (0 to 1) for corridor `letter`. Pure. */
export function tourPoint(letter: CorridorLetter, p: number): { x: number; z: number } {
  const q = Math.min(1, Math.max(0, p));
  const x = TOUR_START.x + (CORRIDOR_X[letter] - TOUR_START.x) * Math.min(1, q / ALIGN_SHARE);
  const z = TOUR_START.z + (TOUR_END_Z - TOUR_START.z) * q;
  return { x, z };
}

export class TourRunner {
  constructor(
    private readonly cfg: Floor1TourConfig,
    readonly letter: CorridorLetter,
    private readonly startMs: number,
  ) {}

  /** Seconds of the flight itself: the total minus the pause at the door. */
  private get flightSeconds(): number {
    return Math.max(0.001, this.cfg.seconds - this.cfg.endPauseSeconds);
  }

  /** The frame at clock time `nowMs`. Same input, same output. */
  frame(nowMs: number): TourFrame {
    const elapsed = (nowMs - this.startMs) / 1000;
    const flightElapsed = elapsed - this.cfg.hallPauseSeconds;
    if (flightElapsed < 0) return { stage: 'wait', progress: 0, ...tourPoint(this.letter, 0) };
    if (flightElapsed >= this.cfg.seconds) return { stage: 'done', progress: 1, ...tourPoint(this.letter, 1) };
    if (flightElapsed >= this.flightSeconds) return { stage: 'end', progress: 1, ...tourPoint(this.letter, 1) };
    const progress = flightElapsed / this.flightSeconds;
    return { stage: 'fly', progress, ...tourPoint(this.letter, progress) };
  }
}
