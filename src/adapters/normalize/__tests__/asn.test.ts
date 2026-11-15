import { describe, expect, it } from 'vitest';
import { normalizeAsn } from '../asn';

describe('normalizeAsn', () => {
  it.each(['13335', 'as13335', 'AS13335', 'As13335', '  AS13335 \n', 'AS0013335', '0013335'])(
    'accepts %j',
    (input) => {
      const r = normalizeAsn(input);
      expect(r).toEqual({ ok: true, value: { asn: 13335, display: 'AS13335', digits: '13335' } });
    },
  );

  it('accepts the largest 32-bit ASN', () => {
    const r = normalizeAsn('4294967295');
    expect(r.ok && r.value.asn).toBe(4294967295);
  });

  it.each([
    ['0', 'zero'],
    ['AS0', 'zero'],
    ['AS', 'format'],
    ['4294967296', 'out-of-range'],
    ['1.10', 'format'],
    ['AS 13335', 'format'],
    ['13335x', 'format'],
    ['', 'empty'],
    ['   ', 'empty'],
  ])('rejects %j with %s', (input, code) => {
    const r = normalizeAsn(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe(code);
  });

  it('is idempotent on display, digits and String(asn)', () => {
    const r = normalizeAsn('as0013335');
    if (!r.ok) throw new Error('expected ok');
    for (const form of [r.value.display, r.value.digits, String(r.value.asn)]) {
      expect(normalizeAsn(form)).toEqual(r);
    }
  });
});
