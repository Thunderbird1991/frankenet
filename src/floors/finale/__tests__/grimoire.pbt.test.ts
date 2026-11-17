import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { InvalidCause, RoaRecord } from '../../../adapters';
import { formatAsn, formatLength } from '../format';
import { buildPossession, grimoirePages } from '../possession';
import type { Possession } from '../possession';
import { FINALE_TEXT } from '../strings';
import {
  INVALID_ASN,
  INVALID_FIXTURES,
  INVALID_LENGTH,
  REAL_UPDATES,
  RIS_PROVENANCE,
  pairedUpdate,
  withCause,
} from './realPossessions';

const CAUSES: readonly InvalidCause[] = ['unauthorized-origin-asn', 'max-length-violation', 'unspecified'];

// The pool is every real ROA record from the two Invalid fixtures. Tests only reorder, repeat, truncate or empty it.
const ROA_POOL: readonly RoaRecord[] = [...INVALID_ASN.validation.roas, ...INVALID_LENGTH.validation.roas];

const roaListArb: fc.Arbitrary<readonly RoaRecord[]> = fc.array(fc.constantFrom(...ROA_POOL), { maxLength: 6 });

function build(fixtureIndex: number, cause: InvalidCause, roas: readonly RoaRecord[], updateIndex: number): Possession {
  const fixture = INVALID_FIXTURES[fixtureIndex % INVALID_FIXTURES.length];
  const update = REAL_UPDATES[updateIndex % REAL_UPDATES.length];
  if (fixture === undefined || update === undefined) throw new Error('missing real input');
  const validation = { ...withCause(fixture.validation, cause), roas };
  const p = buildPossession({
    origin: 'live',
    validation,
    rpkiProvenance: fixture.provenance,
    update: pairedUpdate(update, validation),
    risProvenance: RIS_PROVENANCE,
  });
  if (p === null) throw new Error('expected a Possession');
  return p;
}

const possessionArb: fc.Arbitrary<Possession> = fc
  .tuple(fc.nat(10), fc.constantFrom(...CAUSES), roaListArb, fc.nat(REAL_UPDATES.length - 1))
  .map(([f, cause, roas, u]) => build(f, cause, roas, u));

/** The ROA the rule picks, written out independently of the implementation. */
function expectedRoa(roas: readonly RoaRecord[], cause: InvalidCause): RoaRecord | null {
  if (roas.length === 0) return null;
  if (cause === 'unauthorized-origin-asn') return roas.find((r) => r.verdict === 'invalid_asn') ?? roas[0] ?? null;
  if (cause === 'max-length-violation') return roas.find((r) => r.verdict === 'invalid_length') ?? roas[0] ?? null;
  return roas[0] ?? null;
}

describe('Grimoire pages', () => {
  it('has real ROA records to work with', () => {
    expect(ROA_POOL.length).toBeGreaterThan(0);
    expect(REAL_UPDATES.length).toBeGreaterThan(0);
  });

  // Feature: finale-gameplay, Property 8: Grimoire page content equals the data
  it('shows only formatted fields of the Possession data', () => {
    fc.assert(
      fc.property(possessionArb, (p) => {
        const pages = grimoirePages(p);
        const roas = p.validation.roas;
        const want = expectedRoa(roas, p.cause);

        // Announcement page.
        expect(pages.announcement.prefix).toBe(p.prefix);
        expect(pages.announcement.asn).toBe(formatAsn(p.asn));
        expect(pages.announcement.asn).toMatch(/^AS\d+$/);
        expect(pages.announcement.length).toBe(formatLength(p.announcedLength));
        expect(pages.announcement.length).toBe(`/${p.prefix.split('/')[1]}`);

        // ROA page.
        if (want === null) {
          expect(pages.roa.notReported).toBe(true);
          expect(pages.roa.prefix).toBeNull();
          expect(pages.roa.authorizedAsn).toBeNull();
          expect(pages.roa.maxLength).toBeNull();
        } else {
          expect(pages.roa.notReported).toBe(false);
          expect(pages.roa.prefix).toBe(want.prefix);
          expect(pages.roa.authorizedAsn).toBe(formatAsn(want.origin));
          expect(pages.roa.authorizedAsn).toMatch(/^AS\d+$/);
          expect(pages.roa.maxLength).toBe(formatLength(want.maxLength));
        }

        // "and N more" only when the list holds more than one ROA.
        expect(pages.roa.moreCount).toBe(roas.length - 1 > 0 ? roas.length - 1 : null);

        // Each page carries the provenance of its own data.
        expect(pages.roa.provenance).toBe(p.rpkiProvenance);
        expect(pages.announcement.provenance).toBe(p.ris.provenance);

        // The cause note appears exactly when the cause is not reported.
        expect(pages.causeNote).toBe(p.cause === 'unspecified' ? FINALE_TEXT.cause.notReported : null);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 8: Grimoire page content equals the data
  it('picks the ROA by the cause rule from the real list in any order', () => {
    fc.assert(
      fc.property(roaListArb, fc.constantFrom(...CAUSES), fc.nat(10), (roas, cause, f) => {
        const p = build(f, cause, roas, 0);
        expect(p.roa).toEqual(expectedRoa(roas, cause));
        if (p.roa !== null) expect(roas).toContain(p.roa);
        else expect(roas.length).toBe(0);
        expect(p.extraRoas).toBe(Math.max(0, roas.length - 1));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 8: Grimoire page content equals the data
  it('shows ROA not reported text for an empty list and the real list otherwise', () => {
    const p = build(0, 'unauthorized-origin-asn', [], 0);
    const pages = grimoirePages(p);
    expect(pages.roa.notReported).toBe(true);
    expect(pages.roa.moreCount).toBeNull();
    expect(FINALE_TEXT.grimoire.roaNotReported).toBe('ROA not reported');
    expect(FINALE_TEXT.grimoire.more(2)).toBe('and 2 more');
  });
});
