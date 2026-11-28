// Feature: floor2-gameplay, Property 1: The rules engine gives exactly the verdict of the three-signal rules
// Node only. Made-up metrics are "constructed" and never shown as telemetry.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FLOOR2_CONFIG } from '../config';
import type { MetricsProblem, SignalMetrics } from '../metrics';
import { decideVerdict } from '../rules';
import type { Verdict } from '../rules';

const CFG = FLOOR2_CONFIG;
const RUNS = { numRuns: 200 };

function metricsFromDrop(drop: number, baseline = 1000): SignalMetrics {
  const sustainedLow = baseline * (1 - drop);
  return { baseline, sustainedLow, pct: Math.round((100 * sustainedLow) / baseline), drop };
}

type Input = number | MetricsProblem;
const toMetrics = (x: Input): SignalMetrics | MetricsProblem => (typeof x === 'number' ? metricsFromDrop(x) : x);

/** The rule table of design.md, written out separately from rules.ts. A string input is a missing signal. */
function expected(b: Input, p: Input, t: Input): Verdict {
  if (typeof b === 'string' || typeof p === 'string') return 'inconclusive';
  // Firewall needs only bgp and ping-slash24.
  if (p > 0.5 && b <= 0.15) return 'firewall';
  if (typeof t === 'string') return 'inconclusive';
  if (b > 0.5 && p > 0.5 && t > 0.5) return 'power-cut';
  if (b > 0.5 && p > 0.5 && t <= 0.25) return 'broken-route';
  return 'inconclusive';
}

const drop = fc.double({ min: 0, max: 1, noNaN: true });
// Values on and next to every boundary (0.15, 0.25, 0.50), so strict and inclusive comparisons are exercised.
const edge = fc.constantFrom(0, 0.14, 0.15, 0.16, 0.24, 0.25, 0.26, 0.49, 0.5, 0.51, 1);
const value = fc.oneof(drop, edge);
const maybeMissing = fc.oneof({ weight: 5, arbitrary: value }, { weight: 1, arbitrary: fc.constantFrom<MetricsProblem>('no-baseline', 'no-event-data', 'no-signal') });

describe('rules engine, Property 1', () => {
  it('gives exactly the rule-table verdict, with any signal possibly missing (constructed metrics)', () => {
    fc.assert(
      fc.property(maybeMissing, maybeMissing, maybeMissing, (b, p, t) => {
        const d = decideVerdict(toMetrics(b), toMetrics(p), toMetrics(t), CFG);
        expect(d.verdict).toBe(expected(b, p, t));
      }),
      RUNS,
    );
  });

  it('returns a non-inconclusive verdict only when the signals it needs are present (constructed metrics)', () => {
    fc.assert(
      fc.property(maybeMissing, maybeMissing, maybeMissing, (b, p, t) => {
        const d = decideVerdict(toMetrics(b), toMetrics(p), toMetrics(t), CFG);
        const bp = typeof b === 'number' && typeof p === 'number';
        if (d.verdict === 'firewall') expect(bp).toBe(true);
        if (d.verdict === 'power-cut' || d.verdict === 'broken-route') expect(bp && typeof t === 'number').toBe(true);
      }),
      RUNS,
    );
  });

  it('is baseline-relative: scaling a signal baseline and low by one factor keeps the verdict (constructed)', () => {
    fc.assert(
      fc.property(value, value, value, fc.double({ min: 0.001, max: 1000, noNaN: true }), (b, p, t, k) => {
        const plain = decideVerdict(metricsFromDrop(b, 1000), metricsFromDrop(p, 1000), metricsFromDrop(t, 1000), CFG);
        const scaled = decideVerdict(metricsFromDrop(b, 1000 * k), metricsFromDrop(p, 1000 / k), metricsFromDrop(t, 1000 * k), CFG);
        expect(scaled.verdict).toBe(plain.verdict);
      }),
      RUNS,
    );
  });

  it('returns the input metrics unchanged and a branch that matches the verdict (constructed)', () => {
    fc.assert(
      fc.property(value, value, value, (b, p, t) => {
        const bgp = metricsFromDrop(b);
        const probing = metricsFromDrop(p);
        const telescope = metricsFromDrop(t);
        const d = decideVerdict(bgp, probing, telescope, CFG);
        expect(d.bgp).toBe(bgp);
        expect(d.probing).toBe(probing);
        expect(d.telescope).toBe(telescope);
        expect(d.branch).toBe(d.verdict === 'inconclusive' ? 'none' : d.verdict);
        expect(d.reason).toBe(d.verdict === 'inconclusive' ? 'no-rule-matched' : null);
      }),
      RUNS,
    );
  });
});

