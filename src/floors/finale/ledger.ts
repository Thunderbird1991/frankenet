import { isIsoUtc } from '../../adapters';
import type { Provenance, ProvenanceBadge } from '../../adapters';

export interface LedgerEntry {
  readonly source: string;
  readonly badge: ProvenanceBadge;
  readonly capturedAt: string;
  readonly note?: string;
}

const BADGES: readonly ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];

/** One entry per source. The newest capturedAt wins, a tie keeps the earlier entry. */
export class DataLedger {
  private readonly bySource = new Map<string, LedgerEntry>();

  /** False for an entry with an empty source, an unknown badge or a capturedAt that is not ISO 8601 UTC. */
  add(e: LedgerEntry): boolean {
    if (typeof e.source !== 'string' || e.source.length === 0) return false;
    if (!BADGES.includes(e.badge)) return false;
    if (!isIsoUtc(e.capturedAt)) return false;
    const old = this.bySource.get(e.source);
    if (old === undefined) {
      this.bySource.set(e.source, e);
    } else if (Date.parse(e.capturedAt) > Date.parse(old.capturedAt)) {
      this.bySource.set(e.source, e); // Map keeps the first-seen position
    }
    return true;
  }

  /** Insertion order of first sight. */
  entries(): readonly LedgerEntry[] {
    return [...this.bySource.values()];
  }

  clear(): void {
    this.bySource.clear();
  }
}

export function ledgerEntryOf(p: Provenance): LedgerEntry {
  return {
    source: p.source,
    badge: p.badge,
    capturedAt: p.capturedAt,
    ...(p.note !== undefined ? { note: p.note } : {}),
  };
}
