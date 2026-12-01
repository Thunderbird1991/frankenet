// Lantern_Address: the single address a traceroute probes for an ASN or prefix Target. Pure.

import { formatCidr, isGloballyRoutable, parseCidr } from '../adapters';
import type { ParsedCidr } from '../adapters';

/**
 * First usable host address of a prefix: network address + 1, except IPv4 /31 and /32 and IPv6 /128,
 * which use the network address itself. The result is a host route (maximum length for its family).
 */
export function firstUsableHost(cidr: ParsedCidr): ParsedCidr {
  const max = cidr.family === 4 ? 32 : 128;
  const keepNetwork = cidr.family === 4 ? cidr.length >= 31 : cidr.length === 128;
  const host = keepNetwork ? cidr.network : cidr.network + 1n;
  return {
    family: cidr.family,
    address: host,
    network: host,
    length: max,
    canonical: formatCidr({ family: cidr.family, network: host, length: max }),
    hostBitsSet: false,
    implicitHost: false,
  };
}

export interface LanternTarget {
  /** Canonical host address, no '/len'. */
  readonly address: string;
  /** The announced prefix it was derived from, canonical. */
  readonly prefix: string;
}

export type LanternNoTarget =
  | { readonly kind: 'no-announced-prefixes' }
  | { readonly kind: 'address-not-routable'; readonly prefix: string };

export type LanternPick = { readonly kind: 'target'; readonly target: LanternTarget } | LanternNoTarget;

/** The address part of a host-route canonical string. */
function bareAddress(hostCanonical: string): string {
  const i = hostCanonical.lastIndexOf('/');
  return i === -1 ? hostCanonical : hostCanonical.slice(0, i);
}

/**
 * Uses the first prefix of the list whatever its Seal_State. Empty list gives 'no-announced-prefixes'.
 * A first usable host that is not globally routable (or a first entry that does not parse) gives
 * 'address-not-routable' with that prefix. Never throws.
 */
export function pickLanternPrefix(cappedPrefixes: readonly string[]): LanternPick {
  const first = cappedPrefixes[0];
  if (first === undefined) return { kind: 'no-announced-prefixes' };
  const parsed = parseCidr(first);
  if (!parsed.ok) return { kind: 'address-not-routable', prefix: first };
  const host = firstUsableHost(parsed.value);
  const address = bareAddress(host.canonical);
  if (!isGloballyRoutable(address)) return { kind: 'address-not-routable', prefix: parsed.value.canonical };
  return { kind: 'target', target: { address, prefix: parsed.value.canonical } };
}
