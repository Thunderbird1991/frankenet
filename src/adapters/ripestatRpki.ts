// RIPEstat RPKI validation. See .kiro/specs/data-layer/design.md section 7.2.
//
// RFC 6811 states: Valid, Invalid, NotFound. Game names map 1:1: Sealed, Cursed, Unprotected.
// This file is the only producer of RpkiState in the data layer.
//
// A ROA is created at the RIR portal by the prefix holder. This adapter reports how the
// published ROAs validate an announcement (route origin validation). It never creates a ROA.

import { resolveTelemetry } from './cache/resolve';
import { createDefaultContext } from './context';
import type { AdapterContext } from './context';
import { fetchJson } from './http/fetchJson';
import { TIMEOUTS } from './http/timeouts';
import { normalizeAsn } from './normalize/asn';
import { parseCidr } from './normalize/cidr';
import { adapterError, err, ok } from './types';
import type { AdapterError, CommonOptions, Result, TelemetryResult } from './types';

export type RpkiState = 'Valid' | 'Invalid' | 'NotFound';
export type RpkiGameLabel = 'Sealed' | 'Cursed' | 'Unprotected';
/** Why an announcement is Invalid. `unspecified` means the upstream did not say, so the UI must not guess. */
export type InvalidCause = 'unauthorized-origin-asn' | 'max-length-violation' | 'unspecified';

export interface RoaRecord {
  /** The origin ASN the ROA authorizes (not the queried origin). */
  readonly origin: number;
  readonly prefix: string;
  readonly maxLength: number;
  readonly verdict: 'valid' | 'invalid_asn' | 'invalid_length';
}

export interface RpkiValidation {
  /** The queried origin ASN. */
  readonly asn: number;
  /** Canonical prefix, as queried. */
  readonly prefix: string;
  readonly state: RpkiState;
  readonly gameLabel: RpkiGameLabel;
  readonly invalidCause?: InvalidCause;
  readonly roas: readonly RoaRecord[];
  readonly validator: string;
}

export const ADAPTER_ID = 'ripestat-rpki';
export const FRESH_TTL_MS = 10 * 60 * 1000;

/** The single status table. */
const STATUS_TABLE = {
  valid: { state: 'Valid', gameLabel: 'Sealed' },
  invalid_asn: { state: 'Invalid', gameLabel: 'Cursed', invalidCause: 'unauthorized-origin-asn' },
  invalid_length: { state: 'Invalid', gameLabel: 'Cursed', invalidCause: 'max-length-violation' },
  // Defensive: not seen live. The UI must show "cause not reported".
  invalid: { state: 'Invalid', gameLabel: 'Cursed', invalidCause: 'unspecified' },
  unknown: { state: 'NotFound', gameLabel: 'Unprotected' },
} as const satisfies Record<
  string,
  { state: RpkiState; gameLabel: RpkiGameLabel; invalidCause?: InvalidCause }
>;

type StatusKey = keyof typeof STATUS_TABLE;

const ROA_VERDICTS = ['valid', 'invalid_asn', 'invalid_length'] as const;

