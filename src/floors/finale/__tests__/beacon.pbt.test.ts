import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { beaconDoctorLine, buildPossession, grimoirePages } from '../possession';
import type { Possession } from '../possession';
import { loadPossessionSnapshots } from '../snapshot';
import { DOCTOR_LINES, FINALE_TEXT } from '../strings';
import { FINALE_CAPTURES, INVALID_ASN, INVALID_LENGTH, REAL_UPDATES, RIS_PROVENANCE, pairedUpdate } from './realPossessions';

const bundled = {
  find: async (name: string) => FINALE_CAPTURES.find((f) => f.name === name) ?? null,
};

async function beaconPossessions(): Promise<Possession[]> {
  const snaps = await loadPossessionSnapshots(bundled);
  return snaps.flatMap((s) => {
    const p = buildPossession({
      origin: 'bundled',
      validation: s.validation,
      rpkiProvenance: s.rpkiProvenance,
      update: s.update,
      risProvenance: s.risProvenance,
      beacon: s.beacon,
    });
    return p === null ? [] : [p];
  });
}

describe('beacon label', () => {
  it('the real bundled snapshot is a beacon Possession', async () => {
    const snaps = await loadPossessionSnapshots(bundled);
    expect(snaps.length).toBeGreaterThan(0);
    for (const s of snaps) expect(s.beacon).toBe(true);
    const ps = await beaconPossessions();
    expect(ps.length).toBe(snaps.length);
    for (const p of ps) expect(p.beacon).toBe(true);
  });

  // Feature: finale-gameplay, Property 26: The beacon label is shown whenever the beacon snapshot is used
  it('Property 26: a beacon Possession carries the Grimoire note and the Doctor line', async () => {
    const ps = await beaconPossessions();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ps), async (p) => {
        expect(grimoirePages(p).beaconNote).toBe(FINALE_TEXT.grimoire.beaconNote);
        const line = beaconDoctorLine(p);
        expect(line).not.toBeNull();
        expect(line).toContain('RIPE NCC RPKI test beacon');
        expect(line).toContain('Invalid');
        expect(line).toContain(`AS${p.asn}`);
        expect(line).toContain(p.prefix);
        expect(line).not.toBe(DOCTOR_LINES.possessionBeacon.fallback);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 26: The beacon label is shown whenever the beacon snapshot is used
  it('Property 26: a live-style Possession has neither label', () => {
    fc.assert(
      fc.property(fc.constantFrom(INVALID_ASN, INVALID_LENGTH), fc.constantFrom(...REAL_UPDATES), (rpki, update) => {
        const p = buildPossession({
          origin: 'live',
          validation: rpki.validation,
          rpkiProvenance: rpki.provenance,
          update: pairedUpdate(update, rpki.validation),
          risProvenance: RIS_PROVENANCE,
          beacon: false,
        });
        expect(p).not.toBeNull();
        if (p === null) return;
        expect(p.beacon).toBe(false);
        expect(grimoirePages(p).beaconNote).toBeNull();
        expect(beaconDoctorLine(p)).toBeNull();
        // Leaving the flag out means false as well.
        const q = buildPossession({
          origin: 'live',
          validation: rpki.validation,
          rpkiProvenance: rpki.provenance,
          update: pairedUpdate(update, rpki.validation),
          risProvenance: RIS_PROVENANCE,
        });
        expect(q?.beacon).toBe(false);
        expect(beaconDoctorLine(q as Possession)).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 26: The beacon label is shown whenever the beacon snapshot is used
  it('Property 26: an unusable token gives the fallback, with no digit and no brace', async () => {
    const [p] = await beaconPossessions();
    expect(p).toBeDefined();
    const base = p as Possession;
    const badAsn = fc.constantFrom(-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5, 4_294_967_296);
    const badPrefix = fc.constantFrom('');
    fc.assert(
      fc.property(fc.boolean(), badAsn, badPrefix, (breakAsn, asn, prefix) => {
        const broken = breakAsn ? { ...base, asn } : { ...base, prefix };
        const line = beaconDoctorLine(broken);
        expect(line).toBe(DOCTOR_LINES.possessionBeacon.fallback);
        expect(line).not.toMatch(/[0-9{}]/);
      }),
      { numRuns: 200 },
    );
  });
});
