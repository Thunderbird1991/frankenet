// Input to Route_Path. Pure. Uses classifyTarget and isGloballyRoutable, no other parser.

import { classifyTarget, isGloballyRoutable } from '../adapters';
import type { Target } from '../adapters';

/**
 * - `asn-direct`: the only path that lists an ASN's announced prefixes (capped).
 * - `prefix-validate`: a typed prefix. Validate exactly that prefix, once per origin ASN that announces it.
 *   Origins come from `prefixOrigins`. No announced-prefixes call.
 * - `ip-covering`: a bare IP. Validate its covering announced prefix (network-info) with its origin(s).
 * - `domain-resolve`: DoH, then every resolved IP follows the `ip-covering` rule.
 */
export type RoutePath = 'asn-direct' | 'prefix-validate' | 'ip-covering' | 'domain-resolve';

export interface RoutePlan {
  readonly path: RoutePath;
  readonly target: Target;
  /** Normalized value shown to the player and used in the deep link: AS13335, a canonical prefix, a bare IP or a domain. */
  readonly display: string;
  /** Normalized value passed to the ports: canonical prefix (host route for a bare IP), or the domain. Empty for an ASN. */
  readonly canonical: string;
  /** True for a bare IP address (a host route typed without a length). */
  readonly bareIp: boolean;
}

export type RouteDecision =
  | { readonly kind: 'plan'; readonly plan: RoutePlan }
  | { readonly kind: 'bad-input' }
  | { readonly kind: 'special-use' };

/** Address part of a canonical prefix, without the length. */
function addressOf(canonical: string): string {
  const i = canonical.lastIndexOf('/');
  return i === -1 ? canonical : canonical.slice(0, i);
}

/** True only for the path that expands an ASN into its announced prefixes. */
export function expandsAnnouncedPrefixes(plan: RoutePlan): boolean {
  return plan.path === 'asn-direct';
}

/** Pure. Picks the path from a Target. A non-routable prefix or address selects no path. */
export function buildRoute(target: Target): RouteDecision {
  switch (target.kind) {
    case 'asn':
      return {
        kind: 'plan',
        plan: { path: 'asn-direct', target, display: target.asn.display, canonical: '', bareIp: false },
      };
    case 'ipv4-prefix':
    case 'ipv6-prefix': {
      const canonical = target.cidr.canonical;
      const address = addressOf(canonical);
      if (!isGloballyRoutable(address)) return { kind: 'special-use' };
      const bareIp = target.cidr.implicitHost;
      return {
        kind: 'plan',
        plan: {
          path: bareIp ? 'ip-covering' : 'prefix-validate',
          target,
          display: bareIp ? address : canonical,
          canonical,
          bareIp,
        },
      };
    }
    case 'domain':
      return {
        kind: 'plan',
        plan: { path: 'domain-resolve', target, display: target.domain, canonical: target.domain, bareIp: false },
      };
  }
}

/** Trim, classify and route one typed input. Never throws. */
export function routeInput(raw: string): RouteDecision {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const target = classifyTarget(text);
  if (!target.ok) return { kind: 'bad-input' };
  return buildRoute(target.value);
}
