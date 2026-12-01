// Text of Possessed Mode. Typed constants, deterministic, no language model.
// A line with a missing token is not shown (fillLine returns null).

import type { SealRow } from './deps';

export const DOCTOR_LINES = Object.freeze({
  clean: 'Clean. Every route carries its seal. Whoever runs {asn} knows what they\'re doing.',
  unprotected:
    '{pct} percent of your routes carry no seal. Anyone could claim them, and many routers would believe it. Here is your scroll.',
  // The three Cursed lines, one per cause of the first Cursed row (requirement 9.3).
  'cursed-unauthorized-origin-asn':
    'Cursed. {prefix} is announced by {asn}, but its ROA names a different origin. Either the ROA is out of date, or someone else is announcing your space. Check it now.',
  'cursed-max-length-violation':
    'Cursed. {prefix} is more specific than its ROA allows (max length /{maxLength}). Raise the ROA max length or stop announcing the more specific route.',
  'cursed-unspecified':
    'Cursed. {prefix} is announced in a way its ROA does not allow; the cause was not reported. Check the ROA at your RIR.',
} as const);

export type DoctorLineId = keyof typeof DOCTOR_LINES;

export interface LineTokens {
  readonly asn?: string | null;
  readonly pct?: number | null;
  readonly prefix?: string | null;
  readonly maxLength?: number | null;
}

/** Fills {asn}, {pct}, {prefix} and {maxLength}. Returns null when a token the line needs has no value. */
export function fillLine(id: DoctorLineId, tokens: LineTokens): string | null {
  let text: string = DOCTOR_LINES[id];
  for (const name of ['asn', 'pct', 'prefix', 'maxLength'] as const) {
    const placeholder = `{${name}}`;
    if (!text.includes(placeholder)) continue;
    const v = tokens[name];
    if (v === undefined || v === null || v === '') return null;
    if (name === 'pct' && !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100)) return null;
    if (name === 'maxLength' && !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 128)) return null;
    if (name === 'asn' && !(typeof v === 'string' && /^AS\d+$/.test(v))) return null;
    text = text.split(placeholder).join(String(v));
  }
  return text;
}

/**
 * The cause-aware Cursed line for one row (the first Cursed row; the controller picks it).
 * {maxLength} is the largest maxLength among the row's own ROAs for the announcing origin. When the row
 * carries no such ROA, a max-length-violation line is not shown rather than inventing a number.
 */
export function cursedLine(row: SealRow): string | null {
  const prefix = row.pair.prefix;
  const asn = `AS${row.pair.asn}`;
  if (row.cause === 'unauthorized-origin-asn') return fillLine('cursed-unauthorized-origin-asn', { prefix, asn });
  if (row.cause === 'max-length-violation') {
    const lengths = (row.roas ?? []).filter((r) => r.origin === row.pair.asn).map((r) => r.maxLength);
    if (lengths.length === 0) return null;
    return fillLine('cursed-max-length-violation', { prefix, maxLength: Math.max(...lengths) });
  }
  return fillLine('cursed-unspecified', { prefix });
}

export const MESSAGES = Object.freeze({
  badInput: 'Not recognized. Type a domain such as example.com, a prefix such as 1.1.1.0/24, or an ASN such as AS13335.',
  specialUse: 'Private and special-use addresses are not announced on the internet, so there is nothing to inspect.',
  nothingAnnounced: 'Nothing is announced for this target now.',
  noOrigin: 'No origin ASN was found for this target.',
  noPrefixToTrace: 'No prefix is available to trace.',
  noTraceableAddress: 'No traceable address was found for {prefix}.',
  oneAddress: 'One address was probed. The result makes no claim about the rest of the prefix.',
  iodaNote: 'IODA shows signals. It does not say what caused a change.',
  iodaScale: 'Each panel is scaled between its own minimum and maximum, so a small change can look large.',
  iodaUnavailable: 'IODA unavailable',
  iodaGap: 'Shaded bands with a dashed edge mark times with no data. They are missing, not zero.',
  noData: 'no data',
  nothingToExorcise: 'Nothing needs exorcising.',
  causeNotReported: 'cause not reported, check the ROA at your RIR',
  copied: 'Copied',
  copyFailed: 'Copy failed, select the text and copy it by hand',
  noRegistry: 'no registry returned',
  registryPending: 'looking up the registry',
  registryFailed: 'registry lookup failed, no data',
  uncheckedSuffix: '{n} prefixes could not be checked and are not counted.',
  stationFailed: 'This station failed.',
} as const);

