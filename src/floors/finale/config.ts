import { TITLE } from '../../ui/strings';

/** Every tuning value of the Finale. Tests read these, they never repeat the numbers. */
export const FINALE_CONFIG = Object.freeze({
  // No calmSeconds. The possession starts at the later of calm.minSeconds and the finder settling.
  // Calm is at least calm.minSeconds and at most finder.deadlineSeconds.
  calm: { minSeconds: 8, explainAtSeconds: 0, notLiveRateLineAtSeconds: 5, heartThumpSeconds: 4 },
  /**
   * The breathing loop speeds up with the RIS Live update rate: normal speed at `slowUpdatesPerMinute` or below,
   * 1.25 times at `fastUpdatesPerMinute` or above, in a straight line between. Starting values, to tune by ear.
   */
  breathing: { slowUpdatesPerMinute: 300, fastUpdatesPerMinute: 1800, maxSpeed: 1.25 },
  finder: {
    deadlineSeconds: 30,
    callIntervalSeconds: 1,
    maxInFlight: 4,
    queueSize: 64,
    maxConsecutiveFailures: 5,
    liveWaitSeconds: 5,
    callTimeoutMs: 10_000,
  },
  rate: { windowSeconds: 5, sampleEverySeconds: 1 },
  pulse: { amplitude: 0.06, holdSteps: 3, idleSeconds: 2 },
  glow: { rest: 0.3, peak: 1, minTransitionSeconds: 0.333, holdTicks: 6, minDwellTicks: 4 },
  lever: { holdSeconds: 2 },
  exorcism: { seconds: 2 },
  strap: { breakSeconds: 0.5 },
  badEnding: { lightsOutSeconds: 2 },
  dawn: { letterSeconds: 0.5, cuesSeconds: [0, 6, 15, 22], sign: TITLE.name, tickerCapacity: 12, cameraRiseSteps: 4 },
  tour: { dawnScale: 0.5, grimoireAt: 3, chooseAt: 8, closeAt: 8.5, holdAt: 9, autopsyBy: 25 },
  /** Starting values, to tune after a play test. */
  rank: {
    exorcist: { maxMistakes: 0, maxSeconds: 360 },
    surgeon: { maxMistakes: 1, maxSeconds: 480 },
    resident: { maxMistakes: 2, maxSeconds: 600 },
  },
  trace: { width: 128, height: 64, seed: 0xf1a1, recentPulses: 8 },
  maxMistakesPerAttempt: 3,
} as const);

export type FinaleConfig = typeof FINALE_CONFIG;
export type FinderConfig = FinaleConfig['finder'];
export type RankConfig = FinaleConfig['rank'];
export type GlowConfig = FinaleConfig['glow'];
