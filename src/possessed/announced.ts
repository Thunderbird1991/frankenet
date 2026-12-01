// Announced_Set cap and the Seal_Row built from an adapter result. Pure.

import type { RpkiValidation } from '../adapters';
import type { AdapterError } from '../adapters';
import type { AnnouncedSet, OriginPair, SealLabel, SealRow, SealState, Stamp } from './deps';

/** Keeps the first `cap` prefixes in the order given. `totalAnnounced` is the size before the cap. */
export function capAnnounced(prefixes: readonly string[], cap: number): AnnouncedSet {
  const n = Math.max(0, Math.floor(cap));
  return { prefixes: prefixes.slice(0, n), totalAnnounced: prefixes.length };
}

/** The 1:1 RFC 6811 mapping. Valid = Sealed, Invalid = Cursed, NotFound = Unprotected. */
export function labelFor(state: SealState): SealLabel {
  switch (state) {
    case 'Valid':
      return 'Sealed';
    case 'Invalid':
      return 'Cursed';
    case 'NotFound':
      return 'Unprotected';
  }
}

/** A checked row. State, label and cause are copied from the adapter result, never derived here. */
export function checkedRow(pair: OriginPair, v: RpkiValidation, stamp: Stamp): SealRow {
  return {
    pair,
    status: 'checked',
    state: v.state,
    label: v.gameLabel,
    ...(v.invalidCause !== undefined ? { cause: v.invalidCause } : {}),
    roas: v.roas.map((r) => ({ origin: r.origin, prefix: r.prefix, maxLength: r.maxLength })),
    stamp,
  };
}

const REASONS: Readonly<Record<AdapterError['kind'], string>> = {
  'invalid-input': 'the prefix was not accepted',
  timeout: 'the check timed out',
  network: 'the network call failed',
  http: 'the server answered with an error',
  'rate-limited': 'the server asked us to slow down',
  parse: 'the answer could not be read',
  schema: 'the answer had an unexpected shape',
  'not-configured': 'the check is not configured',
  unavailable: 'no data is available',
};

/** An Unchecked_Row. The reason is the short phrase for the error kind plus the adapter's own error text. */
export function uncheckedRow(pair: OriginPair, error: AdapterError): SealRow {
  const text = typeof error.message === 'string' ? error.message.trim() : '';
  const base = REASONS[error.kind];
  return { pair, status: 'unchecked', reason: text === '' ? base : `${base} (${text})` };
}
