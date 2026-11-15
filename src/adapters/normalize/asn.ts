import { err, ok, type Result } from '../types';

export interface NormalizedAsn {
  readonly asn: number;
  readonly display: string; // 'AS13335'
  readonly digits: string; // '13335'
}

export type AsnReason = 'empty' | 'format' | 'zero' | 'out-of-range';

export interface AsnProblem {
  readonly code: AsnReason;
  readonly message: string;
}

const MAX_ASN = 4_294_967_295;
const ASN_PATTERN = /^(?:as)?(\d{1,10})$/i;

/** Accepts `13335`, `as13335`, `AS13335` (any case, surrounding whitespace). Never throws. */
export function normalizeAsn(input: string): Result<NormalizedAsn, AsnProblem> {
  if (typeof input !== 'string') return err({ code: 'format', message: 'ASN must be a string' });
  const text = input.trim();
  if (text === '') return err({ code: 'empty', message: 'ASN is empty' });

  const match = ASN_PATTERN.exec(text);
  if (match === null) return err({ code: 'format', message: 'ASN must look like 13335 or AS13335' });

  const asn = Number(match[1]);
  if (asn === 0) return err({ code: 'zero', message: 'AS0 is not a valid origin' });
  if (asn > MAX_ASN) return err({ code: 'out-of-range', message: 'ASN exceeds 4294967295' });

  const digits = String(asn);
  return ok({ asn, display: `AS${digits}`, digits });
}
