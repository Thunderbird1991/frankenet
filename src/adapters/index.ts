// Public barrel for the data layer: adapters, types, normalizers and the ghost loader.
// Nothing else is exported. Extend it when a later group adds an adapter.

// Adapters
export { getRpkiValidation, parseRpkiValidation } from './ripestatRpki';
export { createRisLiveStream, parseRisUpdate, PULSE_INTERVAL_MS, RIS_LIVE_SOURCE, RIS_SAMPLE_SNAPSHOT_NAME } from './risLive';
export type { RisLiveStream, RisPulse, RisUpdate, RisStatus, RisLiveStats } from './risLive';
export { getOutageEvents, getSignals, getOutageSignalTrio, parseOutageEvents, parseSignals } from './ioda';
export type { IodaSignalDatasource, OutageEvent, SignalSeries } from './ioda';
export { getTraceroute, getBundledTraceroute, prefetchTraceroute, parseTraceroute } from './globalping';
export type { ProbeInfo, ProbeTrace, TraceHop, TracerouteMeasurement, TracerouteQuery } from './globalping';
export { lookupAsnForIp, mapWithConcurrency } from './ripestatNetworkInfo';
export type { NetworkInfo } from './ripestatNetworkInfo';
export { getDomainAddresses, parseDohAddresses } from './dohResolve';
export type { DohAddresses } from './dohResolve';
export { getAnnouncedPrefixes, parseAnnouncedPrefixes } from './ripestatAnnouncedPrefixes';
export type { AnnouncedPrefixes } from './ripestatAnnouncedPrefixes';
export { getPrefixOrigins, parsePrefixOrigins } from './ripestatPrefixOrigins';
export type { PrefixOrigins } from './ripestatPrefixOrigins';
export { getRir, parseRir } from './ripestatRir';
export type { RirLookup } from './ripestatRir';
export { isIsoUtc } from './cache/snapshot';
export type { InvalidCause, RoaRecord, RpkiGameLabel, RpkiState, RpkiValidation } from './ripestatRpki';

// Context (adapter functions take an optional one, so tests and tools can inject fakes)
export { createDefaultContext } from './context';
export type { AdapterContext } from './context';

// Types
export type {
  AdapterError,
  AdapterErrorKind,
  Attempt,
  AttemptStep,
  CommonOptions,
  GhostEventRef,
  Initiator,
  Provenance,
  ProvenanceBadge,
  Result,
  Telemetry,
  TelemetryResult,
} from './types';

// Normalizers
export { normalizeAsn } from './normalize/asn';
export type { AsnProblem, AsnReason, NormalizedAsn } from './normalize/asn';
export { formatCidr, parseCidr } from './normalize/cidr';
export type { CidrProblem, ParsedCidr } from './normalize/cidr';
export { normalizeDomain } from './normalize/domain';
export type { DomainProblem } from './normalize/domain';
export { isGloballyRoutable } from './normalize/ip';
export { classifyTarget } from './normalize/target';
export type { Target, TargetProblem } from './normalize/target';

// Ghost loader
export { findGhost, listGhostEvents } from './ghosts';
export type { BundledLoader, GhostManifest } from './cache/bundled';
export type { SnapshotFile } from './cache/snapshot';