function schema(path: string, message: string): { ok: false; error: AdapterError } {
  return err(adapterError('schema', `${message} (at ${path})`, { path }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isStatusKey(v: string): v is StatusKey {
  return Object.prototype.hasOwnProperty.call(STATUS_TABLE, v);
}

/** RIPEstat sends the ASN as digits in a string. A number is also accepted. */
function asnFrom(v: unknown, path: string): Result<number, AdapterError> {
  if (typeof v !== 'string' && typeof v !== 'number') return schema(path, 'ASN must be a string or number');
  const n = normalizeAsn(String(v));
  return n.ok ? ok(n.value.asn) : schema(path, `ASN is not valid: ${n.error.message}`);
}

function parseRoa(v: unknown, path: string): Result<RoaRecord, AdapterError> {
  if (!isRecord(v)) return schema(path, 'ROA entry must be an object');
  const origin = asnFrom(v['origin'], `${path}.origin`);
  if (!origin.ok) return origin;
  const prefix = v['prefix'];
  if (typeof prefix !== 'string') return schema(`${path}.prefix`, 'ROA prefix must be a string');
  const maxLength = v['max_length'];
  if (typeof maxLength !== 'number' || !Number.isInteger(maxLength) || maxLength < 0 || maxLength > 128) {
    return schema(`${path}.max_length`, 'max_length must be an integer from 0 to 128');
  }
  const verdict = ROA_VERDICTS.find((x) => x === v['validity']);
  if (verdict === undefined) return schema(`${path}.validity`, 'unexpected ROA validity');
  return ok({ origin: origin.value, prefix, maxLength, verdict });
}

/**
 * Narrows the RIPEstat envelope. Rejects a payload that answers a different question than the one
 * asked, because the cache and bundled loader match only by key and snapshot name.
 */
export function parseRpkiValidation(
  raw: unknown,
  requested: { readonly asn: number; readonly prefix: string },
): Result<RpkiValidation, AdapterError> {
  if (!isRecord(raw)) return schema('$', 'response must be an object');
  if (raw['status'] === 'error') return schema('status', 'upstream envelope reports an error');
  const data = raw['data'];
  if (!isRecord(data)) return schema('data', 'data must be an object');

  const resource = asnFrom(data['resource'], 'data.resource');
  if (!resource.ok) return resource;
  if (resource.value !== requested.asn) {
    return schema('data.resource', `payload is for AS${resource.value}, not AS${requested.asn}`);
  }

  const prefixText = data['prefix'];
  if (typeof prefixText !== 'string') return schema('data.prefix', 'prefix must be a string');
  const echoed = parseCidr(prefixText);
  if (!echoed.ok) return schema('data.prefix', 'prefix is not a valid CIDR');
  if (echoed.value.canonical !== requested.prefix) {
    return schema('data.prefix', `payload is for ${echoed.value.canonical}, not ${requested.prefix}`);
  }

  const status = data['status'];
  if (typeof status !== 'string' || !isStatusKey(status)) {
    return schema('data.status', 'unexpected status value');
  }

  const rawRoas = data['validating_roas'];
  if (!Array.isArray(rawRoas)) return schema('data.validating_roas', 'validating_roas must be an array');
  const roas: RoaRecord[] = [];
  for (let i = 0; i < rawRoas.length; i++) {
    const roa = parseRoa(rawRoas[i], `data.validating_roas[${i}]`);
    if (!roa.ok) return roa;
    roas.push(roa.value);
  }

  const validator = data['validator'];
  if (typeof validator !== 'string') return schema('data.validator', 'validator must be a string');

  const row: { state: RpkiState; gameLabel: RpkiGameLabel; invalidCause?: InvalidCause } = STATUS_TABLE[status];
  return ok({
    asn: requested.asn,
    prefix: requested.prefix,
    state: row.state,
    gameLabel: row.gameLabel,
    ...(row.invalidCause !== undefined ? { invalidCause: row.invalidCause } : {}),
    roas,
    validator,
  });
}

let defaultContext: AdapterContext | undefined;

export async function getRpkiValidation(
  input: { asn: string | number; prefix: string },
  opts: CommonOptions = {},
  ctx?: AdapterContext,
): Promise<TelemetryResult<RpkiValidation>> {
  const asn = normalizeAsn(String(input.asn));
  if (!asn.ok) {
    return {
      ok: false,
      error: adapterError('invalid-input', `ASN: ${asn.error.message}`),
      attempts: [],
    };
  }
  const cidr = parseCidr(String(input.prefix));
  if (!cidr.ok) {
    return {
      ok: false,
      error: adapterError('invalid-input', `Prefix: ${cidr.error.message}`),
      attempts: [],
    };
  }

  const context = ctx ?? (defaultContext ??= createDefaultContext());
  const requested = { asn: asn.value.asn, prefix: cidr.value.canonical };
  const source =
    `https://stat.ripe.net/data/rpki-validation/data.json?resource=${asn.value.display}` +
    `&prefix=${encodeURIComponent(requested.prefix)}&sourceapp=frankenet`;
  const timeoutMs = opts.timeoutMs ?? TIMEOUTS.RIPESTAT;

  return resolveTelemetry<RpkiValidation>(
    {
      adapterId: ADAPTER_ID,
      queryKey: `${asn.value.display}|${requested.prefix}`,
      snapshotName: `ripestat-rpki-${asn.value.display}`,
      freshTtlMs: FRESH_TTL_MS,
      source,
      timeoutMs,
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.initiator !== undefined ? { initiator: opts.initiator } : {}),
      ...(opts.preferLive !== undefined ? { preferLive: opts.preferLive } : {}),
      fetchLive: async (signal) => {
        const res = await fetchJson(
          source,
          { headers: { accept: 'application/json' } },
          { timeoutMs, signal, fetch: context.fetch },
        );
        if (!res.ok) return res;
        return ok({ raw: res.value.json, receivedAt: context.now().toISOString() });
      },
      parse: (raw) => parseRpkiValidation(raw, requested),
    },
    context,
  );
}
