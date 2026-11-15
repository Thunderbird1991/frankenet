import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { normalizeDomain } from '../domain';
import { classifyTarget } from '../target';

describe('normalizeDomain', () => {
  it.each([
    ['https://Example.COM:8443/path?x#y', 'example.com'],
    ['  Example.com.  ', 'example.com'],
    ['http://example.com', 'example.com'],
    ['example.com/a/b', 'example.com'],
    ['example.com:8080', 'example.com'],
    ['bücher.de', 'xn--bcher-kva.de'],
    ['one.one.one.one', 'one.one.one.one'],
  ])('%j gives %j', (input, expected) => {
    expect(normalizeDomain(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['localhost', 'too-few-labels'],
    ['a..b', 'label'],
    ['-a.com', 'label'],
    ['a-.com', 'label'],
    [`${'a'.repeat(64)}.com`, 'label'],
    [`${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(10)}.com`, 'length'],
    ['example.123', 'numeric-tld'],
    ['example.com..', 'label'],
    ['exa_mple.com', 'label'],
    ['user@example.com', 'format'],
    ['', 'empty'],
    ['https://', 'empty'],
    ['exa mple.com', 'format'],
  ])('rejects %j (%s)', (input, code) => {
    const r = normalizeDomain(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe(code);
  });

  it('accepts a 63-character label and a 253-character name', () => {
    expect(normalizeDomain(`${'a'.repeat(63)}.com`).ok).toBe(true);
    const name = [`${'a'.repeat(63)}`, `${'b'.repeat(63)}`, `${'c'.repeat(63)}`, 'd'.repeat(61)].join('.');
    expect(name.length).toBe(253);
    expect(normalizeDomain(name).ok).toBe(true);
    expect(normalizeDomain(`${name}e`).ok).toBe(false); // 254
  });
});

describe('classifyTarget', () => {
  it('classifies 13335 as an ASN', () => {
    const r = classifyTarget('13335');
    expect(r.ok && r.value.kind).toBe('asn');
  });

  it('classifies 1.2.3.4 as an IPv4 host prefix, not a domain', () => {
    const r = classifyTarget('1.2.3.4');
    expect(r.ok && r.value.kind).toBe('ipv4-prefix');
    if (r.ok && r.value.kind === 'ipv4-prefix') {
      expect(r.value.cidr.length).toBe(32);
      expect(r.value.cidr.implicitHost).toBe(true);
    }
  });

  it('classifies prefixes, domains and ASN forms', () => {
    expect(classifyTarget('1.1.1.0/24')).toMatchObject({ ok: true, value: { kind: 'ipv4-prefix' } });
    expect(classifyTarget('2606:4700::/32')).toMatchObject({ ok: true, value: { kind: 'ipv6-prefix' } });
    expect(classifyTarget('as13335')).toMatchObject({ ok: true, value: { kind: 'asn' } });
    expect(classifyTarget('https://Example.com/x')).toMatchObject({
      ok: true,
      value: { kind: 'domain', domain: 'example.com' },
    });
  });

  it('rejects text that is none of them', () => {
    expect(classifyTarget('localhost').ok).toBe(false);
    expect(classifyTarget('').ok).toBe(false);
  });

  it('returns a result for arbitrary strings and never throws', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' })), (s) => {
        const r = classifyTarget(s);
        expect(typeof r.ok).toBe('boolean');
        expect(typeof normalizeDomain(s).ok).toBe('boolean');
      }),
      { numRuns: 200 },
    );
  });
});
