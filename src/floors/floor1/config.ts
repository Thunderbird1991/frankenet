import type { TracerouteQuery } from '../../adapters/globalping';

/** Every tuning value of Floor 1. The numbers are the defaults of the requirements. */
export const TARGETS = ['1.1.1.1', '8.8.8.8', '9.9.9.9'] as const;
export type Target = (typeof TARGETS)[number];
export const DEFAULT_TARGET: Target = '1.1.1.1';

/** Globalping "magic" location. Verified in docs/AGENT_CATCHES.md (task 1.1). */
export const PROBE_MAGIC = 'SG';
export const PROBE_LIMIT = 3;

/** One definition, used by the Prologue prefetch, the Floor1 controller and the snapshot capture script. */
export const TRACEROUTE_QUERY = (target: Target): TracerouteQuery => ({
  target,
  locations: [{ magic: PROBE_MAGIC }],
  limit: PROBE_LIMIT,
});

export function isTarget(v: unknown): v is Target {
  return typeof v === 'string' && (TARGETS as readonly string[]).includes(v);
}

export const FLOOR1_CONFIG = Object.freeze({
  /** Lantern thresholds in ms: under `steadyBelowMs` steady, up to and including `flickerUpToMs` flicker, above that strobe. */
  rtt: { steadyBelowMs: 50, flickerUpToMs: 150 },
  hopCard: { showDistance: 2.5 },
  doctor: { nearDistance: 2.5 },
  flash: { pulseMaxChangesPerSecond: 1 },
  tour: {
    /** From the start of the camera flight to the end of the floor. */
    seconds: 15,
    loadingTimeoutSeconds: 8,
    hallPauseSeconds: 2,
    endPauseSeconds: 1,
  },
} as const);

export type Floor1TourConfig = typeof FLOOR1_CONFIG.tour;
