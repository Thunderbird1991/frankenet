import { err, ok, type Result } from '../types';
import { normalizeAsn, type NormalizedAsn } from './asn';
import { parseCidr, type ParsedCidr } from './cidr';
import { normalizeDomain } from './domain';

export type Target =
  | { readonly kind: 'asn'; readonly asn: NormalizedAsn }
  | { readonly kind: 'ipv4-prefix'; readonly cidr: ParsedCidr }
  | { readonly kind: 'ipv6-prefix'; readonly cidr: ParsedCidr }
  | { readonly kind: 'domain'; readonly domain: string };

export interface TargetProblem {
  readonly code: 'unrecognized';
  readonly message: string;
}

/** Order matters: `13335` is an ASN and `1.2.3.4` is an IPv4 host prefix, not a domain. Never throws. */
export function classifyTarget(input: string): Result<Target, TargetProblem> {
  const asn = normalizeAsn(input);
  if (asn.ok) return ok({ kind: 'asn', asn: asn.value });

  const cidr = parseCidr(input);
  if (cidr.ok) {
    return ok({ kind: cidr.value.family === 4 ? 'ipv4-prefix' : 'ipv6-prefix', cidr: cidr.value });
  }

  const domain = normalizeDomain(input);
  if (domain.ok) return ok({ kind: 'domain', domain: domain.value });

  return err({ code: 'unrecognized', message: 'not an ASN, an IP prefix or a domain name' });
}
