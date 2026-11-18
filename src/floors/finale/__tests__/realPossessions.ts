// Shared test input for the Possession tests. Everything comes from real captures:
// the RIPEstat fixtures and the real rrc00 frames. Only structure is varied by the tests.
import { readFileSync, readdirSync } from 'node:fs';
import { parseRisUpdate, parseRpkiValidation } from '../../../adapters';
import type { InvalidCause, Provenance, RisUpdate, RpkiValidation, SnapshotFile } from '../../../adapters';

interface FixtureFile {
  readonly source: string;
  readonly capturedAt: string;
  readonly raw: unknown;
}

const load = (name: string): FixtureFile =>
  JSON.parse(readFileSync(new URL(`../../../adapters/__fixtures__/${name}.json`, import.meta.url), 'utf8')) as FixtureFile;

export interface RealRpki {
  readonly name: string;
  readonly validation: RpkiValidation;
  readonly provenance: Provenance;
}

function realRpki(name: string): RealRpki {
  const file = load(name);
  const data = (file.raw as { data: { resource: string; prefix: string } }).data;
  const parsed = parseRpkiValidation(file.raw, { asn: Number(data.resource), prefix: data.prefix });
  if (!parsed.ok) throw new Error(`fixture ${name} does not parse: ${parsed.error.message}`);
  return {
    name,
    validation: parsed.value,
    provenance: { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt },
  };
}

export const INVALID_ASN = realRpki('ripestat-rpki-invalid-asn');
export const INVALID_LENGTH = realRpki('ripestat-rpki-invalid-length');
export const VALID = realRpki('ripestat-rpki-valid');
export const NOT_FOUND = realRpki('ripestat-rpki-unknown');
export const INVALID_FIXTURES: readonly RealRpki[] = [INVALID_ASN, INVALID_LENGTH];

const ris = load('ris-live-rrc00-60s');
export const RIS_PROVENANCE: Provenance = {
  badge: 'LIVE_STREAM',
  source: ris.source,
  capturedAt: ris.capturedAt,
};

/** Real rrc00 updates that carry an origin ASN and at least one announced prefix. */
export const REAL_UPDATES: readonly RisUpdate[] = (ris.raw as { frames: { data: string }[] }).frames
  .map((f) => parseRisUpdate(f.data))
  .flatMap((r) => (r.ok && r.value.originAsn !== null && r.value.announced.length > 0 ? [r.value] : []));

/**
 * A real update that announces the validation's prefix from its origin ASN: the real update's other
 * fields are kept, only the origin and the announced list are pointed at the real validation pair.
 */
export function pairedUpdate(update: RisUpdate, validation: RpkiValidation): RisUpdate {
  return { ...update, originAsn: validation.asn, announced: [validation.prefix, ...update.announced] };
}

/** The same real validation with the cause set structurally. `unspecified` drops the field. */
export function withCause(validation: RpkiValidation, cause: InvalidCause): RpkiValidation {
  const { invalidCause: _dropped, ...rest } = validation;
  return cause === 'unspecified' ? rest : { ...rest, invalidCause: cause };
}

/** The raw parsed JSON of a RIPEstat fixture (the `raw` part, untouched). */
export function fixtureRaw(name: string): unknown {
  return load(name).raw;
}

const FINALE_DIR = new URL('../../../../data/cache/finale/', import.meta.url);

/** Every real capture file in data/cache/finale, parsed, in file name order. */
export const FINALE_CAPTURES: readonly SnapshotFile[] = readdirSync(FINALE_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, FINALE_DIR), 'utf8')) as SnapshotFile);
