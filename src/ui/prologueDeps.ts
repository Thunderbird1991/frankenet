import type { PrologueDeps } from '../floors/prologue/deps';
import { PROLOGUE_CONFIG } from '../floors/prologue/config';
import type { GameHost } from './gameHost';
import { PrologueUi } from './prologue/prologueUi';
import { lightFlashMode, type AppSettings } from './settings';
import type { SubtitleLine } from './subtitles';

/** What the App gives the Prologue. Everything is read lazily, because the overlay and the subtitle bar come and go. */
export interface PrologueDepsSources {
  doc: Document;
  host: () => GameHost;
  settings: () => Readonly<AppSettings>;
  /** The overlay element of the running game, or null outside the game. */
  overlay: () => HTMLElement | null;
  /** `App.subtitles`: the bar of the running game, or null outside the game. */
  subtitles: () => { show(line: SubtitleLine): Promise<void>; clear(): void } | null;
  /** True when the system asks for reduced motion. */
  prefersReducedMotion: () => boolean;
  /** Monotonic milliseconds. Default `performance.now`. */
  now?: () => number;
  /** Starts the Floor 1 traceroute early. `src/ui/app.ts` wires it to `prefetchTraceroute` for the default Floor 1 target. Default: nothing. */
  floor1Prefetch?: () => void;
}

/** Builds the ports of the Prologue. */
export function buildPrologueDeps(s: PrologueDepsSources): PrologueDeps {
  let run = 0;
  const controller = (): NonNullable<GameHost['engine']>['controller'] => s.host().engine?.controller ?? null;
  return {
    now: s.now ?? ((): number => performance.now()),
    // The config seed plus a per-page run counter: a new shuffle for each mount, deterministic, no Math.random().
    seed: () => (PROLOGUE_CONFIG.shuffle.seed + run++) >>> 0,
    subtitles: {
      show: (line) => s.subtitles()?.show(line) ?? Promise.resolve(),
      clear: () => s.subtitles()?.clear(),
    },
    flashMode: () => lightFlashMode(s.settings()),
    reducedMotion: () => s.settings().reduceFlashing || s.prefersReducedMotion(),
    judgeTour: () => s.host().judgeTour,
    floor1Prefetch: () => s.floor1Prefetch?.(),
    ui: new PrologueUi(s.overlay, s.doc),
    engine: {
      suspendInput: () => {
        const c = controller();
        c?.setEnabled(false);
        c?.unlock();
      },
      resumeInput: () => controller()?.setEnabled(true),
      goToFloor1: () => {
        void s.host().engine?.goTo('floor1').catch(() => undefined);
      },
    },
  };
}
