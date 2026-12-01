// ROV templates. Route Origin Validation is done by a router. It does not create a ROA.
// Nothing here comes from user input.
//
// Sources:
//  - MikroTik RouterOS v7: the official MikroTik RPKI manual.
//  - Cisco IOS XR: `rpki server`, `route-policy` with `validation-state is invalid`, `drop`, from the
//    Cisco IOS XR BGP documentation. The comment inside the template says what depends on the release.
// ASN 64500 is a documentation ASN (RFC 5398). 192.0.2.10 and 203.0.113.1 are documentation addresses
// (RFC 5737). They are examples, not real values; the user replaces them.

import { SCROLL_TEXT } from './strings';

export const TEMPLATE_LABEL = SCROLL_TEXT.templateLabel;

export interface RovTemplate {
  readonly vendor: 'cisco-iosxr' | 'mikrotik-routeros-v7';
  readonly title: string;
  readonly label: string;
  readonly text: string;
}

const CISCO_LINES = [
  `! ${TEMPLATE_LABEL}`,
  '! Cisco IOS XR. Route Origin Validation: the router checks routes against ROAs from an RPKI cache.',
  '! It does not create a ROA. ROAs are created at the RIR portal by the prefix holder.',
  '! AS64500 is a documentation ASN (RFC 5398). 192.0.2.10 and 203.0.113.1 are documentation addresses (RFC 5737).',
  '! Replace them with your own ASN, RPKI cache and neighbor.',
  '! Whether origin validation needs enabling under the address family depends on the platform and release. Check your platform\'s documentation.',
  'route-policy RPKI-DROP-INVALID',
  '  if validation-state is invalid then',
  '    drop',
  '  endif',
  '  pass',
  'end-policy',
  '!',
  'router bgp 64500',
  ' rpki server 192.0.2.10',
  '  transport tcp port 3323',
  '  refresh-time 600',
  ' !',
  ' neighbor 203.0.113.1',
  '  ! remote-as must match the real peer\'s ASN. Add the remote-as line if this neighbor does not exist yet.',
  '  address-family ipv4 unicast',
  '   route-policy RPKI-DROP-INVALID in',
] as const;

const MIKROTIK_LINES = [
  `# ${TEMPLATE_LABEL}`,
  '# MikroTik RouterOS v7. Route Origin Validation: the router checks routes against ROAs from an RPKI cache.',
  '# It does not create a ROA. ROAs are created at the RIR portal by the prefix holder.',
  '# 192.0.2.10 is a documentation address (RFC 5737). Replace it with your own validator.',
  '# Port 3323 is common, the RouterOS default is 323. Use your validator\'s port.',
  '# Routes are "unverified" while no validator session is synced.',
  '# PEER-NAME is the name of your BGP connection. Replace it with your own.',
  '# refresh-interval is in seconds. 20 is the MikroTik manual\'s example; your validator may advertise its own intervals.',
  '/routing/rpki',
  'add group=rpki-validators address=192.0.2.10 port=3323 refresh-interval=20',
  '/routing/filter/rule',
  '# The MikroTik manual says the default action of the routing filter chain is reject, so the final accept is required.',
  'add chain=bgp_in rule="rpki-verify rpki-validators"',
  'add chain=bgp_in rule="if (rpki invalid) { reject } else { accept }"',
  '/routing/bgp/connection',
  'set [find name=PEER-NAME] input.filter=bgp_in',
] as const;

export const ROV_TEMPLATES: readonly RovTemplate[] = Object.freeze([
  {
    vendor: 'cisco-iosxr',
    title: SCROLL_TEXT.ciscoTitle,
    label: TEMPLATE_LABEL,
    text: CISCO_LINES.join('\n'),
  },
  {
    vendor: 'mikrotik-routeros-v7',
    title: SCROLL_TEXT.mikrotikTitle,
    label: TEMPLATE_LABEL,
    text: MIKROTIK_LINES.join('\n'),
  },
]);
