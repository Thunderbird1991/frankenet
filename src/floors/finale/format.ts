import type { InvalidCause } from '../../adapters';
import { FINALE_TEXT } from './strings';

/** The kind of value a Doctor line token accepts. */
export type TokenKind = 'asn' | 'prefix' | 'int' | 'text';

export interface DoctorLine {
  readonly id: string;
  readonly template: string;
  /** Token names as they appear in the template, with the kind each one must have. */
  readonly tokens: Readonly<Record<string, TokenKind>>;
  /** Shown when any token is unusable. Has no digit and no brace. */
  readonly fallback: string;
}

const MAX_ASN = 4_294_967_295;
const MAX_PREFIX_LENGTH = 128;

/** `AS13335`, or null unless `n` is an integer from 0 to 4 294 967 295. */
export function formatAsn(n: number): string | null {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_ASN) return null;
  return `AS${n}`;
}

/** `/24`, or null unless `n` is an integer from 0 to 128. */
export function formatLength(n: number): string | null {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_PREFIX_LENGTH) return null;
  return `/${n}`;
}

/** `m:ss`. Minutes are not padded and may exceed 59. Negative or non-finite input gives `0:00`. */
export function formatRunTime(ms: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '0:00';
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

/** The plain-words reason an announcement is Invalid. Never guesses for `unspecified`. */
export function causeWords(cause: InvalidCause): string {
  switch (cause) {
    case 'unauthorized-origin-asn':
      return FINALE_TEXT.cause.unauthorizedOrigin;
    case 'max-length-violation':
      return FINALE_TEXT.cause.maxLength;
    default:
      return FINALE_TEXT.cause.notReported;
  }
}

/** The text of a token value for its kind, or null when the value is not usable. */
function renderToken(kind: TokenKind, value: unknown): string | null {
  switch (kind) {
    case 'asn':
      return typeof value === 'number' ? formatAsn(value) : null;
    case 'int':
      return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) ? String(value) : null;
    case 'prefix':
    case 'text':
      return typeof value === 'string' && value.length > 0 ? value : null;
    default:
      return null;
  }
}

/** The filled template, or the fallback when any declared token is missing or unusable, or a brace remains. */
export function fillTemplate(line: DoctorLine, values: Readonly<Record<string, unknown>>): string {
  const rendered = new Map<string, string>();
  for (const [name, kind] of Object.entries(line.tokens)) {
    const text = renderToken(kind, Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined);
    if (text === null) return line.fallback;
    rendered.set(name, text);
  }
  const out = line.template.replace(/\{(\w+)\}/g, (whole, name: string) => rendered.get(name) ?? whole);
  return /[{}]/.test(out) ? line.fallback : out;
}
