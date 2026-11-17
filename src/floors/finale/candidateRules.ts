// The Candidate_Rules, stated once (design 3.5, F24). The Possession_Finder and
// scripts/capture-invalid.ts both import this file. No other file may copy these rules.
// Pure: no DOM, no Three.js, no randomness.
import { parseCidr } from '../../adapters/normalize/cidr';
import { isGloballyRoutable } from '../../adapters/normalize/ip';

/** Short description, printed by the capture script and shown in tests. */
export const CANDIDATE_RULES: string =
  'Skip updates with originAsn null (AS_SET). Canonical prefix via parseCidr. Skip when the address part ' +
  'is not globally routable. Dedupe on `${asn}|${prefix}`. Queue of at most queueSize, newest first, deterministic, no randomness.';

/** Structural subset of RisUpdate that the rules read. */
export interface CandidateSource {
  readonly originAsn: number | null;
  readonly announced: readonly string[];
}

export interface CandidateCore {
  readonly asn: number;
  readonly prefix: string;
  readonly key: string;
}

/** Rules 4.2 to 4.4 for one update. Empty when originAsn is null. Withdrawn prefixes are never read. */
export function extractCandidates(update: CandidateSource): CandidateCore[] {
  const asn = update.originAsn;
  if (asn === null) return [];
  const out: CandidateCore[] = [];
  for (const raw of update.announced) {
    const parsed = parseCidr(raw);
    if (!parsed.ok) continue;
    const prefix = parsed.value.canonical;
    if (!isGloballyRoutable(prefix.split('/')[0] as string)) continue;
    out.push({ asn, prefix, key: `${asn}|${prefix}` });
  }
  return out;
}

/** Rule 4.5. Generic so the finder can queue its own wrapper. */
export class CandidateQueue<T extends { readonly key: string }> {
  private readonly items: T[] = [];
  /** Keys that are queued or were already taken. */
  private readonly seen = new Set<string>();

  constructor(private readonly capacity: number) {}

  /** False for a duplicate of a queued or already taken key. Drops the oldest entry when full. */
  add(c: T): boolean {
    if (this.seen.has(c.key) || this.capacity < 1) return false;
    this.items.push(c);
    this.seen.add(c.key);
    if (this.items.length > this.capacity) {
      const dropped = this.items.shift() as T;
      // Never checked, so it may be offered again later.
      this.seen.delete(dropped.key);
    }
    return true;
  }

  /** Newest first, each entry at most once. */
  take(): T | null {
    return this.items.pop() ?? null;
  }

  get size(): number {
    return this.items.length;
  }
}
