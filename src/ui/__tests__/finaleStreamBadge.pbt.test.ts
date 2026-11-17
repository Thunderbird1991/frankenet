import { readFileSync, readdirSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Provenance, ProvenanceBadge, RisStatus } from '../../adapters';
import { badgeDescription, toDataMode } from '../dataMode';
import { streamBadgeState } from '../finale/streamBadge';

interface RealFile {
  source: string;
  capturedAt: string;
}

const FIXTURES = new URL('../../adapters/__fixtures__/', import.meta.url);
const CACHE = new URL('../../../data/cache/ris-live/', import.meta.url);
const files: RealFile[] = [
  ...readdirSync(FIXTURES)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURES), 'utf8')) as RealFile),
  ...readdirSync(CACHE)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, CACHE), 'utf8')) as RealFile),
];

const BADGES: ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];
const STATUSES: RisStatus[] = ['idle', 'connecting', 'live', 'replay', 'error', 'closed'];
const NOTE = fc.constantFrom(undefined, 'Sampled replay: every 50th update of a recorded rrc00 capture, played in a loop.');

const provArb: fc.Arbitrary<Provenance> = fc
  .record({
    badge: fc.constantFrom(...BADGES),
    file: fc.constantFrom(...files),
    note: NOTE,
  })
  .map(({ badge, file, note }) => ({
    badge,
    source: file.source,
    capturedAt: file.capturedAt,
    ...(note !== undefined ? { note } : {}),
  }));

describe('streamBadgeState', () => {
  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: checking before any pulse, whatever the status', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STATUSES.filter((s) => s !== 'replay')), fc.option(provArb, { nil: null }), (status, prov) => {
        expect(streamBadgeState({ hasPulse: false, status, provenance: prov, lastError: null })).toEqual({ kind: 'checking' });
        expect(streamBadgeState({ hasPulse: false, status, provenance: prov, lastError: 'x' })).toEqual({ kind: 'checking' });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: replay with no pulse and an error is no-data with the reason', () => {
    fc.assert(
      fc.property(fc.constantFrom('No RIS Live replay available: no bundled snapshot', 'RIS Live reported an error'), (msg) => {
        const s = streamBadgeState({ hasPulse: false, status: 'replay', provenance: null, lastError: msg });
        expect(s).toEqual({ kind: 'no-data', detail: msg });
        expect(badgeDescription(s)).toContain(msg);
        expect(streamBadgeState({ hasPulse: false, status: 'replay', provenance: null, lastError: null })).toEqual({ kind: 'checking' });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 1: Provenance badges and ledger entries
  it('Property 1: a pulse maps its own provenance to the matching mode', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STATUSES), provArb, fc.option(fc.constant('err'), { nil: null }), (status, prov, lastError) => {
        const s = streamBadgeState({ hasPulse: true, status, provenance: prov, lastError });
        expect(s.kind).toBe('mode');
        if (s.kind !== 'mode') return;
        expect(s.mode).toBe(toDataMode(prov.badge));
        expect(s.provenance).toBe(prov);
        const text = badgeDescription(s);
        expect(text).toContain(prov.source);
        if (prov.note !== undefined) expect(text).toContain(prov.note);
      }),
      { numRuns: 200 },
    );
  });
});
