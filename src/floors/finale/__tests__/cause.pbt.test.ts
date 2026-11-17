import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { InvalidCause } from '../../../adapters';
import { causeWords } from '../format';
import { buildPossession, causeOfChoice, judgeCause } from '../possession';
import type { CauseChoice } from '../possession';
import {
  INVALID_FIXTURES,
  NOT_FOUND,
  REAL_UPDATES,
  RIS_PROVENANCE,
  VALID,
  pairedUpdate,
  withCause,
} from './realPossessions';

const CAUSES: readonly InvalidCause[] = ['unauthorized-origin-asn', 'max-length-violation', 'unspecified'];
const CHOICES: readonly CauseChoice[] = ['wrong-origin', 'too-specific'];

describe('cause judging', () => {
  it('has real input to work with', () => {
    expect(REAL_UPDATES.length).toBeGreaterThan(0);
    expect(INVALID_FIXTURES.length).toBe(2);
  });

  // Feature: finale-gameplay, Property 7: Cause judging
  it('judges a choice correct only when it maps to the Possession cause', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...INVALID_FIXTURES),
        fc.constantFrom(...CAUSES),
        fc.constantFrom(...CHOICES),
        fc.constantFrom(...REAL_UPDATES),
        fc.constantFrom('live' as const, 'bundled' as const),
        (fixture, cause, choice, update, origin) => {
          const validation = withCause(fixture.validation, cause);
          const p = buildPossession({
            origin,
            validation,
            rpkiProvenance: fixture.provenance,
            update: pairedUpdate(update, validation),
            risProvenance: RIS_PROVENANCE,
          });
          expect(p).not.toBeNull();
          if (p === null) return;
          // The stored cause is the reported one, never recomputed.
          expect(p.cause).toBe(cause);
          const correct = judgeCause(p, choice);
          if (cause === 'unauthorized-origin-asn') expect(correct).toBe(choice === 'wrong-origin');
          else if (cause === 'max-length-violation') expect(correct).toBe(choice === 'too-specific');
          else expect(correct).toBe(true);
          // One Mistake per incorrect choice, none when unspecified.
          const mistakes = correct ? 0 : 1;
          expect(mistakes).toBe(cause === 'unspecified' ? 0 : causeOfChoice(choice) === cause ? 0 : 1);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 7: Cause judging
  it('keeps the reported cause whatever the prefix lengths and ASNs are', () => {
    fc.assert(
      fc.property(fc.constantFrom(...INVALID_FIXTURES), fc.constantFrom(...REAL_UPDATES), (fixture, update) => {
        // The fixtures differ in lengths and ASNs. The cause still equals the adapter's own value.
        const p = buildPossession({
          origin: 'live',
          validation: fixture.validation,
          rpkiProvenance: fixture.provenance,
          update: pairedUpdate(update, fixture.validation),
          risProvenance: RIS_PROVENANCE,
        });
        expect(p?.cause).toBe(fixture.validation.invalidCause);
        const unspecified = buildPossession({
          origin: 'live',
          validation: withCause(fixture.validation, 'unspecified'),
          rpkiProvenance: fixture.provenance,
          update: pairedUpdate(update, fixture.validation),
          risProvenance: RIS_PROVENANCE,
        });
        expect(unspecified?.cause).toBe('unspecified');
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 7: Cause judging
  it('maps the choices and names the three causes in plain words', () => {
    expect(causeOfChoice('wrong-origin')).toBe('unauthorized-origin-asn');
    expect(causeOfChoice('too-specific')).toBe('max-length-violation');
    expect(causeWords('unauthorized-origin-asn')).toBe('unauthorized origin ASN');
    expect(causeWords('max-length-violation')).toBe('maxLength violation');
    expect(causeWords('unspecified')).toBe('cause not reported');
  });

  // Feature: finale-gameplay, Property 7: Cause judging
  it('builds no Possession from a Valid or NotFound result, or when the update does not match', () => {
    fc.assert(
      fc.property(fc.constantFrom(VALID, NOT_FOUND), fc.constantFrom(...REAL_UPDATES), (fixture, update) => {
        expect(
          buildPossession({
            origin: 'live',
            validation: fixture.validation,
            rpkiProvenance: fixture.provenance,
            update: pairedUpdate(update, fixture.validation),
            risProvenance: RIS_PROVENANCE,
          }),
        ).toBeNull();
      }),
      { numRuns: 200 },
    );
    const invalid = INVALID_FIXTURES[0];
    if (invalid === undefined) throw new Error('no fixture');
    for (const update of REAL_UPDATES.slice(0, 20)) {
      // Real updates as they are announce other prefixes or origins.
      const p = buildPossession({
        origin: 'live',
        validation: invalid.validation,
        rpkiProvenance: invalid.provenance,
        update,
        risProvenance: RIS_PROVENANCE,
      });
      expect(p).toBeNull();
    }
  });
});
