// Wires the real InspectPort of Possessed Mode to the data-layer adapters. All network calls stay in src/adapters/.

import {
  formatCidr,
  getAnnouncedPrefixes,
  getDomainAddresses,
  getPrefixOrigins,
  getRir,
  getRpkiValidation,
  getSignals,
  getTraceroute,
  lookupAsnForIp,
  parseCidr,
} from '../adapters';
import type { TelemetryResult } from '../adapters';
import { POSSESSED_CONFIG } from '../possessed/config';
import type { InspectPort } from '../possessed/deps';

const USER = { initiator: 'user' } as const;

function invalid(message: string): TelemetryResult<never> {
  return { ok: false, error: { kind: 'invalid-input', message }, attempts: [] };
}

/** The address RIPEstat network-info is asked about: a bare IP as given, or the network address of a prefix. */
function lookupAddress(prefixOrIp: string): string | null {
  const p = parseCidr(prefixOrIp);
  if (!p.ok) return null;
  const max = p.value.family === 4 ? 32 : 128;
  return formatCidr({ family: p.value.family, network: p.value.network, length: max }).replace(/\/(32|128)$/, '');
}

export function buildInspectPort(): InspectPort {
  return {
    resolveDomain: (domain, signal) => getDomainAddresses(domain, { ...USER, signal }),
    originOf: async (prefixOrIp, signal) => {
      const address = lookupAddress(prefixOrIp);
      if (address === null) return invalid('not an address or prefix');
      return lookupAsnForIp(address, { ...USER, signal });
    },
    prefixOrigins: (prefix, signal) => getPrefixOrigins(prefix, { ...USER, signal }),
    announcedPrefixes: (asn, signal) => getAnnouncedPrefixes(asn, { ...USER, signal }),
    validate: (pair, signal) => getRpkiValidation({ asn: pair.asn, prefix: pair.prefix }, { ...USER, signal }),
    registry: (prefix, signal) => getRir(prefix, { ...USER, signal }),
    signals: async (asn, win, signal) => {
      const window = { ...USER, signal, fromSeconds: win.fromS, untilSeconds: win.untilS };
      const base = { entityType: 'asn', entityCode: asn, maxPoints: POSSESSED_CONFIG.chart.maxPoints } as const;
      const [bgp, ping] = await Promise.all([
        getSignals({ ...base, datasource: 'bgp' }, window),
        getSignals({ ...base, datasource: 'ping-slash24' }, window),
      ]);
      return { bgp, ping };
    },
    traceroute: (address, region, signal) =>
      getTraceroute({ target: address, locations: [{ country: region }], limit: 1 }, { ...USER, signal }),
  };
}
