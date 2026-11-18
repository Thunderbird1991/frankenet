// Bundled real Possession snapshots (design 3.7). Pure: no DOM, no Three.js, no randomness.
// A snapshot is a real capture written by scripts/capture-invalid.ts. Nothing here invents data.
//
// The bundled Possession is a RIPE NCC RPKI test beacon: a permanent, deliberately Invalid
// announcement. Its origin comes from a real RIPEstat looking-glass response (what the RIS route
// collectors see in BGP), and its RPKI state comes from a real RIPEstat rpki-validation response for
// that origin and prefix.
import { isIsoUtc, normalizeAsn, parseCidr, parseRpkiValidation } from '../../adapters';
import type { BundledLoader, InvalidCause, Provenance, Result, RpkiValidation, SnapshotFile } from '../../adapters';
import { err, ok } from '../../adapters/types';
import type { ObservedAnnouncement } from './possession';

export interface PossessionSnapshot {
  readonly name: string;
  readonly validation: RpkiValidation;
  /** Built from the looking-glass response: the observed origin and the beacon prefix. */
  readonly update: ObservedAnnouncement;
  /** { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt } */
  readonly rpkiProvenance: Provenance;
  /** { badge: 'CACHED_SNAPSHOT', source: routing.source, capturedAt: routing.capturedAt } */
  readonly risProvenance: Provenance;
  /** True when the prefix is a listed RIPE NCC RPKI test beacon. */
  readonly beacon: boolean;
}

export interface SnapshotProblem {
  readonly code: string;
  readonly message: string;
}

/** Only the invalid_asn capture is bundled. An invalid_length Possession comes only from a live find. */
export const POSSESSION_SNAPSHOT_NAMES = ['finale-possession-beacon-invalid-asn'] as const;

/**
 * RIPE NCC RPKI routing beacons that are Invalid on purpose. Source:
 * https://ris.ripe.net/docs/routing-beacons (section "Resource Certification (RPKI) Routing Beacons").
 * The page announces them permanently (no schedule). The ROA lists another ASN than the announcing one,
 * so the cause is an unauthorized origin ASN.
 */
export const RPKI_TEST_BEACONS: readonly { readonly prefix: string; readonly cause: InvalidCause }[] = Object.freeze([
  Object.freeze({ prefix: '93.175.147.0/24', cause: 'unauthorized-origin-asn' as const }),
]);

export const RPKI_TEST_BEACON_DOC_URL = 'https://ris.ripe.net/docs/routing-beacons';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function problem(code: string, message: string): { ok: false; error: SnapshotProblem } {
  return err({ code, message });
}

/**
 * Reads a RIPEstat looking-glass response and returns the single origin ASN that the route collectors
 * see for `prefix`. Fails when the response is not ok, no peer carries the prefix, an origin cannot be
 * read, or the peers disagree on the origin. The script and the snapshot validation both call this.
 */
export function observedOrigin(body: unknown, prefix: string): Result<{ originAsn: number; peers: number }, SnapshotProblem> {
  if (!isRecord(body)) return problem('routing-body', 'looking-glass response must be an object');
  if (body['status'] !== 'ok') return problem('routing-status', 'looking-glass status is not ok');
  const data = body['data'];
  if (!isRecord(data)) return problem('routing-data', 'looking-glass data must be an object');
  const rrcs = data['rrcs'];
  if (!Array.isArray(rrcs)) return problem('routing-rrcs', 'looking-glass rrcs must be a list');
  const wanted = parseCidr(prefix);
  if (!wanted.ok) return problem('routing-prefix', 'prefix is not a valid CIDR');

  const origins = new Set<number>();
  let peers = 0;
  for (const rrc of rrcs) {
    if (!isRecord(rrc) || !Array.isArray(rrc['peers'])) continue;
    for (const peer of rrc['peers'] as unknown[]) {
      if (!isRecord(peer)) continue;
      const p = peer['prefix'];
      if (typeof p !== 'string') continue;
      const c = parseCidr(p);
      if (!c.ok || c.value.canonical !== wanted.value.canonical) continue;
      const origin = peer['asn_origin'];
      if (typeof origin !== 'string' && typeof origin !== 'number') return problem('routing-origin', 'peer origin missing');
      const a = normalizeAsn(String(origin));
      if (!a.ok) return problem('routing-origin', 'peer origin is not a single ASN');
      origins.add(a.value.asn);
      peers++;
    }
  }
  if (peers === 0) return problem('routing-none', 'no collector peer announces the prefix');
  if (origins.size !== 1) return problem('routing-origins', 'collector peers disagree on the origin ASN');
  const [originAsn] = [...origins];
  return ok({ originAsn: originAsn as number, peers });
}

