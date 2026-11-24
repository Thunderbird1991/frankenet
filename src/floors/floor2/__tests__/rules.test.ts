// Feature: floor2-gameplay, Property 1: The rules engine gives exactly the verdict of the rules
// Node only. Made-up metrics are "constructed" and never shown as telemetry.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FLOOR2_CONFIG } from '../config';
import type { SignalMetrics } from '../metrics';
import { decideVerdict } from '../rules';
import type { Branch, Verdict } from '../rules';

const CFG = FLOOR2_CONFIG;
const RUNS = { numRuns: 200 };

function metricsFromDrop(drop: number, baseline = 1000): SignalMetrics {
  const sustainedLow = baseline * (1 - drop);
  return { baseline, sustainedLow, pct: Math.round((100 * sustainedLow) / baseline), drop };
}

/** The rule table of design.md, written out separately from rules.ts. */
function expected(b: number, p: number): { verdict: Verdict; branch: Branch } {
  if (p > 0.5 && b > 0.5 && b < 0.9) return { verdict: 'power-cut', branch: 'both-down' };
  if (p > 0.5 && b < 0.15) return { verdict: 'firewall', branch: 'routes-up-hosts-down' };
  if (b > 0.4 && p < 0.3) return { verdict: 'broken-route', branch: 'routes-down-hosts-up' };
  if (b >= 0.9 && p > 0.5) return { verdict: 'broken-route', branch: 'routes-gone' };
  return { verdict: 'inconclusive', branch: 'none' };
}

const drop = fc.double({ min: 0, max: 1, noNaN: true });
// Values on and next to every boundary, so strict inequalities are exercised.
const edge = fc.constantFrom(0, 0.14, 0.15, 0.16, 0.29, 0.3, 0.31, 0.4, 0.41, 0.49, 0.5, 0.51, 0.89, 0.9, 0.91, 1);

describe('rules engine, Property 1', () => {
  it('gives exactly the verdict and branch of the rule table (constructed metrics)', () => {
    fc.assert(
      fc.property(fc.oneof(drop, edge), fc.oneof(drop, edge), (b, p) => {
        const d = decideVerdict(metricsFromDrop(b), metricsFromDrop(p), CFG);
        const e = expected(b, p);
        expect(d.verdict).toBe(e.verdict);
        expect(d.branch).toBe(e.branch);
        expect(d.reason).toBe(e.verdict === 'inconclusive' ? 'no-rule-matched' : null);
      }),
      RUNS,
    );
  });

  it('returns the input metrics unchanged (constructed)', () => {
    fc.assert(
      fc.property(drop, drop, (b, p) => {
        const bgp = metricsFromDrop(b);
        const probing = metricsFromDrop(p);
        const d = decideVerdict(bgp, probing, CFG);
        expect(d.bgp).toBe(bgp);
        expect(d.probing).toBe(probing);
      }),
      RUNS,
    );
  });

  it('does not change when a signal baseline and sustained low are scaled by one factor (constructed)', () => {
    fc.assert(
      fc.property(drop, drop, fc.double({ min: 0.001, max: 1e6, noNaN: true }), (b, p, k) => {
        const plain = decideVerdict(metricsFromDrop(b, 1000), metricsFromDrop(p, 1000), CFG);
        // Same drops, different absolute levels, as long as each signal is scaled consistently.
        const scaled = decideVerdict(metricsFromDrop(b, 1000 * k), metricsFromDrop(p, 1000 / k), CFG);
        expect(scaled.verdict).toBe(plain.verdict);
        expect(scaled.branch).toBe(plain.branch);
      }),
      RUNS,
    );
  });

  it('is inconclusive when a signal is missing, with the reason', () => {
    const ok = metricsFromDrop(0.95);
    for (const problem of ['no-baseline', 'no-event-data', 'no-signal', 'bad-step'] as const) {
      for (const [bgp, probing] of [
        [problem, ok],
        [ok, problem],
        [problem, problem],
      ] as const) {
        const d = decideVerdict(bgp, probing, CFG);
        expect(d.verdict).toBe('inconclusive');
        expect(d.branch).toBe('none');
        expect(d.reason).toBe(problem);
      }
    }
  });

  it('constructed boundary: BGP drop 0.90 with probing over 0.50 is routes-gone, just under is power-cut', () => {
    const probing = metricsFromDrop(0.99);
    const atGone = decideVerdict(metricsFromDrop(0.9), probing, CFG);
    expect(atGone.verdict).toBe('broken-route');
    expect(atGone.branch).toBe('routes-gone');
    const under = decideVerdict(metricsFromDrop(0.8999), probing, CFG);
    expect(under.verdict).toBe('power-cut');
    expect(under.branch).toBe('both-down');
  });

  it('constructed boundaries are strict at 0.15, 0.30, 0.40 and 0.50', () => {
    const v = (b: number, p: number): Verdict => decideVerdict(metricsFromDrop(b), metricsFromDrop(p), CFG).verdict;
    expect(v(0.15, 0.9)).toBe('inconclusive'); // firewall needs BGP drop under 0.15
    expect(v(0.1499, 0.9)).toBe('firewall');
    expect(v(0.5, 0.9)).toBe('inconclusive'); // power needs BGP drop over 0.50
    expect(v(0.5001, 0.9)).toBe('power-cut');
    expect(v(0.6, 0.5)).toBe('inconclusive'); // probing drop must be over 0.50
    expect(v(0.6, 0.5001)).toBe('power-cut');
    expect(v(0.4, 0.1)).toBe('inconclusive'); // broken route needs BGP drop over 0.40
    expect(v(0.4001, 0.1)).toBe('broken-route');
    expect(v(0.6, 0.3)).toBe('inconclusive'); // and probing drop under 0.30
    expect(v(0.6, 0.2999)).toBe('broken-route');
  });
});
