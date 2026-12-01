import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ProvenanceBadge } from '../../adapters';
import { capAnnounced, checkedRow, labelFor, uncheckedRow } from '../announced';
import type { SealRow, SealState } from '../deps';
import { summarize } from '../sealSummary';

const STATES: readonly SealState[] = ['Valid', 'Invalid', 'NotFound'];
const BADGES: readonly ProvenanceBadge[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'];
const RANK: Record<ProvenanceBadge, number> = { LIVE_STREAM: 0, CACHED_SNAPSHOT: 1, HISTORICAL_GHOST: 2 };
const LABEL: Record<SealState, string> = { Valid: 'Sealed', Invalid: 'Cursed', NotFound: 'Unprotected' };

const rowArb = fc.oneof(
  fc.record({
    kind: fc.constant('checked' as const),
    state: fc.constantFrom(...STATES),
    badge: fc.constantFrom(...BADGES),
    day: fc.integer({ min: 1, max: 28 }),
    n: fc.integer({ min: 0, max: 255 }),
  }),
  fc.record({ kind: fc.constant('unchecked' as const), n: fc.integer({ min: 0, max: 255 }) }),
);

type RowGen = typeof rowArb extends fc.Arbitrary<infer T> ? T : never;

function build(gens: readonly RowGen[]): SealRow[] {
  return gens.map((g): SealRow => {
    const pair = { asn: 64500, prefix: `198.51.${g.n}.0/24` };
    if (g.kind === 'unchecked') return uncheckedRow(pair, { kind: 'timeout', message: 'constructed' });
    return checkedRow(
      pair,
      {
        asn: 64500,
        prefix: pair.prefix,
        state: g.state,
        gameLabel: labelFor(g.state),
        roas: [],
        validator: 'constructed',
      },
      { badge: g.badge, source: 'constructed', capturedAt: `2026-11-${String(g.day).padStart(2, '0')}T00:00:00.000Z` },
    );
  });
}

// Feature: possessed-mode, Property 2: Seal mapping, Coverage and Seal_Verdict are exact
describe('Property 2: seal mapping, coverage and verdict', () => {
  it('maps Valid, Invalid and NotFound 1:1 to Sealed, Cursed and Unprotected', () => {
    expect(labelFor('Valid')).toBe('Sealed');
    expect(labelFor('Invalid')).toBe('Cursed');
    expect(labelFor('NotFound')).toBe('Unprotected');
  });

  it('constructed rows: counts, percent, verdict, weakest badge and oldest capturedAt are exact', () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 30 }), (gens) => {
        const rows = build(gens);
        const s = summarize(rows);
        const checked = gens.filter((g) => g.kind === 'checked');
        const count = (st: SealState): number => checked.filter((g) => g.kind === 'checked' && g.state === st).length;
        const sealed = count('Valid');
        const cursed = count('Invalid');
        const unprotected = count('NotFound');
        if (s.sealed !== sealed || s.cursed !== cursed || s.unprotected !== unprotected) return false;
        if (s.checked !== sealed + cursed + unprotected) return false;
        if (s.unchecked !== gens.length - checked.length) return false;
        if (s.coveragePercent !== (s.checked === 0 ? null : Math.round((100 * sealed) / s.checked))) return false;
        const verdict = cursed > 0 ? 'cursed' : unprotected > 0 ? 'unprotected' : s.checked > 0 ? 'clean' : 'none';
        if (s.verdict !== verdict) return false;
        const weakest = checked.reduce<ProvenanceBadge | null>(
          (w, g) => (g.kind === 'checked' && (w === null || RANK[g.badge] > RANK[w]) ? g.badge : w),
          null,
        );
        if (s.badge !== weakest) return false;
        const days = checked.map((g) => (g.kind === 'checked' ? g.day : 99));
        const oldest = days.length === 0 ? null : `2026-11-${String(Math.min(...days)).padStart(2, '0')}T00:00:00.000Z`;
        return s.oldestCapturedAt === oldest;
      }),
      { numRuns: 100 },
    );
  });

  it('constructed rows: each checked row keeps the label the adapter reported', () => {
    for (const st of STATES) {
      const [row] = build([{ kind: 'checked', state: st, badge: 'LIVE_STREAM', day: 1, n: 1 }]);
      expect(row?.label).toBe(LABEL[st]);
    }
  });

  it('constructed rows: unchecked rows are left out of the denominator', () => {
    const rows = build([
      { kind: 'checked', state: 'Valid', badge: 'LIVE_STREAM', day: 1, n: 1 },
      { kind: 'unchecked', n: 2 },
      { kind: 'unchecked', n: 3 },
    ]);
    const s = summarize(rows);
    expect(s.checked).toBe(1);
    expect(s.unchecked).toBe(2);
    expect(s.coveragePercent).toBe(100);
    expect(s.verdict).toBe('clean');
  });

  it('constructed rows: verdict priority is cursed, unprotected, clean, none', () => {
    const mk = (...st: SealState[]) => summarize(build(st.map((state, i) => ({ kind: 'checked' as const, state, badge: 'LIVE_STREAM' as const, day: 1, n: i }))));
    expect(mk('Valid', 'NotFound', 'Invalid').verdict).toBe('cursed');
    expect(mk('Valid', 'NotFound').verdict).toBe('unprotected');
    expect(mk('Valid').verdict).toBe('clean');
    expect(summarize([]).verdict).toBe('none');
    expect(summarize([]).coveragePercent).toBeNull();
  });
});

describe('capAnnounced (optional)', () => {
  it('keeps the first 20 in order and reports the full size', () => {
    const all = Array.from({ length: 25 }, (_, i) => `198.51.${i}.0/24`);
    const c = capAnnounced(all, 20);
    expect(c.prefixes).toEqual(all.slice(0, 20));
    expect(c.totalAnnounced).toBe(25);
  });
});
