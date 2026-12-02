// Ports of the Finale (design 3.2). Types only: the controller never imports Three.js or the DOM.
import type { BundledLoader, RisLiveStream, RisUpdate } from '../../adapters';
import type { BadgeState } from '../../ui/dataMode';
import type { AutopsyReport } from './autopsy';
import type { DawnView } from './dawn';
import type { RpkiPort } from './finder';
import type { CauseChoice, GrimoirePages } from './possession';
import type { FinaleSession } from './session';
import type { TickerItem } from './ticker';

export type { RpkiPort } from './finder';

export type FlashMode = 'strobe' | 'pulse';

export interface FinaleHudView {
  readonly badge: BadgeState;
  /** 'RPKI STATE: INVALID (CURSED) - unauthorized origin ASN' */
  readonly alert: { readonly text: string; readonly cached: boolean } | null;
  /** 'ROUTE REJECTED BY ROV' */
  readonly result: { readonly text: string; readonly detail: string | null } | null;
  readonly strapsBroken: 0 | 1 | 2 | 3;
  /** Integer 0..100. */
  readonly hold: { readonly percent: number } | null;
  readonly skipVisible: boolean;
}

export interface GrimoireView {
  readonly pages: GrimoirePages;
  readonly footer: string;
  readonly chosen: CauseChoice | null;
  /** The correct seal, Judge Tour only. */
  readonly highlight: CauseChoice | null;
}

export interface DawnHandle {
  /** `ticker` holds prefixes of real pulses of this run. */
  update(view: DawnView, ticker: readonly TickerItem[]): void;
}

export interface BadEndingHandle {
  showButtons(): void;
}

/** The 3D side. Every method is cheap and idempotent. */
export interface FinaleVisualsPort {
  pulse(update: RisUpdate, tick: number): void;
  setPossessed(on: boolean): void;
  flashChest(): void;
  drainToCalm(seconds: number): void;
  setEyes(open: boolean): void;
  setGlowTint(tint: 'rest' | 'cursed' | 'green'): void;
  setBreathing(speed: 'normal' | 'slow'): void;
  breakStrap(index: 1 | 2 | 3): void;
  resetStraps(): void;
  lockGrimoire(locked: boolean): void;
  lockLever(locked: boolean): void;
  lightsOut(seconds: number): void;
  setFlashMode(mode: FlashMode): void;
  setCrt(mode: 'calm' | 'wild' | 'spread'): void;
  /** The lever arm follows the hold: 0 at rest, 1 fully pulled. Optional: a port without a lever model ignores it. */
  setLeverPull?(progress: number): void;
}

/** The DOM side. */
export interface FinaleUiPort {
  setHud(view: FinaleHudView): void;
  /** What the HUD SKIP button does (the Judge Tour skip). */
  setHudSkip(handler: () => void): void;
  /** Aria-live region. */
  announce(text: string): void;
  openGrimoire(view: GrimoireView, h: { onChoose(c: CauseChoice): void; onClose(): void }): void;
  /** Refreshes an open Grimoire (a seal was chosen). */
  updateGrimoire(view: GrimoireView): void;
  closeGrimoire(): void;
  showDawn(h: { onSkip(): void }): DawnHandle;
  showBadEnding(h: { onRetry(): void; onTitle(): void }): BadEndingHandle;
  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void;
  hideUnavailable(): void;
  showAutopsy(report: AutopsyReport, h: { onCheckNetwork(): void; onTitle(): void }): void;
  /** Removes everything the Finale added. */
  dispose(): void;
}

export interface FinaleDeps {
  /** Monotonic milliseconds. performance.now in the app, a fake clock in tests. */
  now(): number;
  createStream(): RisLiveStream;
  rpki: RpkiPort;
  bundled: Pick<BundledLoader, 'find'>;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): FlashMode;
  reducedMotion(): boolean;
  judgeTour(): boolean;
  ui: FinaleUiPort;
  engine: {
    suspendInput(): void;
    resumeInput(): void;
    remountFinale(): void;
  };
  navigation: { returnToTitle(): void; openPossessed(): void };
  session: FinaleSession;
  /** The floor's ctx.completeGame. */
  completeGame(): void;
}
