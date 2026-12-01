// Shared types and ports of Possessed Mode. No DOM, no network. See design.md "Components and Interfaces".

import type { ProvenanceBadge, RpkiValidation, SignalSeries, TelemetryResult, TracerouteMeasurement } from '../adapters';
import type { ScrollContent } from './scroll';
import type { SealSummary } from './sealSummary';

export interface OriginPair {
  readonly asn: number;
  readonly prefix: string;
}

export interface AnnouncedSet {
  /** Canonical prefixes in the order RIPEstat returned them. The controller caps them to 20. */
  readonly prefixes: readonly string[];
  /** Size of the set before the cap. */
  readonly totalAnnounced: number;
}

export type SealState = 'Valid' | 'Invalid' | 'NotFound';
export type SealLabel = 'Sealed' | 'Cursed' | 'Unprotected';
export type SealCause = 'unauthorized-origin-asn' | 'max-length-violation' | 'unspecified';

export interface Stamp {
  readonly badge: ProvenanceBadge;
  readonly source: string;
  readonly capturedAt: string;
}

export interface SealRow {
  readonly pair: OriginPair;
  readonly status: 'checked' | 'unchecked';
  readonly state?: SealState;
  readonly label?: SealLabel;
  readonly cause?: SealCause;
  readonly roas?: readonly { readonly origin: number; readonly prefix: string; readonly maxLength: number }[];
  readonly stamp?: Stamp;
  /** Unchecked rows only. */
  readonly reason?: string;
}

export interface SignalWindow {
  readonly fromS: number;
  readonly untilS: number;
}

export interface InspectPort {
  resolveDomain(domain: string, signal: AbortSignal): Promise<TelemetryResult<{ addresses: readonly string[] }>>;
  /** Origin ASN(s) of the announced prefix covering a bare IP (RIPEstat network-info), and that covering prefix. */
  originOf(
    prefixOrIp: string,
    signal: AbortSignal,
  ): Promise<TelemetryResult<{ asns: readonly number[]; prefix: string | null }>>;
  /**
   * Every origin ASN that announces a typed prefix (RIPEstat prefix-overview), and the announced prefix the answer
   * is about in `prefix` (the typed prefix itself, or its covering announced prefix when it is not announced as such).
   */
  prefixOrigins(
    prefix: string,
    signal: AbortSignal,
  ): Promise<TelemetryResult<{ asns: readonly number[]; prefix: string | null }>>;
  /** Only the ASN input calls this. A prefix, bare IP or domain never expands into an ASN's prefix list. */
  announcedPrefixes(asn: number, signal: AbortSignal): Promise<TelemetryResult<AnnouncedSet>>;
  validate(pair: OriginPair, signal: AbortSignal): Promise<TelemetryResult<RpkiValidation>>;
  registry(prefix: string, signal: AbortSignal): Promise<TelemetryResult<{ rir: string | null }>>;
  signals(
    asn: number,
    win: SignalWindow,
    signal: AbortSignal,
  ): Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]> }>;
  traceroute(address: string, region: string, signal: AbortSignal): Promise<TelemetryResult<TracerouteMeasurement>>;
}

export type StationStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface AltarView {
  readonly status: StationStatus;
  readonly rows: readonly SealRow[];
  readonly summary: SealSummary | null;
  readonly message: string | null;
}

export interface SignalView {
  readonly series: SignalSeries | null;
  readonly stamp: Stamp | null;
  /** "IODA unavailable" reason for this signal, or null. */
  readonly unavailable: string | null;
}

export interface ChartView {
  readonly status: StationStatus;
  readonly bgp: SignalView | null;
  readonly ping: SignalView | null;
  readonly message: string | null;
}

export interface LanternView {
  readonly status: StationStatus;
  readonly region: string;
  /** "probe of {address}, the first usable address of {prefix}" or the direct target. */
  readonly label: string | null;
  /** True when one derived address was probed, so the one-address statement is shown. */
  readonly derived: boolean;
  readonly measurement: TracerouteMeasurement | null;
  readonly stamp: Stamp | null;
  readonly message: string | null;
}

export interface RegistryAnswer {
  /** Registry name as returned, or null when none was returned or the lookup failed. */
  readonly rir: string | null;
  readonly stamp: Stamp | null;
  /** True when the lookup failed. Then `rir` is null and nothing was returned by the registry service. */
  readonly failed?: boolean;
}

export interface ScrollView {
  readonly status: StationStatus;
  readonly content: ScrollContent | null;
  readonly message: string | null;
}

export interface PossessedView {
  readonly input: { readonly text: string; readonly error: string | null };
  readonly target: { readonly display: string; readonly kind: 'asn' | 'prefix' | 'domain'; readonly shareValue: string } | null;
  /** "showing 20 of N", nothing-announced, several origins. */
  readonly notice: string | null;
  readonly addresses: { readonly list: readonly string[]; readonly stamp: Stamp } | null;
  /**
   * Set only for a typed prefix or IP whose origin came from a covering announced prefix that differs
   * from the typed value. `prefix` is the RIPEstat network-info `prefix` field, canonical.
   */
  readonly coveringOrigin: { readonly asn: string; readonly prefix: string; readonly stamp: Stamp } | null;
  readonly altar: AltarView;
  readonly chart: ChartView;
  readonly lantern: LanternView;
  readonly scroll: ScrollView;
  readonly doctor: string | null;
  readonly announce: string | null;
}

export interface PossessedUiPort {
  render(v: PossessedView): void;
  dispose(): void;
}

export interface PossessedDeps {
  now(): number;
  inspect: InspectPort;
  ui: PossessedUiPort;
}
