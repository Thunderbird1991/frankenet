import { describe, expect, it } from 'vitest';
import { isGloballyRoutable } from '../ip';

// [range, first address, last address, just below, just above]. null means no public neighbour on that side.
const CASES: ReadonlyArray<readonly [string, string, string, string | null, string | null]> = [
  ['0.0.0.0/8', '0.0.0.0', '0.255.255.255', null, '1.0.0.0'],
  ['10.0.0.0/8', '10.0.0.0', '10.255.255.255', '9.255.255.255', '11.0.0.0'],
  ['100.64.0.0/10', '100.64.0.0', '100.127.255.255', '100.63.255.255', '100.128.0.0'],
  ['127.0.0.0/8', '127.0.0.0', '127.255.255.255', '126.255.255.255', '128.0.0.0'],
  ['169.254.0.0/16', '169.254.0.0', '169.254.255.255', '169.253.255.255', '169.255.0.0'],
  ['172.16.0.0/12', '172.16.0.0', '172.31.255.255', '172.15.255.255', '172.32.0.0'],
  ['192.0.0.0/24', '192.0.0.0', '192.0.0.255', '191.255.255.255', '192.0.1.0'],
  ['192.0.2.0/24', '192.0.2.0', '192.0.2.255', '192.0.1.255', '192.0.3.0'],
  ['192.168.0.0/16', '192.168.0.0', '192.168.255.255', '192.167.255.255', '192.169.0.0'],
  ['198.18.0.0/15', '198.18.0.0', '198.19.255.255', '198.17.255.255', '198.20.0.0'],
  ['198.51.100.0/24', '198.51.100.0', '198.51.100.255', '198.51.99.255', '198.51.101.0'],
  ['203.0.113.0/24', '203.0.113.0', '203.0.113.255', '203.0.112.255', '203.0.114.0'],
  ['224.0.0.0/4', '224.0.0.0', '239.255.255.255', '223.255.255.255', null],
  ['240.0.0.0/4', '240.0.0.0', '255.255.255.255', null, null],
  ['::/128', '::', '::', null, '::2'],
  ['::1/128', '::1', '::1', '::2', '::2'],
  ['fc00::/7', 'fc00::', 'fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fbff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fe00::'],
  ['fe80::/10', 'fe80::', 'febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fe7f:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'fec0::'],
  ['ff00::/8', 'ff00::', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', null],
  ['2001:db8::/32', '2001:db8::', '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', '2001:db7:ffff:ffff:ffff:ffff:ffff:ffff', '2001:db9::'],
];

describe('isGloballyRoutable', () => {
  describe.each(CASES)('%s', (range, first, last, below, above) => {
    it('first and last addresses are not routable', () => {
      expect(isGloballyRoutable(first)).toBe(false);
      expect(isGloballyRoutable(last)).toBe(false);
    });
    it('addresses just outside the range are routable', () => {
      for (const outside of [below, above]) {
        if (outside !== null) expect(isGloballyRoutable(outside), outside).toBe(true);
      }
    });
  });

  it('checks IPv4-mapped addresses against the IPv4 list', () => {
    for (const ip of ['::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:192.168.1.1', '::ffff:0.0.0.0']) {
      expect(isGloballyRoutable(ip), ip).toBe(false);
    }
    for (const ip of ['::ffff:8.8.8.8', '::ffff:1.1.1.1']) {
      expect(isGloballyRoutable(ip), ip).toBe(true);
    }
  });

  it('rejects the discard-only and RFC 9637 documentation ranges', () => {
    for (const ip of ['100::', '100::ffff:ffff:ffff:ffff', '3fff::', '3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff']) {
      expect(isGloballyRoutable(ip), ip).toBe(false);
    }
    for (const ip of ['100:0:0:1::', '4000::', '3ffe::']) {
      expect(isGloballyRoutable(ip), ip).toBe(true);
    }
  });

  it('treats ordinary public addresses as routable', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '154.54.164.233', '2606:4700:4700::1111', '2001:4860:4860::8888']) {
      expect(isGloballyRoutable(ip)).toBe(true);
    }
  });

  it('returns false for text that is not a bare address', () => {
    for (const text of ['', 'example.com', '1.1.1.0/24', '1.2.3', 'fe80::1%eth0']) {
      expect(isGloballyRoutable(text)).toBe(false);
    }
  });
});
