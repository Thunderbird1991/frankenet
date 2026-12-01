// Tunables of Possessed Mode. See .kiro/specs/possessed-mode/design.md.

export const POSSESSED_CONFIG = {
  /** At most `cap` announced prefixes are validated and shown. Validation runs `validateConcurrency` at a time. */
  announced: { cap: 20, validateConcurrency: 4 },
  chart: { days: 7, maxPoints: 168 },
  lantern: { defaultRegion: 'SG' as const },
} as const;
