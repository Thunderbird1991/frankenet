// Timeout constants in milliseconds. See .kiro/specs/data-layer/design.md sections 2 and 7.1.

export const TIMEOUTS = {
  /** An uncached RIPEstat query took about 6.5 s, so 5 s would be too short. */
  RIPESTAT: 10_000,
  IODA: 12_000,
  RADAR: 8_000,
  GLOBALPING_CREATE: 10_000,
  /** Globalping probes may take up to 30 s, plus at least 10 s of client side margin. */
  GLOBALPING_TOTAL: 40_000,
  /** Measured to `ris_subscribe_ok`, not to the first update. */
  RIS_LIVE_CONNECT: 8_000,
} as const;
