import { err, ok, type Result } from '../types';

export interface DomainProblem {
  readonly code: 'empty' | 'format' | 'too-few-labels' | 'numeric-tld' | 'label' | 'length';
  readonly message: string;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function fail(code: DomainProblem['code'], message: string): { ok: false; error: DomainProblem } {
  return err({ code, message });
}

/**
 * Turns a domain or URL into a lowercase ASCII (punycode) host name.
 * Removes scheme, path, query, fragment, port and one trailing dot. Never throws.
 */
export function normalizeDomain(input: string): Result<string, DomainProblem> {
  if (typeof input !== 'string') return fail('format', 'input must be a string');
  let host = input.trim();
  if (host === '') return fail('empty', 'domain is empty');

  host = host.replace(/^https?:\/\//i, '');
  const cut = host.search(/[/?#]/);
  if (cut !== -1) host = host.slice(0, cut);
  if (host.includes('@')) return fail('format', 'user info is not allowed in a domain');
  host = host.replace(/:\d{1,5}$/, '');
  if (host.endsWith('.')) host = host.slice(0, -1);
  host = host.toLowerCase();
  if (host === '') return fail('empty', 'domain is empty');

  // URL parsing treats a numeric last label as an IPv4 address and throws or rewrites it,
  // so check it on the text we were given.
  if (/\.\d+$/.test(host)) return fail('numeric-tld', 'the last label cannot be all digits');

  let ascii: string;
  try {
    ascii = new URL(`http://${host}`).hostname;
  } catch {
    return fail('format', 'not a valid host name');
  }
  ascii = ascii.toLowerCase();

  if (ascii.length > 253) return fail('length', 'domain is longer than 253 characters');
  const labels = ascii.split('.');
  if (labels.length < 2) return fail('too-few-labels', 'a domain needs at least two labels');
  for (const label of labels) {
    if (!LABEL.test(label)) return fail('label', 'labels are 1 to 63 of a-z, 0-9 and "-", not starting or ending with "-"');
  }
  if (/^\d+$/.test(labels[labels.length - 1] as string)) {
    return fail('numeric-tld', 'the last label cannot be all digits');
  }
  return ok(ascii);
}
