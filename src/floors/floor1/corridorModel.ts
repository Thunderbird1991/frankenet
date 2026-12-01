// Pure builders for the Floor 1 corridors. No DOM, no Three.js, no randomness.
// Every value comes from the adapter's TracerouteMeasurement. The probe ASN appears only in the archway label.
import type { ProbeInfo, ProbeTrace, TraceHop, TracerouteMeasurement } from '../../adapters/globalping';
import { nameMentionsAsn } from '../../adapters/normalize/asn';
import type { CorridorLetter } from './layout';
import { FLOOR1_CONFIG } from './config';

export type LanternState = 'steady' | 'flicker' | 'strobe' | 'dark';
export type Score = 'full' | 'pass';

export interface HopCard {
  hop: number;
  /** IP address, or "no reply". */
  address: string;
  asnText: string;
  /** "12.3 ms" or "SILENT". */
  rttText: string;
  state: LanternState;
  /** Text twin of the lantern state, so the state never relies on colour alone. */
  stateText: string;
}

export interface CorridorModel {
  letter: CorridorLetter;
  archway: string;
  hops: readonly TraceHop[];
  cards: readonly HopCard[];
  /** `rttAvgMs` of the last hop, null when the last hop timed out. */
  finalRttMs: number | null;
  probeNetwork: string;
}

export const MAX_CORRIDORS = 3;
const LETTERS: readonly CorridorLetter[] = ['a', 'b', 'c'];

export const STATE_TEXT: Readonly<Record<LanternState, string>> = {
  steady: 'Steady: quick reply',
  flicker: 'Flickering: slower reply',
  strobe: 'Strobing: over 150 ms',
  dark: 'Dark: no reply to the probe',
};

/** Dark when the hop timed out, else steady under 50 ms, flicker 50 to 150 ms inclusive, strobe over 150 ms. */
export function lanternState(hop: Pick<TraceHop, 'timedOut' | 'rttAvgMs'>): LanternState {
  if (hop.timedOut || hop.rttAvgMs === null) return 'dark';
  if (hop.rttAvgMs < FLOOR1_CONFIG.rtt.steadyBelowMs) return 'steady';
  if (hop.rttAvgMs <= FLOOR1_CONFIG.rtt.flickerUpToMs) return 'flicker';
  return 'strobe';
}

/** The origin ASNs of a resolved hop, in the adapter's order. Empty for any other hop. */
export function resolvedAsns(hop: TraceHop): readonly number[] {
  if (hop.asnStatus !== 'resolved') return [];
  if (hop.asns.length > 0) return hop.asns;
  return hop.asn !== null ? [hop.asn] : [];
}

/** `AS13335`, `AS1/AS2`, `private` or `unresolved`. */
export function asnText(hop: TraceHop): string {
  if (hop.asnStatus === 'private') return 'private';
  const list = resolvedAsns(hop);
  return list.length > 0 ? list.map((n) => `AS${n}`).join('/') : 'unresolved';
}

export function hopCard(hop: TraceHop): HopCard {
  const state = lanternState(hop);
  const silent = state === 'dark';
  return {
    hop: hop.index,
    address: hop.address ?? 'no reply',
    asnText: asnText(hop),
    rttText: silent || hop.rttAvgMs === null ? 'SILENT' : `${hop.rttAvgMs.toFixed(1)} ms`,
    state,
    stateText: STATE_TEXT[state],
  };
}

/** Network (AS1234), City, 12 hops. The country replaces an empty city. */
export function archwayLabel(probe: ProbeInfo, hopCount: number): string {
  const place = probe.city !== '' ? probe.city : probe.country;
  const network = nameMentionsAsn(probe.network, probe.asn) ? probe.network : `${probe.network} (AS${probe.asn})`;
  return `${network}, ${place}, ${hopCount} ${hopCount === 1 ? 'hop' : 'hops'}`;
}

export function finalRttMs(hops: readonly TraceHop[]): number | null {
  const last = hops[hops.length - 1];
  return last === undefined || last.timedOut ? null : last.rttAvgMs;
}

function toModel(trace: ProbeTrace, letter: CorridorLetter): CorridorModel {
  return {
    letter,
    archway: archwayLabel(trace.probe, trace.hops.length),
    hops: trace.hops,
    cards: trace.hops.map(hopCard),
    finalRttMs: finalRttMs(trace.hops),
    probeNetwork: trace.probe.network,
  };
}

/** One model per finished probe with at least 1 hop, in `results` order, at most 3, lettered a, b, c. */
export function buildCorridorModels(m: TracerouteMeasurement): CorridorModel[] {
  return m.results
    .filter((r) => r.status === 'finished' && r.hops.length >= 1)
    .slice(0, MAX_CORRIDORS)
    .map((r, i) => toModel(r, LETTERS[i] as CorridorLetter));
}

/** Ranked models (with a Final_RTT) by Final_RTT, lowest first. Ties keep corridor order. */
export function rankCorridors(models: readonly CorridorModel[]): CorridorModel[] {
  return models
    .filter((m) => m.finalRttMs !== null)
    .sort((x, y) => (x.finalRttMs as number) - (y.finalRttMs as number));
}

/** Every corridor that shares the lowest Final_RTT, in corridor order. Empty when none is ranked. */
export function fastestCorridors(models: readonly CorridorModel[]): CorridorModel[] {
  const ranked = rankCorridors(models);
  const best = ranked[0]?.finalRttMs;
  if (best === undefined || best === null) return [];
  return models.filter((m) => m.finalRttMs === best);
}

/** `full` only when the chosen corridor is a Fastest_Corridor. Depends on Final_RTT alone. */
export function score(models: readonly CorridorModel[], chosen: CorridorLetter): Score {
  return fastestCorridors(models).some((m) => m.letter === chosen) ? 'full' : 'pass';
}
