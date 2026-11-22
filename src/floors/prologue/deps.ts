import type { BoardView } from './boardViewModel';
import type { StrandId } from './judge';

export type FlashMode = 'strobe' | 'pulse';

export interface BoardHandlers {
  /** Click on a strand, in the tray or in a slot. */
  onSelect(id: StrandId): void;
  /** Drop on a slot, click on a slot with a Selection, or key 1 to 8. */
  onPlace(id: StrandId, slot: number): void;
  onReturnToTray(id: StrandId): void;
  onClearSelection(): void;
  onCrimpPress(): void;
  onCrimpRelease(): void;
  /** Close control, and Escape with no Selection. */
  onClose(): void;
}

/** The DOM side. A fake in node tests. */
export interface PrologueUiPort {
  openBoard(view: BoardView, h: BoardHandlers): void;
  updateBoard(view: BoardView): void;
  closeBoard(): void;
  /** Null removes the HUD text. */
  setLinkHud(text: string | null): void;
  /** The aria-live region. */
  announce(text: string): void;
  /** Removes everything the Prologue added. The port stays reusable for the next mount. */
  dispose(): void;
}

/** The 3D side. Every method is cheap and idempotent. */
export interface PrologueVisualsPort {
  /** Spark, heart twitch, dead heart. */
  playFailure(opts: { reducedMotion: boolean; flashMode: FlashMode }): void;
  /** Heart thump. */
  playSuccess(opts: { reducedMotion: boolean }): void;
  setLinkLed(on: boolean): void;
  /** Unlocks the door, which plays the opening. */
  unlockDoor(): void;
  /** Reduced motion: the door open and the LED green with no animation. */
  showDoorOpen(): void;
}

export interface PrologueDeps {
  /** Monotonic milliseconds. `performance.now` in the app, a fake clock in tests. */
  now(): number;
  /** Seed of the strand shuffle. */
  seed(): number;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): FlashMode;
  /** The reduce flashing setting or prefers-reduced-motion. */
  reducedMotion(): boolean;
  judgeTour(): boolean;
  /** Starts the Floor 1 traceroute early (through `src/adapters/`). Called once per mount. */
  floor1Prefetch(): void;
  ui: PrologueUiPort;
  engine: {
    suspendInput(): void;
    resumeInput(): void;
    /** Judge Tour only. */
    goToFloor1(): void;
  };
}
