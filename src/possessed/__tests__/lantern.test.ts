import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCidr } from '../../adapters';
import { firstUsableHost, pickLanternPrefix } from '../lantern';
import { MESSAGES, noTraceableAddressFor } from '../strings';

function host(prefix: string): string {
  const p = parseCidr(prefix);
  if (!p.ok) throw new Error(`bad prefix ${prefix}`);
  return firstUsableHost(p.value).canonical;
}

// Feature: possessed-mode, Property 3: The Lantern_Address is the correct first usable host
describe('Property 3: Lantern_Address', () => {
  it.each([
    ['1.1.1.0/24', '1.1.1.1/32'],
    ['1.1.1.0/30', '1.1.1.1/32'],
    ['1.1.1.0/31', '1.1.1.0/32'],
    ['1.1.1.7/32', '1.1.1.7/32'],
    ['2606:4700::/48', '2606:4700::1/128'],
    ['2606:4700::/127', '2606:4700::1/128'],
    ['2606:4700::5/128', '2606:4700::5/128'],
  ])('%s gives %s', (prefix, expected) => {
    expect(host(prefix)).toBe(expected);
  });

  it('a non-routable first address gives address-not-routable with that prefix', () => {
    expect(pickLanternPrefix(['192.0.2.0/24', '1.1.1.0/24'])).toEqual({ kind: 'address-not-routable', prefix: '192.0.2.0/24' });
  });

  it('an empty list gives no-announced-prefixes and the two messages differ', () => {
    expect(pickLanternPrefix([])).toEqual({ kind: 'no-announced-prefixes' });
    expect(MESSAGES.noPrefixToTrace).not.toBe(noTraceableAddressFor('192.0.2.0/24'));
  });

  it('uses the first prefix of the list', () => {
    const pick = pickLanternPrefix(['1.1.1.0/24', '8.8.8.0/24']);
    expect(pick).toEqual({ kind: 'target', target: { address: '1.1.1.1', prefix: '1.1.1.0/24' } });
  });

  it('any IPv4 prefix: network + 1 except /31 and /32, always a /32 host route', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 0, max: 32 }), (n, len) => {
        const a = [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
        const p = parseCidr(`${a}/${len}`);
        if (!p.ok) return false;
        const h = firstUsableHost(p.value);
        const expected = len >= 31 ? p.value.network : p.value.network + 1n;
        return h.network === expected && h.length === 32 && h.family === 4;
      }),
      { numRuns: 100 },
    );
  });

  it('any IPv6 prefix: network + 1 except /128, always a /128 host route', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: (1n << 128n) - 2n }), fc.integer({ min: 0, max: 128 }), (n, len) => {
        const groups = Array.from({ length: 8 }, (_, i) => Number((n >> BigInt((7 - i) * 16)) & 0xffffn).toString(16));
        const p = parseCidr(`${groups.join(':')}/${len}`);
        if (!p.ok) return false;
        const h = firstUsableHost(p.value);
        const expected = len === 128 ? p.value.network : p.value.network + 1n;
        return h.network === expected && h.length === 128 && h.family === 6;
      }),
      { numRuns: 100 },
    );
  });

  it('any ordered list: the pick comes from the first prefix', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 11, max: 99 }), { minLength: 1, maxLength: 10 }), (firsts) => {
        const list = firsts.map((a) => `${a}.0.0.0/16`);
        const pick = pickLanternPrefix(list);
        return pick.kind === 'target' && pick.target.prefix === list[0] && pick.target.address === `${firsts[0] as number}.0.0.1`;
      }),
      { numRuns: 100 },
    );
  });
});
