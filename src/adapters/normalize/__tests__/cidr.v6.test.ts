import { describe, expect, it } from 'vitest';
import { formatCidr, parseCidr } from '../cidr';

function canonical(input: string): string | null {
  const r = parseCidr(input);
  return r.ok ? r.value.canonical : null;
}

describe('parseCidr IPv6', () => {
  it.each([
    ['2606:4700::/32', '2606:4700::/32'],
    ['2001:db8::1/128', '2001:db8::1/128'],
    ['::/0', '::/0'],
    ['::1', '::1/128'],
    ['::ffff:192.0.2.1/128', '::ffff:192.0.2.1/128'], // RFC 5952 section 5 dotted form
    ['::ffff:c000:201/128', '::ffff:192.0.2.1/128'], // hex input, same address
    ['::FFFF:0.0.0.0/96', '::ffff:0.0.0.0/96'],
    ['::ffff:192.0.2.1/100', '::ffff:192.0.0.0/100'], // host bits cleared, still mapped
    ['::ffff:192.0.2.1/64', '::/64'], // network part leaves the mapped range
    ['::fffe:c000:201/128', '::fffe:c000:201/128'], // one bit off: not mapped
    ['::1:ffff:c000:201/128', '::1:ffff:c000:201/128'],
    ['2001:DB8:0:0:0:0:0:1/128', '2001:db8::1/128'],
    ['2001:0db8:0000:0000:0000:0000:0000:0001/64', '2001:db8::/64'],
    ['2001:db8:0:1:1:1:1:1/128', '2001:db8:0:1:1:1:1:1/128'],
    ['1:0:0:2:0:0:3:4/128', '1::2:0:0:3:4/128'], // tie: first run compressed
    ['1:0:0:2:0:0:0:4/128', '1:0:0:2::4/128'], // longer run wins
    ['1:2:3:4:5:6:1.2.3.4/128', '1:2:3:4:5:6:102:304/128'],
    ['::1.2.3.4/128', '::102:304/128'],
  ])('parses %j as %j', (input, expected) => {
    expect(canonical(input)).toBe(expected);
  });

  it('clears host bits and reports them', () => {
    const r = parseCidr('2001:db8::1/32');
    expect(r.ok && r.value).toMatchObject({ family: 6, hostBitsSet: true, canonical: '2001:db8::/32' });
  });

  it('marks a bare address as implicit /128', () => {
    const r = parseCidr('2001:db8::1');
    expect(r.ok && r.value).toMatchObject({ length: 128, implicitHost: true });
  });

  it.each([
    'fe80::1%eth0/64',
    'fe80::1%eth0',
    '1::2::3/64',
    '12345::/16',
    '2001:db8::/129',
    '1:2:3:4:5:6:7/64', // too few groups, no ::
    '1:2:3:4:5:6:7:8:9/64',
    '1:2:3:4:5:6:7::8/64', // :: must stand for at least one group
    ':::/0',
    '1:2:3:4:5:6:7:/64',
    ':1:2:3:4:5:6:7/64',
    '1.2.3.4::/64', // IPv4 tail only at the end
    '::1.2.3/64',
    '::01.2.3.4/64',
    'g::/16',
  ])('rejects %j', (input) => {
    expect(parseCidr(input).ok).toBe(false);
  });

  it('formats and re-parses', () => {
    const r = parseCidr('2001:db8:abcd::/48');
    if (!r.ok) throw new Error('expected ok');
    expect(formatCidr(r.value)).toBe('2001:db8:abcd::/48');
  });
});