/** Requirements 5.6 and 5.7. Every check must hold, otherwise no value is returned. */
export function validatePossessionSnapshot(file: SnapshotFile): Result<PossessionSnapshot, SnapshotProblem> {
  if (file.provenance !== 'CACHED_SNAPSHOT') return problem('provenance', 'provenance must be CACHED_SNAPSHOT');
  if (!isIsoUtc(file.capturedAt)) return problem('captured-at', 'capturedAt must be ISO 8601 UTC');
  if (typeof file.source !== 'string' || file.source === '') return problem('source', 'source missing');

  const raw = file.raw;
  if (!isRecord(raw)) return problem('raw', 'raw must be an object');
  const rpki = raw['rpki'];
  const routing = raw['routing'];
  if (!isRecord(rpki)) return problem('raw-rpki', 'raw.rpki must be an object');
  if (!isRecord(routing)) return problem('raw-routing', 'raw.routing must be an object');
  const routingSource = routing['source'];
  const routingCapturedAt = routing['capturedAt'];
  const response = routing['response'];
  if (typeof routingSource !== 'string' || routingSource === '') return problem('routing-source', 'raw.routing.source missing');
  if (!isIsoUtc(routingCapturedAt)) return problem('routing-captured-at', 'raw.routing.capturedAt must be ISO 8601 UTC');

  const data = rpki['data'];
  if (!isRecord(data)) return problem('rpki-data', 'raw.rpki.data must be an object');
  const resource = data['resource'];
  const prefixText = data['prefix'];
  if (typeof resource !== 'string' && typeof resource !== 'number') return problem('rpki-resource', 'rpki resource missing');
  if (typeof prefixText !== 'string') return problem('rpki-prefix', 'rpki prefix missing');
  const asn = normalizeAsn(String(resource));
  if (!asn.ok) return problem('rpki-resource', 'rpki resource is not an ASN');
  const cidr = parseCidr(prefixText);
  if (!cidr.ok) return problem('rpki-prefix', 'rpki prefix is not a valid CIDR');

  const requested = { asn: asn.value.asn, prefix: cidr.value.canonical };
  const validation = parseRpkiValidation(rpki, requested);
  if (!validation.ok) return problem('rpki-parse', validation.error.message);
  if (validation.value.state !== 'Invalid') return problem('rpki-state', 'rpki state is not Invalid');

  const seen = observedOrigin(response, requested.prefix);
  if (!seen.ok) return seen;
  if (seen.value.originAsn !== requested.asn) return problem('routing-origin', 'observed origin ASN differs from the RPKI ASN');

  const listed = RPKI_TEST_BEACONS.find((b) => {
    const c = parseCidr(b.prefix);
    return c.ok && c.value.canonical === requested.prefix;
  });
  if (listed !== undefined && validation.value.invalidCause !== listed.cause) {
    return problem('beacon-cause', 'a listed test beacon must be Invalid for the documented cause');
  }

  return ok({
    name: file.name,
    validation: validation.value,
    update: { originAsn: seen.value.originAsn, announced: [requested.prefix] },
    rpkiProvenance: { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt },
    risProvenance: { badge: 'CACHED_SNAPSHOT', source: routingSource, capturedAt: routingCapturedAt },
    beacon: listed !== undefined,
  });
}

/** Valid snapshots in the order of POSSESSION_SNAPSHOT_NAMES. A rejecting loader gives an empty list. */
export async function loadPossessionSnapshots(b: Pick<BundledLoader, 'find'>): Promise<PossessionSnapshot[]> {
  const out: PossessionSnapshot[] = [];
  for (const name of POSSESSION_SNAPSHOT_NAMES) {
    try {
      const file = await b.find(name);
      if (file === null) continue;
      const v = validatePossessionSnapshot(file);
      if (v.ok) out.push(v.value);
    } catch {
      return [];
    }
  }
  return out;
}

/** First snapshot whose cause differs from `lastCause`, else the first, else null. */
export function chooseSnapshot(valid: readonly PossessionSnapshot[], lastCause: InvalidCause | null): PossessionSnapshot | null {
  const different = valid.find((s) => s.validation.invalidCause !== lastCause);
  return different ?? valid[0] ?? null;
}