/** "AS13335, origin of covering prefix 1.1.1.0/24". Both values are normalized (canonical prefix, AS<number>). */
export function coveringOriginText(asn: string, prefix: string): string {
  return `${asn}, origin of covering prefix ${prefix}`;
}

/** "showing 20 of 3,412" */
export function showingNotice(shown: number, total: number): string {
  return `showing ${shown} of ${total}`;
}

/** "AS13335 and AS64500", "AS1, AS2 and AS3". */
export function joinAsns(asns: readonly number[]): string {
  const names = asns.map((a) => `AS${a}`);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] as string}`;
}

export function noTraceableAddressFor(prefix: string): string {
  return MESSAGES.noTraceableAddress.split('{prefix}').join(prefix);
}

export function lanternLabel(address: string, prefix: string): string {
  return `probe of ${address}, the first usable address of ${prefix}`;
}

export const CAUSE_NAMES = Object.freeze({
  'unauthorized-origin-asn': 'unauthorized origin ASN',
  'max-length-violation': 'maxLength violation',
  unspecified: 'cause not reported, check the ROA at your RIR',
} as const);

export const UI_TEXT = Object.freeze({
  title: 'IS YOUR NETWORK POSSESSED?',
  inputLabel: 'Enter a domain, prefix or ASN',
  inspect: 'INSPECT',
  back: 'BACK',
  copy: 'COPY',
  tryAgain: 'Try again',
  loading: 'The Doctor is looking',
  tabs: Object.freeze({
    altar: 'Seal Altar',
    chart: 'IODA Chart',
    lantern: 'Lantern Path',
    scroll: 'Exorcism Scroll',
  } as const),
  regionLabel: 'Probe region',
  addressesHeading: 'Resolved addresses',
  seal: Object.freeze({
    Sealed: { icon: '✦', name: 'Sealed', state: 'Valid' },
    Cursed: { icon: '✖', name: 'Cursed', state: 'Invalid' },
    Unprotected: { icon: '▢', name: 'Unprotected', state: 'NotFound' },
  } as const),
} as const);

export function coverageText(sealed: number, checked: number, percent: number): string {
  return `${sealed} of ${checked} checked prefixes are Sealed (${percent}%)`;
}

export const SCROLL_TEXT = Object.freeze({
  roaHeading: 'The ROA',
  roaIntro:
    'A ROA (Route Origin Authorization) is created at the RIR portal by the prefix holder. Nothing you type on a router creates one.',
  unprotectedHeading: 'Unprotected: no ROA covers these announcements',
  cursedHeading: 'Cursed: a ROA exists and the announcement does not match it',
  causeAsn:
    'unauthorized origin ASN. If this ASN may announce the prefix, the holder adds a ROA for it at the RIR portal. If not, the announcement should be stopped.',
  causeMaxLength:
    'maxLength violation. If the longer prefix is intended, the holder raises maxLength or adds a ROA for it at the RIR portal. If not, the longer announcement should be stopped.',
  rovHeading: 'Route Origin Validation (ROV)',
  rovIntro:
    'Route Origin Validation is done by a router that checks each route against the published ROAs and rejects the Invalid ones. It is not how a ROA is created.',
  templateLabel: 'template, review before applying',
  ciscoTitle: 'Cisco IOS XR',
  mikrotikTitle: 'MikroTik RouterOS v7',
  shareHeading: 'Share link',
} as const);
