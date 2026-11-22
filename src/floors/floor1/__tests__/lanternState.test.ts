// Feature: floor1-gameplay, Property 2: Lantern state mapping
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lanternState } from '../corridorModel';

const hop = (rttAvgMs: number | null, timedOut = false): { rttAvgMs: number | null; timedOut: boolean } => ({ rttAvgMs, timedOut });
const RUNS = { numRuns: 200 };

describe('lanternState', () => {
  it('is steady for any RTT under 50 ms', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 49.999, noNaN: true }), (rtt) => lanternState(hop(rtt)) === 'steady'),
      RUNS,
    );
  });

  it('is flicker at 50, 100 and 150 ms and for any RTT from 50 to 150', () => {
    for (const rtt of [50, 100, 150]) expect(lanternState(hop(rtt))).toBe('flicker');
    fc.assert(
      fc.property(fc.double({ min: 50, max: 150, noNaN: true }), (rtt) => lanternState(hop(rtt)) === 'flicker'),
      RUNS,
    );
  });

  it('is strobe for any RTT over 150 ms', () => {
    fc.assert(
      fc.property(fc.double({ min: 150.001, max: 100000, noNaN: true }), (rtt) => lanternState(hop(rtt)) === 'strobe'),
      RUNS,
    );
  });

  it('is dark for any hop that timed out, whatever its RTT field holds', () => {
    fc.assert(
      fc.property(fc.option(fc.double({ min: 0, max: 1000, noNaN: true }), { nil: null }), (rtt) => lanternState(hop(rtt, true)) === 'dark'),
      RUNS,
    );
  });
});
