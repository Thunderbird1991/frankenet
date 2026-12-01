// Ports of Floor 2. Types only: the controller never imports Three.js or the DOM.
import type { OutageEvent, SignalSeries } from '../../adapters/ioda';
import type { ProvenanceBadge, TelemetryResult } from '../../adapters/types';
import type { Decision, Verdict } from './rules';

/** A Tarot card is one of the three clear verdicts. */
export type CardId = Exclude<Verdict, 'inconclusive'>;
export const CARD_IDS: readonly CardId[] = ['power-cut', 'broken-route', 'firewall'];

export interface OutageCase {
  readonly entityType: string;
  readonly entityCode: string;
  readonly entityName: string | null;
  /** Epoch seconds. */
  readonly eventStartS: number;
  /** The raw series. All null for the unscored Facebook lesson. `telescope` may be null for a Firewall verdict. */
  readonly bgp: SignalSeries | null;
  readonly probing: SignalSeries | null;
  readonly telescope: SignalSeries | null;
  /** From the rules engine. Null only for the unscored lesson, which has no IODA series to score. */
  readonly decision: Decision | null;
  readonly provenance: { readonly badge: ProvenanceBadge; readonly source: string; readonly capturedAt: string };
  readonly ghost: { readonly id: string; readonly title: string; readonly occurredAt: string } | null;
  /** True only for the Facebook fallback: no card choice and no Mistake. */
  readonly unscoredLesson: boolean;
}

export interface TrioResult {
  readonly bgp: TelemetryResult<SignalSeries[]>;
  readonly ping: TelemetryResult<SignalSeries[]>;
  readonly telescope: TelemetryResult<SignalSeries[]>;
}

export interface SignalsPort {
  /** Recent outage events (country and ASN merged). Never throws: a problem is `ok: false`. */
  events(signal: AbortSignal): Promise<TelemetryResult<OutageEvent[]>>;
  /** The three series of one event over one shared window. */
  trio(e: OutageEvent, win: { fromS: number; untilS: number; maxPoints: number }, signal: AbortSignal): Promise<TrioResult>;
}

export interface GhostPort {
  /** The Rogers ghost scored by the rules engine, or null when it cannot be loaded. */
  load(signal: AbortSignal): Promise<OutageCase | null>;
  /** The Facebook lesson (RIPEstat data, unscored), or null. */
  loadFacebookLesson(signal: AbortSignal): Promise<OutageCase | null>;
}

export type HudBadge = 'LIVE' | 'CACHED' | 'HISTORICAL_GHOST';

export interface CandleReading {
  readonly name: 'BGP' | 'Active Probing' | 'Telescope';
  /** Percent of the signal's own baseline, capped at 100. Null when the signal is missing. */
  readonly pct: number | null;
}

export interface Floor2HudView {
  /** Null while loading. */
  readonly badge: HudBadge | null;
  /** For example "AS812 (ROGERS-COMMUNICATIONS), 2022-07-08 08:40 UTC". Null while loading. */
  readonly label: string | null;
  /** ISO 8601 UTC. Shown for cached and ghost data. */
  readonly capturedAt: string | null;
  readonly candles: readonly CandleReading[];
  readonly loadingText: string | null;
  readonly mistakes: number;
}

export interface CardView {
  readonly id: CardId;
  readonly title: string;
  readonly description: string;
  readonly burned: boolean;
}

export interface Floor2UiPort {
  setHud(v: Floor2HudView): void;
  /** `onDismiss` runs when the player presses Escape while the cards are open. */
  showCards(cards: readonly CardView[], onPick: (id: CardId) => void, onDismiss?: () => void): void;
  hideCards(): void;
  /** Aria-live region. */
  announce(text: string): void;
  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void;
  hideUnavailable(): void;
  /** Removes everything Floor 2 added. The port stays reusable for the next mount. */
  dispose(): void;
}

/** The 3D side. Every method is cheap and idempotent. */
export interface Floor2VisualsPort {
  /** Shows the Map_Plane label and picks the landing spot from the entity. */
  setCase(label: string, entityKey: string): void;
  /** `progress` 0..1. The planchette moves in stepped jumps. */
  setSlide(progress: number): void;
  /** Normalised 0..1 per candle. Null hides that candle (missing signal). */
  setFlames(bgp01: number | null, probing01: number | null, telescope01: number | null): void;
  /** Highlights the card on the planchette (Judge Tour and correct placement). */
  placeCard(id: CardId): void;
  burnCard(id: CardId): void;
  /** Correct card: relight candles at full height and glow the map region. */
  relight(): void;
  unlockDoor(): void;
  setMotion(reducedMotion: boolean): void;
}

export interface Floor2Deps {
  /** Monotonic milliseconds. `performance.now` in the app, a fake clock in tests. */
  now(): number;
  /** Wall clock, epoch milliseconds, to say how long ago an event started. */
  wallNow(): number;
  signals: SignalsPort;
  ghosts: GhostPort;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  reducedMotion(): boolean;
  judgeTour(): boolean;
  ui: Floor2UiPort;
  engine: { suspendInput(): void; resumeInput(): void };
  navigation: { returnToTitle(): void };
}
