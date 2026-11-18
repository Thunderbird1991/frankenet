import { readFileSync, readdirSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Provenance, ProvenanceBadge } from '../../../adapters';
import { toDataMode } from '../../../ui/dataMode';
import { buildAutopsyReport } from '../autopsy';
import { formatRunTime } from '../format';
import { ledgerEntryOf } from '../ledger';
import type { LedgerEntry } from '../ledger';
import { createFinaleSession } from '../session';

interface RealFile {
  source: string;
  capturedAt: string;
}

const dirs = [
  new URL('../../../adapters/__fixtures__/', import.meta.url),
  new URL('../../../../data/cache/ris-live/', import.meta.url),
  new URL('../../../../data/cache/finale/', import.meta.url),
];
const files: RealFile[] = dirs.flatMap((d) =>
  readdirSync(d)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, d), 'utf8')) as RealFile),
);

const BADGES: ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];
const SOURCES = [...new Set(files.map((f) => f.source))];
const STAMPS = [...new Set(files.map((f) => f.capturedAt))];

const recordArb: fc.Arbitrary<Provenance> = fc.record({
  badge: fc.constantFrom(...BADGES),
  source: fc.constantFrom(...SOURCES),
  capturedAt: fc.constantFrom(...STAMPS),
});

// Structurally bad entries built from real parts: an empty source or a capturedAt that is not ISO 8601 UTC.
const badArb: fc.Arbitrary<LedgerEntry> = fc.oneof(
  fc.record({ badge: fc.constantFrom(...BADGES), source: fc.constant(''), capturedAt: fc.constantFrom(...STAMPS) }),
  fc.record({
    badge: fc.constantFrom(...BADGES),
    source: fc.constantFrom(...SOURCES),
    capturedAt: fc.constantFrom('', 'yesterday', '2026-11-15 14:27:15', '2026-11-15T14:27:15+02:00'),
  }),
);

const additionArb = fc.oneof(
  { weight: 4, arbitrary: recordArb.map((p) => ledgerEntryOf(p)) },
  { weight: 1, arbitrary: badArb },
);

describe('Autopsy list equals the ledger', () => {
  it('has real provenance inputs', () => {
    expect(SOURCES.length).toBeGreaterThanOrEqual(3);
    expect(STAMPS.length).toBeGreaterThanOrEqual(3);
  });

  // Feature: finale-gameplay, Property 10: The Autopsy list equals the ledger
  it('Property 10: rows equal ledger.entries() one to one, mistakes and time come from the session', () => {
    fc.assert(
      fc.property(
        fc.array(additionArb, { maxLength: 40 }),
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.boolean(),
        (additions, mistakes, runMs, startMs, judgeTour) => {
          const session = createFinaleSession();
          session.runStartMs = startMs;
          session.mistakes = mistakes;
          const added = new Set<string>();
          for (const e of additions) if (session.ledger.add(e)) added.add(e.source);

          const report = buildAutopsyReport({ session, nowMs: startMs + runMs, judgeTour });
          const entries = session.ledger.entries();

          expect(report.rows).toHaveLength(entries.length);
          entries.forEach((e, i) => {
            const row = report.rows[i];
            expect(row?.source).toBe(e.source);
            expect(row?.badge).toBe(e.badge);
            expect(row?.capturedAt).toBe(e.capturedAt);
            expect(row?.label).toBe(toDataMode(e.badge));
          });
          for (const row of report.rows) expect(added.has(row.source)).toBe(true);
          if (entries.length === 0) expect(report.rows).toEqual([]);

          expect(report.mistakes.finale).toBe(session.mistakes);
          expect(report.mistakes.prologue).toBeNull();
          expect(report.mistakes.floor1).toBeNull();
          expect(report.mistakes.floor2).toBeNull();
          expect(report.runTime).toBe(formatRunTime(runMs));
          expect(report.judgeTour).toBe(judgeTour);
          expect(report.rank === null).toBe(judgeTour);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 10: The Autopsy list equals the ledger
  it('Property 10: an empty ledger gives no rows and a source never added has no row', () => {
    const session = createFinaleSession();
    session.runStartMs = 0;
    expect(buildAutopsyReport({ session, nowMs: 1000, judgeTour: false }).rows).toEqual([]);
    fc.assert(
      fc.property(recordArb, (p) => {
        const s = createFinaleSession();
        s.ledger.add(ledgerEntryOf(p));
        const report = buildAutopsyReport({ session: s, nowMs: 0, judgeTour: false });
        expect(report.rows.map((r) => r.source)).toEqual([p.source]);
        s.ledger.clear();
        expect(buildAutopsyReport({ session: s, nowMs: 0, judgeTour: false }).rows).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});
