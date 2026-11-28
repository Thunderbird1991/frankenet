// Judge Tour script of Floor 2. Pure function of the elapsed seconds on the injected clock.
// Total 12 seconds: slide, read, card, correct (door unlock).
export type TourStep = 'slide' | 'read' | 'card' | 'correct' | 'done';

export interface TourTimes {
  readonly seconds: number;
  readonly slideEnd: number;
  readonly readEnd: number;
  readonly cardEnd: number;
}

export function tourStep(elapsedS: number, t: TourTimes): TourStep {
  if (elapsedS < t.slideEnd) return 'slide';
  if (elapsedS < t.readEnd) return 'read';
  if (elapsedS < t.cardEnd) return 'card';
  if (elapsedS < t.seconds) return 'correct';
  return 'done';
}

/** Slide progress 0..1 during the slide step, 1 after. */
export function slideProgress(elapsedS: number, t: TourTimes): number {
  return Math.min(1, Math.max(0, elapsedS / t.slideEnd));
}

/**
 * Camera walk to the Finale door zone during the `correct` step, so the tour carries on by itself.
 * Null before the step. `from` and `to` are floor coordinates (x, z).
 */
export function walkPose(
  elapsedS: number,
  t: TourTimes,
  from: { x: number; z: number },
  to: { x: number; z: number },
): { x: number; z: number } | null {
  if (elapsedS < t.cardEnd) return null;
  const k = Math.min(1, (elapsedS - t.cardEnd) / Math.max(0.001, t.seconds - t.cardEnd));
  return { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k };
}
