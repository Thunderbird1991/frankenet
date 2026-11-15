import { err, ok, type Result } from '../types';

export interface ParsedCidr {
  readonly family: 4 | 6;
  readonly address: bigint; // address with host bits as supplied
  readonly network: bigint; // address with host bits cleared
  readonly length: number;
  readonly canonical: string; // network address / length, RFC 5952 for IPv6
  readonly hostBitsSet: boolean;
  readonly implicitHost: boolean; // input had no '/len'
}

export interface CidrProblem {
  readonly code: 'empty' | 'format' | 'octet' | 'length';
  readonly message: string;
}

const IPV4_OCTET = /^(0|[1-9]\d{0,2})$/;
const PREFIX_LENGTH = /^(0|[1-9]\d{0,2})$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

function fail(code: CidrProblem['code'], message: string): { ok: false; error: CidrProblem } {
  return err({ code, message });
}

function parseIpv4(text: string): Result<bigint, CidrProblem> {
  const parts = text.split('.');
  if (parts.length !== 4) return fail('format', 'IPv4 needs four dotted octets');
  let value = 0n;
  for (const part of parts) {
    if (!IPV4_OCTET.test(part)) {
      return fail('octet', 'IPv4 octets are decimal with no leading zeros');
    }
    const n = Number(part);
    if (n > 255) return fail('octet', 'IPv4 octet above 255');
    value = (value << 8n) | BigInt(n);
  }
  return ok(value);
}

function groupsToValue(groups: readonly string[]): bigint {
  let value = 0n;
  for (const g of groups) value = (value << 16n) | BigInt(parseInt(g, 16));
  return value;
}

function parseIpv6(text: string): Result<bigint, CidrProblem> {
  if (text.includes('%')) return fail('format', 'IPv6 zone identifiers are not accepted');
  const halves = text.split('::');
  if (halves.length > 2) return fail('format', 'IPv6 allows only one ::');

  const hasGap = halves.length === 2;
  const head = halves[0] === '' ? [] : (halves[0] as string).split(':');
  const tail = !hasGap || halves[1] === '' ? [] : (halves[1] as string).split(':');

  // Embedded IPv4 is only allowed as the very last group of the address.
  const last = hasGap ? tail : head;
  const lastGroup = last[last.length - 1];
  if (lastGroup !== undefined && lastGroup.includes('.')) {
    const v4 = parseIpv4(lastGroup);
    if (!v4.ok) return v4;
    last.splice(
      last.length - 1,
      1,
      ((v4.value >> 16n) & 0xffffn).toString(16),
      (v4.value & 0xffffn).toString(16),
    );
  }

  const count = head.length + tail.length;
  for (const g of [...head, ...tail]) {
    if (!HEX_GROUP.test(g)) return fail('format', 'IPv6 groups are 1 to 4 hex digits');
  }
  if (hasGap) {
    if (count > 7) return fail('format', 'too many IPv6 groups beside ::');
  } else if (count !== 8) {
    return fail('format', 'IPv6 needs 8 groups');
  }

  const zeroGroups = hasGap ? 8 - count : 0;
  return ok((groupsToValue(head) << BigInt(16 * (zeroGroups + tail.length))) | groupsToValue(tail));
}

function formatIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((shift) => String((value >> shift) & 0xffn)).join('.');
}

/** RFC 5952 section 4 plus the section 5 rule for IPv4-mapped addresses (`::ffff:0:0/96`), which
 *  print with a dotted tail (`::ffff:192.0.2.1`). Every other address is pure hex, including
 *  IPv4-compatible `::1.2.3.4`, which prints as `::102:304`.
 *  RFC 5952 section 4: lowercase, no leading zeros, longest zero run (>= 2 groups, first on a tie) as `::`. */
function formatIpv6(value: bigint): string {
  if (value >> 32n === 0xffffn) return `::ffff:${formatIpv4(value & 0xffff_ffffn)}`;
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));

  let bestStart = -1;
  let bestLen = 0;
  let i = 0;
  while (i < 8) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }

  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLen).join(':')}`;
}

function maskFor(family: 4 | 6, length: number): bigint {
  const bits = family === 4 ? 32 : 128;
  const full = (1n << BigInt(bits)) - 1n;
  const host = BigInt(bits - length);
  return (full >> host) << host;
}

export function formatCidr(p: { family: 4 | 6; network: bigint; length: number }): string {
  const address = p.family === 4 ? formatIpv4(p.network) : formatIpv6(p.network);
  return `${address}/${p.length}`;
}

/** Parses an IPv4 or IPv6 prefix or bare address. Never throws. */
export function parseCidr(input: string): Result<ParsedCidr, CidrProblem> {
  if (typeof input !== 'string') return fail('format', 'input must be a string');
  const text = input.trim();
  if (text === '') return fail('empty', 'prefix is empty');

  const slash = text.indexOf('/');
  const addressText = slash === -1 ? text : text.slice(0, slash);
  const lengthText = slash === -1 ? null : text.slice(slash + 1);

  const family: 4 | 6 = addressText.includes(':') ? 6 : 4;
  const parsed = family === 6 ? parseIpv6(addressText) : parseIpv4(addressText);
  if (!parsed.ok) return parsed;

  const maxLength = family === 4 ? 32 : 128;
  let length = maxLength;
  if (lengthText !== null) {
    if (!PREFIX_LENGTH.test(lengthText)) return fail('length', 'prefix length must be a plain number');
    length = Number(lengthText);
    if (length > maxLength) return fail('length', `IPv${family} prefix length is at most ${maxLength}`);
  }

  const address = parsed.value;
  const network = address & maskFor(family, length);
  return ok({
    family,
    address,
    network,
    length,
    canonical: formatCidr({ family, network, length }),
    hostBitsSet: address !== network,
    implicitHost: lengthText === null,
  });
}
