import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCidr } from '../../adapters';
import { expandsAnnouncedPrefixes, routeInput } from '../route';

function planOf(input: string) {
  const d = routeInput(input);
  if (d.kind !== 'plan') throw new Error(`expected a plan for ${input}, got ${d.kind}`);
  return d.plan;
}

// Feature: possessed-mode, Property 1: Classification and routing pick the right path
describe('Property 1: classification and routing', () => {
  it.each(['13335', 'as13335', 'AS13335', 'As13335', '  AS13335  '])('ASN spelling %j routes asn-direct as AS13335', (s) => {
    const plan = planOf(s);
    expect(plan.path).toBe('asn-direct');
    expect(plan.display).toBe('AS13335');
    expect(plan.target.kind).toBe('asn');
  });

  it('every spelling of any ASN selects asn-direct with the same display', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4_294_967_295 }), (n) => {
        const shown = ['', 'as', 'AS', 'As', 'aS'].map((p) => planOf(`${p}${n}`).display);
        return shown.every((d) => d === `AS${n}`);
      }),
      { numRuns: 100 },
    );
  });

  it('an IPv4 prefix selects prefix-validate with the canonical prefix', () => {
    const plan = planOf('1.1.1.0/24');
    expect(plan.path).toBe('prefix-validate');
    expect(plan.canonical).toBe('1.1.1.0/24');
    expect(plan.bareIp).toBe(false);
  });

  it('an IPv6 prefix selects prefix-validate and shows the canonical form', () => {
    const plan = planOf('2606:4700:0000:0000:0000:0000:0000:0000/32');
    expect(plan.path).toBe('prefix-validate');
    expect(plan.display).toBe('2606:4700::/32');
  });

  it('a bare IP selects ip-covering and is shown without a length', () => {
    const plan = planOf('1.1.1.1');
    expect(plan.path).toBe('ip-covering');
    expect(plan.bareIp).toBe(true);
    expect(plan.display).toBe('1.1.1.1');
    expect(plan.canonical).toBe('1.1.1.1/32');
  });

  it('only an ASN expands into announced prefixes; the RIPE beacon prefix, a bare IP and a domain do not', () => {
    expect(expandsAnnouncedPrefixes(planOf('AS13335'))).toBe(true);
    expect(expandsAnnouncedPrefixes(planOf('93.175.147.0/24'))).toBe(false);
    expect(planOf('93.175.147.0/24').path).toBe('prefix-validate');
    expect(expandsAnnouncedPrefixes(planOf('1.1.1.1'))).toBe(false);
    expect(expandsAnnouncedPrefixes(planOf('example.com'))).toBe(false);
  });

  it('a domain selects domain-resolve with the normalized domain', () => {
    const plan = planOf('  Example.COM ');
    expect(plan.path).toBe('domain-resolve');
    expect(plan.canonical).toBe('example.com');
  });

  it.each(['', '   ', 'not a thing', 'localhost', 'AS0', 'as99999999999'])('unrecognized %j selects no path', (s) => {
    expect(routeInput(s).kind).toBe('bad-input');
  });

  it.each(['10.0.0.0/8', '192.168.1.1', '127.0.0.1', 'fe80::1', '192.0.2.0/24', '2001:db8::/32'])(
    'non-routable %j selects no path and is special-use',
    (s) => {
      expect(routeInput(s).kind).toBe('special-use');
    },
  );

  it('any public IPv4 prefix selects prefix-validate and displays its canonical form', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 11, max: 99 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 8, max: 32 }),
        (a, b, c, d, len) => {
          const input = `${a}.${b}.${c}.${d}/${len}`;
          const parsed = parseCidr(input);
          if (!parsed.ok) return false;
          const plan = planOf(input);
          return plan.path === 'prefix-validate' && plan.display === parsed.value.canonical;
        },
      ),
      { numRuns: 100 },
    );
  });

  it('any public IPv6 prefix selects prefix-validate and displays its canonical form', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffff }), fc.integer({ min: 0, max: 0xffff }), fc.integer({ min: 16, max: 64 }), (x, y, len) => {
        const input = `2606:${x.toString(16).toUpperCase()}:${y.toString(16)}::/${len}`;
        const parsed = parseCidr(input);
        if (!parsed.ok) return false;
        const plan = planOf(input);
        return plan.path === 'prefix-validate' && plan.display === parsed.value.canonical;
      }),
      { numRuns: 100 },
    );
  });
});
