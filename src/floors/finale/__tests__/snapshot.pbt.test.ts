import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { InvalidCause, SnapshotFile } from '../../../adapters';
import {
  POSSESSION_SNAPSHOT_NAMES,
  chooseSnapshot,
  loadPossessionSnapshots,
  observedOrigin,
  validatePossessionSnapshot,
} from '../snapshot';
import type { PossessionSnapshot } from '../snapshot';
import { FINALE_CAPTURES, fixtureRaw } from './realPossessions';

type Json = Record<string, unknown>;

const asJson = (v: unknown): Json => v as Json;
const clone = <T>(v: T): T => structuredClone(v);

const GOOD = FINALE_CAPTURES;
const VALID_RPKI = fixtureRaw('ripestat-rpki-valid');
const NOT_FOUND_RPKI = fixtureRaw('ripestat-rpki-unknown');

/** Another real ASN of the capture: the ROA origin from the validating_roas list. */
function otherAsn(file: SnapshotFile): string {
  const roas = asJson(asJson(asJson(file.raw)['rpki'])['data'])['validating_roas'] as Json[];
  const origin = roas.map((r) => String(r['origin'])).find((o) => o !== String(asJson(asJson(asJson(file.raw)['rpki'])['data'])['resource']));
  if (origin === undefined) throw new Error('capture has no second real ASN');
  return origin;
}

function peersOf(file: SnapshotFile): Json[] {
  const response = asJson(asJson(asJson(file.raw)['routing'])['response']);
  const rrcs = asJson(response['data'])['rrcs'] as Json[];
  return rrcs.flatMap((r) => r['peers'] as Json[]);
}

type Mutation =
  | 'rpki-valid'
  | 'rpki-not-found'
  | 'peers-removed'
  | 'peers-other-origin'
  | 'some-peers-other-origin'
  | 'no-source'
  | 'no-captured-at'
  | 'no-provenance'
  | 'no-raw'
  | 'no-raw-rpki'
  | 'no-raw-routing'
  | 'no-routing-source'
  | 'no-routing-captured-at'
  | 'no-routing-response'
  | 'ghost';

const MUTATIONS: readonly Mutation[] = [
  'rpki-valid',
  'rpki-not-found',
  'peers-removed',
  'peers-other-origin',
  'some-peers-other-origin',
  'no-source',
  'no-captured-at',
  'no-provenance',
  'no-raw',
  'no-raw-rpki',
  'no-raw-routing',
  'no-routing-source',
  'no-routing-captured-at',
  'no-routing-response',
  'ghost',
];

function mutate(file: SnapshotFile, m: Mutation, pick: number): SnapshotFile {
  const f = clone(file) as unknown as Json;
  const raw = asJson(f['raw']);
  const routing = (): Json => asJson(raw['routing']);
  switch (m) {
    case 'rpki-valid':
      raw['rpki'] = clone(VALID_RPKI);
      break;
    case 'rpki-not-found':
      raw['rpki'] = clone(NOT_FOUND_RPKI);
      break;
    case 'peers-removed':
      for (const rrc of asJson(asJson(routing()['response'])['data'])['rrcs'] as Json[]) rrc['peers'] = [];
      break;
    case 'peers-other-origin':
      for (const p of peersOf(f as unknown as SnapshotFile)) p['asn_origin'] = otherAsn(file);
      break;
    case 'some-peers-other-origin': {
      const peers = peersOf(f as unknown as SnapshotFile);
      const target = peers[pick % peers.length];
      if (target === undefined) throw new Error('capture has no peers');
      target['asn_origin'] = otherAsn(file);
      break;
    }
    case 'no-source':
      delete f['source'];
      break;
    case 'no-captured-at':
      delete f['capturedAt'];
      break;
    case 'no-provenance':
      delete f['provenance'];
      break;
    case 'no-raw':
      delete f['raw'];
      break;
    case 'no-raw-rpki':
      delete raw['rpki'];
      break;
    case 'no-raw-routing':
      delete raw['routing'];
      break;
    case 'no-routing-source':
      delete routing()['source'];
      break;
    case 'no-routing-captured-at':
      delete routing()['capturedAt'];
      break;
    case 'no-routing-response':
      delete routing()['response'];
      break;
    case 'ghost':
      f['provenance'] = 'HISTORICAL_GHOST';
      break;
  }
  return f as unknown as SnapshotFile;
}

