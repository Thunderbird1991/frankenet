import { describe, expect, it } from 'vitest';
import { parseCidr } from '../cidr';

describe('parseCidr IPv4', () => {
  it('parses a clean prefix', () => {
    const r = parseCidr('1.1.1.0/24');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      family: 4,
      length: 24,
      canonical: '1.1.1.0/24',
      hostBitsSet: false,
      implicitHost: false,
      address: 0x01010100n,
      network: 0x01010100n,
    });
  });

  it('reports host bits and canonicalizes', () => {
    const r = parseCidr('1.1.1.1/24');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.hostBitsSet).toBe(true);
    expect(r.value.canonical).toBe('1.1.1.0/24');
    expect(r.value.address).toBe(0x01010101n);
    expect(r.value.network).toBe(0x01010100n);
  });

  it('treats a bare address as /32', () => {
    const r = parseCidr('1.1.1.1');
    expect(r.ok && r.value).toMatchObject({ length: 32, implicitHost: true, hostBitsSet: false, canonical: '1.1.1.1/32' });
  });

  it('parses the default route', () => {
    const r = parseCidr('0.0.0.0/0');
    expect(r.ok && r.value).toMatchObject({ length: 0, canonical: '0.0.0.0/0', network: 0n });
  });

  it('clears all bits for /0 with a non-zero address', () => {
    const r = parseCidr('255.255.255.255/0');
    expect(r.ok && r.value.canonical).toBe('0.0.0.0/0');
  });

  it.each([
    ['01.1.1.0/24', 'octet'],
    ['1.1.256.0/24', 'octet'],
    ['1.1.1.0/33', 'length'],
    ['1.1.1.0/-1', 'length'],
    ['1.1.1.0/ 24', 'length'],
    ['1.1.1.0/', 'length'],
    ['1.1.1.0/2.5', 'length'],
    ['1.1.1/24', 'format'],
    ['1.1.1.1.1', 'format'],
    ['', 'empty'],
  ])('rejects %j (%s)', (input, code) => {
    const r = parseCidr(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe(code);
  });
});
