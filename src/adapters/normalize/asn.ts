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

/** True when `name` already names the ASN, for example "AS812 (ROGERS-COMMUNICATIONS)" for 812 or "AS812". */
export function nameMentionsAsn(name: string, asn: string | number): boolean {
  const digits = String(asn).trim().replace(/^as/i, '').replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits)) return false;
  return new RegExp(`\\bAS0*${digits}\\b`, 'i').test(name);
}

/**
 * One label for an ASN and its name: `AS812 (ROGERS-COMMUNICATIONS)`, or `AS812` with no name.
 * A name that already carries the ASN (IODA names do) is returned as it is, so the ASN is never repeated.
 */
export function formatAsnLabel(asn: string | number, name: string | null | undefined): string {
  const display = `AS${String(asn).trim().replace(/^as/i, '')}`;
  const clean = typeof name === 'string' ? name.trim() : '';
  if (clean === '') return display;
  return nameMentionsAsn(clean, asn) ? clean : `${display} (${clean})`;
}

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