const loaderFor = (files: Readonly<Record<string, SnapshotFile | null | 'reject'>>) => ({
  find: async (name: string): Promise<SnapshotFile | null> => {
    const v = files[name] ?? null;
    if (v === 'reject') throw new Error('loader failed');
    return v;
  },
});

describe('possession snapshot validation (real captures)', () => {
  it('there is at least one real capture in data/cache/finale', () => {
    expect(GOOD.length).toBeGreaterThan(0);
  });

  it('every bundled file passes and keeps its own timestamps, the beacon flag and the observed origin', () => {
    for (const file of GOOD) {
      const r = validatePossessionSnapshot(file);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const s = r.value;
      expect(s.rpkiProvenance).toEqual({ badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt });
      const routing = asJson(asJson(file.raw)['routing']);
      expect(s.risProvenance.capturedAt).toBe(routing['capturedAt']);
      expect(s.risProvenance.source).toBe(routing['source']);
      expect(s.risProvenance.badge).toBe('CACHED_SNAPSHOT');
      expect(s.beacon).toBe(true);
      const seen = observedOrigin(routing['response'], s.validation.prefix);
      expect(seen.ok).toBe(true);
      if (seen.ok) expect(seen.value.originAsn).toBe(s.validation.asn);
      expect(s.update.originAsn).toBe(s.validation.asn);
      expect(s.update.announced).toEqual([s.validation.prefix]);
      expect(s.validation.state).toBe('Invalid');
      expect(POSSESSION_SNAPSHOT_NAMES as readonly string[]).toContain(s.name);
    }
  });

  // Feature: finale-gameplay, Property 6: Snapshot validation and the bundled captures
  it('Property 6: any single real-part mutation of a capture is rejected', () => {
    fc.assert(
      fc.property(fc.constantFrom(...GOOD), fc.constantFrom(...MUTATIONS), fc.nat(), (file, m, pick) => {
        const bad = mutate(file, m, pick);
        expect(validatePossessionSnapshot(bad).ok).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 6: Snapshot validation and the bundled captures
  it('Property 6: a mutated file never changes the original capture', () => {
    fc.assert(
      fc.property(fc.constantFrom(...GOOD), fc.constantFrom(...MUTATIONS), fc.nat(), (file, m, pick) => {
        const before = JSON.stringify(file);
        mutate(file, m, pick);
        expect(JSON.stringify(file)).toBe(before);
        expect(validatePossessionSnapshot(file).ok).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 6: Snapshot validation and the bundled captures
  it('Property 6: loadPossessionSnapshots skips invalid files and still returns the valid ones', async () => {
    const name = POSSESSION_SNAPSHOT_NAMES[0];
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...GOOD), fc.constantFrom(...MUTATIONS), fc.nat(), async (file, m, pick) => {
        const bad = await loadPossessionSnapshots(loaderFor({ [name]: mutate(file, m, pick) }));
        expect(bad).toEqual([]);
        const good = await loadPossessionSnapshots(loaderFor({ [name]: file }));
        expect(good.length).toBe(1);
        expect(good[0]?.beacon).toBe(true);
        expect(await loadPossessionSnapshots(loaderFor({}))).toEqual([]);
        expect(await loadPossessionSnapshots(loaderFor({ [name]: 'reject' }))).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 6: Snapshot validation and the bundled captures
  it('Property 6: chooseSnapshot is deterministic and null only for an empty list', () => {
    const valid: PossessionSnapshot[] = GOOD.flatMap((f) => {
      const r = validatePossessionSnapshot(f);
      return r.ok ? [r.value] : [];
    });
    const causes: (InvalidCause | null)[] = [null, 'unauthorized-origin-asn', 'max-length-violation', 'unspecified'];
    fc.assert(
      fc.property(fc.constantFrom(...causes), fc.integer({ min: 0, max: 3 }), (cause, n) => {
        const list = Array.from({ length: n }, (_, i) => valid[i % valid.length] as PossessionSnapshot);
        const a = chooseSnapshot(list, cause);
        expect(chooseSnapshot(list, cause)).toBe(a);
        if (list.length === 0) expect(a).toBeNull();
        else expect(a).not.toBeNull();
      }),
      { numRuns: 200 },
    );
  });
});
