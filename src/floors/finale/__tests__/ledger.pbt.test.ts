import { readFileSync, readdirSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Provenance, ProvenanceBadge } from '../../../adapters';
import { toDataMode } from '../../../ui/dataMode';
import { DataLedger, ledgerEntryOf } from '../ledger';
import type { LedgerEntry } from '../ledger';

interface RealFile {
  source: string;
  capturedAt: string;
}

const FIXTURES = new URL('../../../adapters/__fixtures__/', import.meta.url);
const CACHE = new URL('../../../../data/cache/ris-live/', import.meta.url);

const files: RealFile[] = [
  ...readdirSync(FIXTURES)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURES), 'utf8')) as RealFile),
  ...readdirSync(CACHE)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, CACHE), 'utf8')) as RealFile),
];

const BADGES: ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];
const SOURCES = [...new Set(files.map((f) => f.source))];
const STAMPS = [...new Set(files.map((f) => f.capturedAt))];

const recordArb: fc.Arbitrary<Provenance> = fc.record({
  badge: fc.constantFrom(...BADGES),
  source: fc.constantFrom(...SOURCES),
  capturedAt: fc.constantFrom(...STAMPS),
});

const badArb: fc.Arbitrary<LedgerEntry> = fc.oneof(
  fc.record({
    badge: fc.constantFrom(...BADGES),
    source: fc.constant(''),
    capturedAt: fc.constantFrom(...STAMPS),
  }),
  fc.record({
    badge: fc.constantFrom(...BADGES),
    source: fc.constantFrom(...SOURCES),
    capturedAt: fc.constantFrom('', 'yesterday', '2026-11-15 14:27:15', '2026-11-15T14:27:15+02:00', '2026-13-45T99:00:00Z'),
  }),
);

describe('data ledger', () => {
  it('has real provenance inputs', () => {
    expect(SOURCES.length).toBeGreaterThanOrEqual(3);
    expect(STAMPS.length).toBeGreaterThanOrEqual(3);
  });

  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: toDataMode maps the three badges one to one', () => {
    const modes = BADGES.map(toDataMode);
    expect(modes).toEqual(['LIVE', 'CACHED', 'GHOST']);
    expect(new Set(modes).size).toBe(3);
  });

  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: one entry per source, newest capturedAt, rejected entries change nothing', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof({ weight: 5, arbitrary: recordArb.map((p) => ({ e: ledgerEntryOf(p), good: true })) }, { weight: 1, arbitrary: badArb.map((e) => ({ e, good: false })) }), { maxLength: 40 }), (items) => {
        const ledger = new DataLedger();
        const order: string[] = [];
        const newest = new Map<string, string>();
        for (const { e, good } of items) {
          const before = JSON.stringify(ledger.entries());
          const accepted = ledger.add(e);
          expect(accepted).toBe(good);
          if (!good) {
            expect(JSON.stringify(ledger.entries())).toBe(before);
            continue;
          }
          if (!newest.has(e.source)) order.push(e.source);
          const cur = newest.get(e.source);
          if (cur === undefined || Date.parse(e.capturedAt) > Date.parse(cur)) newest.set(e.source, e.capturedAt);
        }
        const entries = ledger.entries();
        expect(entries.map((e) => e.source)).toEqual(order);
        expect(new Set(entries.map((e) => e.source)).size).toBe(entries.length);
        for (const e of entries) {
          expect(e.source.length).toBeGreaterThan(0);
          expect(BADGES.filter((b) => b === e.badge)).toHaveLength(1);
          expect(e.capturedAt).toBe(newest.get(e.source));
        }
        ledger.clear();
        expect(ledger.entries()).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: a tie on capturedAt keeps the earlier entry', () => {
    fc.assert(
      fc.property(recordArb, fc.constantFrom(...BADGES), (p, otherBadge) => {
        const ledger = new DataLedger();
        ledger.add(ledgerEntryOf(p));
        ledger.add({ ...ledgerEntryOf(p), badge: otherBadge });
        expect(ledger.entries()).toHaveLength(1);
        expect(ledger.entries()[0]?.badge).toBe(p.badge);
      }),
      { numRuns: 200 },
    );
  });
});
