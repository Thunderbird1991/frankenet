// Ports of Floor 1. Types only: the controller never imports Three.js or the DOM.
import type { TracerouteMeasurement, TracerouteQuery } from '../../adapters/globalping';
import type { ProvenanceBadge, TelemetryResult } from '../../adapters/types';
import type { Target } from './config';
import type { CorridorModel, HopCard } from './corridorModel';
import type { CorridorLetter } from './layout';

export type FlashMode = 'strobe' | 'pulse';

/** What the traceroute port returns: the adapter result, untouched. */
export type TracerouteResult = TelemetryResult<TracerouteMeasurement>;

export interface TraceroutePort {
  /** Wraps `getTraceroute`. Never throws for a network problem: it returns `ok: false`. */
  get(q: TracerouteQuery, signal: AbortSignal): Promise<TracerouteResult>;
  /**
   * Judge Tour loading timeout: the bundled snapshot of the Target only, provenance CACHED_SNAPSHOT.
   * Resolves `ok: false` or null when there is none.
   */
  bundled?(target: Target, signal: AbortSignal): Promise<TracerouteResult | null>;
}

export type HudBadge = 'LIVE' | 'CACHED' | 'HISTORICAL_GHOST';

export interface Floor1HudView {
  /** Null while loading. */
  readonly badge: HudBadge | null;
  /** The Target the corridors really belong to (the data Target, never the picked one when they differ). */
  readonly target: Target;
  /** Shown for CACHED and ghost data. ISO 8601 UTC. */
  readonly capturedAt: string | null;
  /** For example "No saved road to 8.8.8.8. Showing 1.1.1.1." */
  readonly notice: string | null;
  /** "Measuring the roads to {target}" while loading. */
  readonly loadingText: string | null;
}

export interface Floor1UiPort {
  setHud(v: Floor1HudView): void;
  setTargetChoice(selected: Target, enabled: boolean, onPick: (t: Target) => void): void;
  showHopCard(card: HopCard | null): void;
  /** Aria-live region. */
  announce(text: string): void;
  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void;
  hideUnavailable(): void;
  /** Removes everything Floor 1 added. The port stays reusable for the next mount. */
  dispose(): void;
}

/** The 3D side. Every method is cheap and idempotent. */
export interface Floor1VisualsPort {
  /** Rebuilds the lanterns, archway labels, door text and wall closures from the models. */
  buildCorridors(models: readonly CorridorModel[], target: Target): void;
  openArchways(open: boolean): void;
  /** Locks or unlocks the Target_Door of one corridor. An unlocked exit door ends the floor on zone entry. */
  setDoorLocked(letter: CorridorLetter, locked: boolean): void;
  setMotion(m: { reducedMotion: boolean; flashMode: FlashMode }): void;
}

export interface Floor1Deps {
  /** Monotonic milliseconds. `performance.now` in the app, a fake clock in tests. */
  now(): number;
  /** Wall clock, epoch milliseconds, to age a measurement from its `capturedAt`. */
  wallNow(): number;
  traceroute: TraceroutePort;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): FlashMode;
  reducedMotion(): boolean;
  judgeTour(): boolean;
  ui: Floor1UiPort;
  engine: { suspendInput(): void; resumeInput(): void };
  navigation: { returnToTitle(): void };
}

/** The measurement the corridors are built from. */
export interface Floor1Result {
  /** The Target of the measurement actually shown. */
  readonly dataTarget: Target;
  readonly requestedTarget: Target;
  readonly badge: ProvenanceBadge;
  readonly capturedAt: string;
  readonly models: readonly CorridorModel[];
  /** True when `dataTarget !== requestedTarget`. */
  readonly substituted: boolean;
}
