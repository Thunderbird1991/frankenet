// Every tuning value of Floor 2 (Seance Ward). Pure data: no DOM, no Three.js.
// The three-signal drop boundaries (0.50, 0.25, 0.15) are the project owner's rules, see the floor2-gameplay spec.

export const FLOOR2_CONFIG = {
  window: {
    baselineSeconds: 43_200,
    maxEventSeconds: 86_400,
    /** The series step the verdict is computed at. The verdict depends on it, so it is fixed. */
    stepSeconds: 1_800,
    /** A returned series with a larger step is not used (verdict not stable above this). */
    maxStepSeconds: 3_600,
  },
  rules: {
    minBaselinePoints: 6,
    sustainSeconds: 3_600,
    powerBgpDrop: 0.5,
    powerProbeDrop: 0.5,
    powerTelescopeDrop: 0.5,
    brokenBgpDrop: 0.5,
    brokenProbeDrop: 0.5,
    brokenTelescopeDrop: 0.25,
    firewallProbeDrop: 0.5,
    firewallBgpDrop: 0.15,
  },
  selection: { maxCandidates: 3, timeoutSeconds: 20, eventDays: 7, datasources: ['bgp', 'ping-slash24', 'merit-nt'] },
  /** The planchette moves in `steps` stepped jumps over `seconds` (normal play). The Judge Tour uses `tour.slideEnd`. */
  slide: { steps: 8, seconds: 3 },
  tour: { seconds: 12, slideEnd: 4, readEnd: 6, cardEnd: 9 },
} as const;

export type Floor2Config = typeof FLOOR2_CONFIG;
/** The parts the pure layer reads. Tests may pass a modified copy. */
export interface MetricsConfig {
  readonly window: { readonly maxStepSeconds: number };
  readonly rules: { readonly minBaselinePoints: number; readonly sustainSeconds: number };
}
export interface RulesConfig {
  readonly rules: {
    readonly powerBgpDrop: number;
    readonly powerProbeDrop: number;
    readonly powerTelescopeDrop: number;
    readonly brokenBgpDrop: number;
    readonly brokenProbeDrop: number;
    readonly brokenTelescopeDrop: number;
    readonly firewallProbeDrop: number;
    readonly firewallBgpDrop: number;
  };
}
