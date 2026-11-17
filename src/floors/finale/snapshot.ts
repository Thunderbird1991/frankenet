// Bundled real Possession snapshots (design 3.7). Pure: no DOM, no Three.js, no randomness.
// A snapshot is a real capture written by scripts/capture-invalid.ts. Nothing here invents data.
import { isIsoUtc, normalizeAsn, parseCidr, parseRisUpdate, parseRpkiValidation } from '../../adapters';
import type { BundledLoader, InvalidCause, Provenance, Result, RisUpdate, RpkiValidation, SnapshotFile } from '../../adapters';
import { err, ok } from '../../adapters/types';

export interface PossessionSnapshot {
  readonly name: string;
  readonly validation: RpkiValidation;
  readonly update: RisUpdate;
  /** { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt } */
  readonly rpkiProvenance: Provenance;
  /** { badge: 'CACHED_SNAPSHOT', source: ris.source, capturedAt: ris.capturedAt } */
  readonly risProvenance: Provenance;
}

export interface SnapshotProblem {
  readonly code: string;
  readonly message: string;
}

export const POSSESSION_SNAPSHOT_NAMES = ['finale-possession-invalid-asn', 'finale-possession-invalid-length'] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function problem(code: string, message: string): { ok: false; error: SnapshotProblem } {
  return err({ code, message });
}

/** Requirements 5.6 and 5.7. Every check must hold, otherwise no value is returned. */
export function validatePossessionSnapshot(file: SnapshotFile): Result<PossessionSnapshot, SnapshotProblem> {
  if (file.provenance !== 'CACHED_SNAPSHOT') return problem('provenance', 'provenance must be CACHED_SNAPSHOT');
  if (!isIsoUtc(file.capturedAt)) return problem('captured-at', 'capturedAt must be ISO 8601 UTC');
  if (typeof file.source !== 'string' || file.source === '') return problem('source', 'source missing');

  const raw = file.raw;
  if (!isRecord(raw)) return problem('raw', 'raw must be an object');
  const rpki = raw['rpki'];
  const ris = raw['ris'];
  if (!isRecord(rpki)) return problem('raw-rpki', 'raw.rpki must be an object');
  if (!isRecord(ris)) return problem('raw-ris', 'raw.ris must be an object');
  const risSource = ris['source'];
  const risCapturedAt = ris['capturedAt'];
  const frame = ris['frame'];
  if (typeof risSource !== 'string' || risSource === '') return problem('ris-source', 'raw.ris.source missing');
  if (!isIsoUtc(risCapturedAt)) return problem('ris-captured-at', 'raw.ris.capturedAt must be ISO 8601 UTC');
  if (typeof frame !== 'string') return problem('ris-frame', 'raw.ris.frame must be a string');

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

  const update = parseRisUpdate(frame);
  if (!update.ok) return problem('ris-parse', update.error.message);
  if (update.value.originAsn !== requested.asn) return problem('ris-origin', 'RIS origin ASN differs from the RPKI ASN');
  const announcesPrefix = update.value.announced.some((p) => {
    const c = parseCidr(p);
    return c.ok && c.value.canonical === requested.prefix;
  });
  if (!announcesPrefix) return problem('ris-prefix', 'RIS update does not announce the RPKI prefix');

  return ok({
    name: file.name,
    validation: validation.value,
    update: update.value,
    rpkiProvenance: { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt },
    risProvenance: { badge: 'CACHED_SNAPSHOT', source: risSource, capturedAt: risCapturedAt },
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
