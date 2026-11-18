import { parseCidr } from '../../adapters';
import type { InvalidCause, Provenance, RoaRecord, RpkiValidation } from '../../adapters';
import { fillTemplate, formatAsn, formatLength } from './format';
import { DOCTOR_LINES, FINALE_TEXT } from './strings';

export type PossessionOrigin = 'live' | 'bundled';

/**
 * What the Possession needs to know about the announcement: its origin and the announced prefixes.
 * A live `RisUpdate` fits this shape. A bundled snapshot builds it from a real RIPEstat looking-glass
 * response (the origin the route collectors saw), see snapshot.ts.
 */
export interface ObservedAnnouncement {
  readonly originAsn: number | null;
  readonly announced: readonly string[];
}
export type CauseChoice = 'wrong-origin' | 'too-specific';

export interface Possession {
  readonly origin: PossessionOrigin;
  /** The announcing origin. Equals `validation.asn`. */
  readonly asn: number;
  /** Canonical prefix. Equals `validation.prefix`. */
  readonly prefix: string;
  readonly announcedLength: number;
  /** `validation.invalidCause`, never derived from lengths or ASNs. */
  readonly cause: InvalidCause;
  readonly validation: RpkiValidation;
  readonly roa: RoaRecord | null;
  /** `validation.roas.length - 1`, at least 0. */
  readonly extraRoas: number;
  readonly rpkiProvenance: Provenance;
  /** The announcement data and its own provenance (a RIS frame when live, a looking-glass response when bundled). */
  readonly ris: { readonly update: ObservedAnnouncement; readonly provenance: Provenance };
  /** True when the Possession is a RIPE NCC RPKI test beacon (a deliberately Invalid announcement). */
  readonly beacon: boolean;
}

/** The ROA the Grimoire shows. Always a real record from the list, or null for an empty list. */
function chooseRoa(roas: readonly RoaRecord[], cause: InvalidCause): RoaRecord | null {
  const wanted =
    cause === 'unauthorized-origin-asn' ? 'invalid_asn' : cause === 'max-length-violation' ? 'invalid_length' : null;
  const match = wanted === null ? undefined : roas.find((r) => r.verdict === wanted);
  return match ?? roas[0] ?? null;
}

/** Null unless the state is Invalid, the ASN matches `originAsn` and the announced list holds the prefix. */
export function buildPossession(i: {
  origin: PossessionOrigin;
  validation: RpkiValidation;
  rpkiProvenance: Provenance;
  update: ObservedAnnouncement;
  risProvenance: Provenance;
  beacon?: boolean;
}): Possession | null {
  const { validation, update } = i;
  if (validation.state !== 'Invalid') return null;
  if (update.originAsn === null || update.originAsn !== validation.asn) return null;
  const announces = update.announced.some((p) => {
    const c = parseCidr(p);
    return c.ok && c.value.canonical === validation.prefix;
  });
  if (!announces) return null;
  const parsed = parseCidr(validation.prefix);
  if (!parsed.ok) return null;
  const cause: InvalidCause = validation.invalidCause ?? 'unspecified';
  return {
    origin: i.origin,
    asn: validation.asn,
    prefix: validation.prefix,
    announcedLength: parsed.value.length,
    cause,
    validation,
    roa: chooseRoa(validation.roas, cause),
    extraRoas: Math.max(0, validation.roas.length - 1),
    rpkiProvenance: i.rpkiProvenance,
    ris: { update, provenance: i.risProvenance },
    beacon: i.beacon === true,
  };
}

/** The Doctor line that names a RIPE NCC RPKI test beacon, or null for any other Possession. */
export function beaconDoctorLine(p: Pick<Possession, 'beacon' | 'asn' | 'prefix'>): string | null {
  if (!p.beacon) return null;
  return fillTemplate(DOCTOR_LINES.possessionBeacon, { announcedAsn: p.asn, announcedPrefix: p.prefix });
}

export function causeOfChoice(c: CauseChoice): 'unauthorized-origin-asn' | 'max-length-violation' {
  return c === 'wrong-origin' ? 'unauthorized-origin-asn' : 'max-length-violation';
}

/** The seal that matches a cause. `unspecified` accepts both, so the Judge Tour picks wrong-origin. */
export function choiceOfCause(cause: Possession['cause']): CauseChoice {
  return cause === 'max-length-violation' ? 'too-specific' : 'wrong-origin';
}

/** True when the choice is correct. An `unspecified` cause accepts both choices. */
export function judgeCause(p: Pick<Possession, 'cause'>, choice: CauseChoice): boolean {
  if (p.cause === 'unspecified') return true;
  return causeOfChoice(choice) === p.cause;
}

export interface GrimoirePages {
  readonly roa: {
    readonly notReported: boolean;
    readonly prefix: string | null;
    readonly authorizedAsn: string | null;
    readonly maxLength: string | null;
    /** `extraRoas`, only when above 0. */
    readonly moreCount: number | null;
    readonly provenance: Provenance;
  };
  readonly announcement: {
    readonly prefix: string;
    readonly asn: string;
    readonly length: string;
    readonly provenance: Provenance;
  };
  readonly causeNote: string | null;
  /** The footer sentence that names a RIPE NCC RPKI test beacon, or null for any other Possession. */
  readonly beaconNote: string | null;
}

/** Copies and formats fields of the Possession. No other arithmetic. */
export function grimoirePages(p: Possession): GrimoirePages {
  const roa = p.roa;
  return {
    roa: {
      notReported: roa === null,
      prefix: roa === null ? null : roa.prefix,
      authorizedAsn: roa === null ? null : formatAsn(roa.origin),
      maxLength: roa === null ? null : formatLength(roa.maxLength),
      moreCount: p.extraRoas > 0 ? p.extraRoas : null,
      provenance: p.rpkiProvenance,
    },
    announcement: {
      prefix: p.prefix,
      asn: formatAsn(p.asn) ?? `AS${p.asn}`,
      length: formatLength(p.announcedLength) ?? `/${p.announcedLength}`,
      provenance: p.ris.provenance,
    },
    causeNote: p.cause === 'unspecified' ? FINALE_TEXT.cause.notReported : null,
    beaconNote: p.beacon ? FINALE_TEXT.grimoire.beaconNote : null,
  };
}
