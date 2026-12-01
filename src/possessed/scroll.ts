// Exorcism Scroll content: the ROA_Block and the ROV_Block. Pure.
// Interpolates only canonical prefixes, integer ASNs and registry names from the port, never raw input.

import { parseCidr } from '../adapters';
import type { RegistryAnswer, SealCause, SealRow, Stamp } from './deps';
import { portalFor, portalNoteFor } from './rirPortals';
import { MESSAGES, SCROLL_TEXT } from './strings';
import { ROV_TEMPLATES } from './templates';
import type { RovTemplate } from './templates';

export interface RegistryEntry {
  /** Registry name as returned, or null. */
  readonly name: string | null;
  /** The name as returned, or "no registry returned". */
  readonly text: string;
  /** Member portal, only for the five RIRs. */
  readonly portal: string | null;
  /** Registry-specific note (APNIC national registries), or null. */
  readonly note: string | null;
  readonly stamp: Stamp | null;
}

export interface UnprotectedItem {
  readonly prefix: string;
  /** `AS13335` */
  readonly origin: string;
  /** Defaults to the announced prefix length. */
  readonly maxLength: number;
  /** Provenance of the seal row this item comes from. */
  readonly stamp: Stamp | null;
  readonly registry: RegistryEntry;
}

export interface CursedItem {
  readonly prefix: string;
  readonly origin: string;
  readonly cause: SealCause;
  /** Cause name and what it allows. For `unspecified`, exactly "cause not reported, check the ROA at your RIR". */
  readonly causeText: string;
  /** Provenance of the seal row this item comes from. */
  readonly stamp: Stamp | null;
  readonly registry: RegistryEntry;
}

export interface RoaBlock {
  readonly heading: string;
  readonly intro: string;
  readonly unprotected: readonly UnprotectedItem[];
  readonly cursed: readonly CursedItem[];
}

export interface RovBlock {
  readonly heading: string;
  readonly intro: string;
  readonly templates: readonly RovTemplate[];
}

export interface ScrollContent {
  readonly roa: RoaBlock;
  readonly rov: RovBlock;
}

function registryEntry(answer: RegistryAnswer | undefined): RegistryEntry {
  const name = answer?.rir ?? null;
  // Only an answered lookup with no registry says "no registry returned". Pending and failed are different.
  const text =
    answer === undefined
      ? MESSAGES.registryPending
      : answer.failed === true
        ? MESSAGES.registryFailed
        : name !== null && name !== ''
          ? name
          : MESSAGES.noRegistry;
  return {
    name,
    text,
    portal: portalFor(name),
    note: portalNoteFor(name),
    stamp: answer?.stamp ?? null,
  };
}

function causeText(cause: SealCause | undefined): string {
  if (cause === 'unauthorized-origin-asn') return SCROLL_TEXT.causeAsn;
  if (cause === 'max-length-violation') return SCROLL_TEXT.causeMaxLength;
  return MESSAGES.causeNotReported;
}

/** Keyed by canonical prefix. */
export type RegistryMap = Readonly<Record<string, RegistryAnswer>>;

/** null when no row is Cursed or Unprotected ("nothing needs exorcising"). */
export function buildScroll(rows: readonly SealRow[], registries: RegistryMap): ScrollContent | null {
  const unprotected: UnprotectedItem[] = [];
  const cursed: CursedItem[] = [];
  for (const r of rows) {
    if (r.status !== 'checked') continue;
    if (r.label !== 'Unprotected' && r.label !== 'Cursed') continue;
    const p = parseCidr(r.pair.prefix);
    if (!p.ok) continue; // prefixes come from adapters already canonical; an unparseable one is never printed
    const prefix = p.value.canonical;
    const registry = registryEntry(registries[prefix]);
    if (r.label === 'Unprotected') {
      unprotected.push({
        prefix,
        origin: `AS${r.pair.asn}`,
        maxLength: p.value.length,
        stamp: r.stamp ?? null,
        registry,
      });
    } else {
      cursed.push({
        prefix,
        origin: `AS${r.pair.asn}`,
        cause: r.cause ?? 'unspecified',
        causeText: causeText(r.cause),
        stamp: r.stamp ?? null,
        registry,
      });
    }
  }
  if (unprotected.length === 0 && cursed.length === 0) return null;
  return {
    roa: { heading: SCROLL_TEXT.roaHeading, intro: SCROLL_TEXT.roaIntro, unprotected, cursed },
    rov: { heading: SCROLL_TEXT.rovHeading, intro: SCROLL_TEXT.rovIntro, templates: ROV_TEMPLATES },
  };
}
