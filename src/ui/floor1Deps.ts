import { getBundledTraceroute, getTraceroute, prefetchTraceroute } from '../adapters';
import { DEFAULT_TARGET, TRACEROUTE_QUERY } from '../floors/floor1/config';
import type { Floor1Deps, TraceroutePort } from '../floors/floor1/deps';
import { Floor1Ui } from './floor1/floor1Ui';
import type { GameHost } from './gameHost';
import { lightFlashMode, type AppSettings } from './settings';
import type { SubtitleLine } from './subtitles';

/** What the App gives Floor 1. Everything is read lazily, because the overlay and the subtitle bar come and go. */
export interface Floor1DepsSources {
  doc: Document;
  host: () => GameHost;
  settings: () => Readonly<AppSettings>;
  /** The overlay element of the running game, or null outside the game. */
  overlay: () => HTMLElement | null;
  /** `App.subtitles`: the bar of the running game, or null outside the game. */
  subtitles: () => { show(line: SubtitleLine): Promise<void>; clear(): void } | null;
  prefersReducedMotion: () => boolean;
  navigation: { returnToTitle(): void };
  /** Monotonic milliseconds. Default `performance.now`. */
  now?: () => number;
  /** Epoch milliseconds. Default `Date.now`. */
  wallNow?: () => number;
}

/** The Prologue prefetch: the same query the Floor 1 controller asks for, so `getTraceroute` joins it. */
export function floor1Prefetch(): void {
  prefetchTraceroute(TRACEROUTE_QUERY(DEFAULT_TARGET));
}

/** The traceroute port: `getTraceroute` for the live chain, the bundled loader for the Judge Tour timeout. */
export function buildTraceroutePort(): TraceroutePort {
  return {
    get: (q, signal) => getTraceroute(q, { signal }),
    bundled: (target, signal) => getBundledTraceroute(TRACEROUTE_QUERY(target), { signal }),
  };
}

/** Builds the ports of Floor 1. */
export function buildFloor1Deps(s: Floor1DepsSources): Floor1Deps {
  const controller = (): NonNullable<GameHost['engine']>['controller'] => s.host().engine?.controller ?? null;
  return {
    now: s.now ?? ((): number => performance.now()),
    wallNow: s.wallNow ?? ((): number => Date.now()),
    traceroute: buildTraceroutePort(),
    subtitles: {
      show: (line) => s.subtitles()?.show(line) ?? Promise.resolve(),
      clear: () => s.subtitles()?.clear(),
    },
    flashMode: () => lightFlashMode(s.settings()),
    reducedMotion: () => s.settings().reduceFlashing || s.prefersReducedMotion(),
    judgeTour: () => s.host().judgeTour,
    ui: new Floor1Ui(s.overlay, s.doc),
    engine: {
      suspendInput: () => {
        const c = controller();
        c?.setEnabled(false);
        c?.unlock();
      },
      resumeInput: () => controller()?.setEnabled(true),
    },
    navigation: s.navigation,
  };
}