describe('rules engine, one input per verdict (constructed)', () => {
  const v = (b: Input, p: Input, t: Input): Verdict => decideVerdict(toMetrics(b), toMetrics(p), toMetrics(t), CFG).verdict;

  it('Power Cut: all three drops over 50% (constructed)', () => {
    expect(v(0.94, 0.98, 0.91)).toBe('power-cut');
  });
  it('Broken Route: bgp and probing over 50%, telescope 25% or less (constructed)', () => {
    expect(v(0.94, 0.98, 0.05)).toBe('broken-route');
  });
  it('Firewall: probing over 50%, bgp 15% or less (constructed)', () => {
    expect(v(0.05, 0.98, 0.2)).toBe('firewall');
  });
  it('Inconclusive: nothing matches (constructed)', () => {
    expect(v(0.3, 0.3, 0.3)).toBe('inconclusive');
  });
});

describe('rules engine, boundaries (constructed)', () => {
  const v = (b: number, p: number, t: number): Verdict => decideVerdict(metricsFromDrop(b), metricsFromDrop(p), metricsFromDrop(t), CFG).verdict;

  it('0.50 is not over 50%: bgp 0.50 is no Power Cut and no Broken Route', () => {
    expect(v(0.5, 0.9, 0.9)).toBe('inconclusive');
    expect(v(0.51, 0.9, 0.9)).toBe('power-cut');
    expect(v(0.9, 0.5, 0.9)).toBe('inconclusive');
    expect(v(0.9, 0.9, 0.5)).toBe('inconclusive');
  });
  it('0.25 telescope is still Broken Route, 0.26 falls in the gap', () => {
    expect(v(0.9, 0.9, 0.25)).toBe('broken-route');
    expect(v(0.9, 0.9, 0.26)).toBe('inconclusive');
  });
  it('gap zone: telescope above 0.25 up to 0.50 inclusive is Inconclusive', () => {
    expect(v(0.9, 0.9, 0.3)).toBe('inconclusive');
    expect(v(0.9, 0.9, 0.5)).toBe('inconclusive');
  });
  it('0.15 bgp is still Firewall, 0.16 is not; probing 0.50 is not enough', () => {
    expect(v(0.15, 0.9, 0.1)).toBe('firewall');
    expect(v(0.16, 0.9, 0.1)).toBe('inconclusive');
    expect(v(0.1, 0.5, 0.1)).toBe('inconclusive');
    expect(v(0.1, 0.51, 0.1)).toBe('firewall');
  });
});

describe('rules engine, missing signals (constructed)', () => {
  const m = metricsFromDrop;
  const run = (b: SignalMetrics | MetricsProblem, p: SignalMetrics | MetricsProblem, t: SignalMetrics | MetricsProblem) =>
    decideVerdict(b, p, t, CFG);

  it('a missing bgp is Inconclusive, even when the other two look like a Firewall', () => {
    const d = run('no-signal', m(0.98), m(0.1));
    expect(d.verdict).toBe('inconclusive');
    expect(d.reason).toBe('no-signal');
  });
  it('a missing ping-slash24 is Inconclusive', () => {
    const d = run(m(0.94), 'no-event-data', m(0.91));
    expect(d.verdict).toBe('inconclusive');
    expect(d.reason).toBe('no-event-data');
  });
  it('a missing telescope is Inconclusive for Power Cut and Broken Route inputs', () => {
    expect(run(m(0.94), m(0.98), 'no-baseline').verdict).toBe('inconclusive');
    expect(run(m(0.94), m(0.98), 'no-baseline').reason).toBe('no-baseline');
  });
  it('a missing telescope still gives Firewall for a Firewall input', () => {
    const d = run(m(0.05), m(0.98), 'no-signal');
    expect(d.verdict).toBe('firewall');
    expect(d.telescope).toBeNull();
    expect(d.reason).toBeNull();
  });
});
