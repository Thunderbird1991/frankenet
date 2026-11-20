import { mulberry32 } from '../../engine/prng';
import { STRAND_IDS, type StrandId } from './judge';

/**
 * Fisher-Yates with the seeded mulberry32. When the result equals the T568B order it is rotated by one,
 * so the tray never starts solved. Never Math.random().
 */
export function shuffleStrands(seed: number): readonly StrandId[] {
  const rng = mulberry32(seed);
  const a: StrandId[] = [...STRAND_IDS];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i] as StrandId;
    a[i] = a[j] as StrandId;
    a[j] = t;
  }
  if (a.every((v, i) => v === i + 1)) a.push(a.shift() as StrandId);
  return a;
}
