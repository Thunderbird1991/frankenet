import { parseCidr } from './cidr';

// IANA special-purpose ranges that matter for deciding whether to look up an ASN.
// Anything not listed is treated as routable (a wasted lookup is cheaper than a hidden ASN).
const NON_ROUTABLE_V4 = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
] as const;

// Deliberately not listed: 2001::/23 (IETF protocol assignments, contains globally reachable
// anycast blocks) and 5f00::/16 (SRv6 SIDs). Unlisted means routable, so a lookup is wasted at worst.
// IPv4-mapped addresses (::ffff:0:0/96) are unwrapped and checked against the IPv4 list instead.
const NON_ROUTABLE_V6 = [
  '::/128',
  '::1/128',
  '100::/64', // discard-only, RFC 6666
  'fc00::/7',
  'fe80::/10',
  'ff00::/8',
  '2001:db8::/32',
  '3fff::/20', // documentation, RFC 9637
] as const;

interface Range {
  readonly family: 4 | 6;
  readonly network: bigint;
  readonly mask: bigint;
}

function toRange(cidr: string): Range {
  const p = parseCidr(cidr);
  if (!p.ok) throw new Error(`bad built-in range ${cidr}`);
  const bits = p.value.family === 4 ? 32 : 128;
  const host = BigInt(bits - p.value.length);
  const mask = (((1n << BigInt(bits)) - 1n) >> host) << host;
  return { family: p.value.family, network: p.value.network, mask };
}

const RANGES: readonly Range[] = [...NON_ROUTABLE_V4, ...NON_ROUTABLE_V6].map(toRange);

/**
 * True when `ip` is a bare IPv4 or IPv6 address outside the special-purpose ranges above.
 * Text that is not a bare address (including anything with a `/len`) returns false. Never throws.
 */
export function isGloballyRoutable(ip: string): boolean {
  const p = parseCidr(ip);
  if (!p.ok || !p.value.implicitHost) return false;
  let { family, address } = p.value;
  if (family === 6 && address >> 32n === 0xffffn) {
    family = 4;
    address &= 0xffff_ffffn;
  }
  return !RANGES.some((r) => r.family === family && (address & r.mask) === r.network);
}
