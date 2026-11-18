import { FINALE_CONFIG } from './config';
import type { RankConfig } from './config';

export type Rank = 'Intern' | 'Resident' | 'Surgeon' | 'Exorcist';

/** Null for the Judge Tour. Otherwise the highest rank whose two thresholds both hold, Intern when none. */
export function rankFor(
  i: { mistakes: number; seconds: number; judgeTour: boolean },
  cfg: RankConfig = FINALE_CONFIG.rank,
): Rank | null {
  if (i.judgeTour) return null;
  const within = (t: { maxMistakes: number; maxSeconds: number }): boolean =>
    i.mistakes <= t.maxMistakes && i.seconds <= t.maxSeconds;
  if (within(cfg.exorcist)) return 'Exorcist';
  if (within(cfg.surgeon)) return 'Surgeon';
  if (within(cfg.resident)) return 'Resident';
  return 'Intern';
}
