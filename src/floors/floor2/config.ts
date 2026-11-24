// Every tuning value of Floor 2 (Seance Ward). Pure data: no DOM, no Three.js.
// `goneBgpDrop` is a placeholder. It is checked against real two-signal events, see docs/AGENT_CATCHES.md.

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
    powerProbeDrop: 0.5,
    powerBgpDrop: 0.5,
    goneBgpDrop: 0.9,
    firewallProbeDrop: 0.5,
    firewallBgpDrop: 0.15,
    brokenBgpDrop: 0.4,
    brokenProbeDrop: 0.3,
  },
  selection: { maxCandidates: 3, timeoutSeconds: 20, eventDays: 7, datasources: ['bgp', 'ping-slash24'] },
  // Slide spots are added with the Map_Plane layout (visuals task).
  slide: { steps: 8 },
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
    readonly powerProbeDrop: number;
    readonly powerBgpDrop: number;
    readonly goneBgpDrop: number;
    readonly firewallProbeDrop: number;
    readonly firewallBgpDrop: number;
    readonly brokenBgpDrop: number;
    readonly brokenProbeDrop: number;
  };
}
