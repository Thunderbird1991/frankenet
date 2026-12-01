// Registry name (as RIPEstat `rir` returns it) to the member portal where the prefix holder creates a ROA.
// Only the five RIRs. An unknown or missing registry has no portal.
// Registry strings were seen on real answers (docs/AGENT_CATCHES.md, 2026-11-29). Portal names are the approved ones.

const PORTALS: Readonly<Record<string, string>> = Object.freeze({
  APNIC: 'MyAPNIC',
  'RIPE NCC': 'RPKI Dashboard in the RIPE NCC LIR Portal',
  ARIN: 'ARIN Online',
  LACNIC: 'MiLACNIC',
  AFRINIC: 'MyAFRINIC',
});

const NOTES: Readonly<Record<string, string>> = Object.freeze({
  APNIC:
    'Some APNIC members use a national registry (NIR) such as JPNIC or CNNIC instead. If that is you, check there first.',
});

/** Extra note for a registry name, or null. Exact match. */
export function portalNoteFor(rir: string | null): string | null {
  if (rir === null) return null;
  return Object.prototype.hasOwnProperty.call(NOTES, rir) ? (NOTES[rir] as string) : null;
}

/** Portal name for a registry name, or null. Exact match on the names RIPEstat returns. */
export function portalFor(rir: string | null): string | null {
  if (rir === null) return null;
  return Object.prototype.hasOwnProperty.call(PORTALS, rir) ? (PORTALS[rir] as string) : null;
}
