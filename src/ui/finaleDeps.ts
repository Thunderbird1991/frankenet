import { createRisLiveStream, getRpkiValidation } from '../adapters';
import { createViteBundledLoader } from '../adapters/cache/bundled.vite';
import type { FinaleDeps } from '../floors/finale/deps';
import type { FinaleSession } from '../floors/finale/session';
import { FinaleUi } from './finale/finaleUi';
import type { GameHost } from './gameHost';
import { lightFlashMode, type AppSettings } from './settings';
import type { SubtitleLine } from './subtitles';

/** What the App gives the Finale. Everything is read lazily, because the overlay and the subtitle bar come and go. */
export interface FinaleDepsSources {
  doc: Document;
  session: FinaleSession;
  host: () => GameHost;
  settings: () => Readonly<AppSettings>;
  /** The overlay element of the running game, or null outside the game. */
  overlay: () => HTMLElement | null;
  /** `App.subtitles`: the bar of the running game, or null outside the game. */
  subtitles: () => { show(line: SubtitleLine): Promise<void>; clear(): void } | null;
  /** True when the system asks for reduced motion. */
  prefersReducedMotion: () => boolean;
  navigation: { returnToTitle(): void; openPossessed(): void };
  /** Monotonic milliseconds. Default `performance.now`. */
  now?: () => number;
}

/** Builds the ports of the Finale (design 3.16). `completeGame` is replaced by the floor with its `ctx.completeGame`. */
export function buildFinaleDeps(s: FinaleDepsSources): FinaleDeps {
  const bundled = createViteBundledLoader();
  const controller = (): NonNullable<GameHost['engine']>['controller'] => s.host().engine?.controller ?? null;
  return {
    now: s.now ?? ((): number => performance.now()),
    createStream: () => createRisLiveStream(),
    rpki: getRpkiValidation,
    bundled: { find: (name) => bundled.find(name) },
    subtitles: {
      show: (line) => s.subtitles()?.show(line) ?? Promise.resolve(),
      clear: () => s.subtitles()?.clear(),
    },
    flashMode: () => lightFlashMode(s.settings()),
    reducedMotion: () => s.settings().reduceFlashing || s.prefersReducedMotion(),
    judgeTour: () => s.host().judgeTour,
    ui: new FinaleUi(s.overlay, s.doc),
    engine: {
      suspendInput: () => {
        const c = controller();
        c?.setEnabled(false);
        c?.unlock();
      },
      resumeInput: () => controller()?.setEnabled(true),
      remountFinale: () => {
        void s.host().engine?.goTo('finale').catch(() => undefined);
      },
    },
    navigation: s.navigation,
    session: s.session,
    completeGame: () => undefined,
  };
}
