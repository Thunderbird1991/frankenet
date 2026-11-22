// Feature: floor1-gameplay, Property 3: One corridor per finished probe and one lantern and card per hop
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseTraceroute } from '../../../adapters/globalping';
import type { ProbeStatus, ProbeTrace, TraceHop, TracerouteMeasurement } from '../../../adapters/globalping';
import fixture from '../../../adapters/__fixtures__/globalping-traceroute-3probes.json';
import { END_Z, LANTERNS_PER_CORRIDOR, NORTH_Z, corridorLayout } from '../layout';
import { buildCorridorModels } from '../corridorModel';

const hopArb = (index: number): fc.Arbitrary<TraceHop> =>
  fc.oneof(
    fc.constant<TraceHop>({
      index, address: null, hostname: null, rttMs: [], rttAvgMs: null, rttMinMs: null, rttMaxMs: null,
      timedOut: true, asn: null, asns: [], asnStatus: 'unresolved',
    }),
    fc.double({ min: 0, max: 400, noNaN: true }).map(
      (rtt): TraceHop => ({
        index, address: `192.0.2.${index % 250}`, hostname: null, rttMs: [rtt], rttAvgMs: rtt, rttMinMs: rtt, rttMaxMs: rtt,
        timedOut: false, asn: null, asns: [], asnStatus: 'unresolved',
      }),
    ),
  );

const probeArb: fc.Arbitrary<ProbeTrace> = fc
  .record({
    status: fc.constantFrom<ProbeStatus>('finished', 'finished', 'failed', 'offline', 'in-progress'),
    hopCount: fc.integer({ min: 0, max: 20 }),
    city: fc.constantFrom('Singapore', ''),
  })
  .chain(({ status, hopCount, city }) =>
    fc.tuple(...Array.from({ length: hopCount }, (_, i) => hopArb(i + 1))).map(
      (hops): ProbeTrace => ({
        probe: { continent: 'AS', country: 'SG', state: null, city, asn: 64500, network: 'Test', latitude: 0, longitude: 0, tags: [] },
        status,
        resolvedAddress: null,
        hops: status === 'finished' ? hops : [],
        rawOutput: '',
      }),
    ),
  );

const measurementArb: fc.Arbitrary<TracerouteMeasurement> = fc.array(probeArb, { minLength: 0, maxLength: 3 }).map((results) => ({
  measurementId: 'm', target: '1.1.1.1', status: 'finished', probesCount: results.length, createdAt: '2026-01-01T00:00:00.000Z',
  results, rateLimitRemaining: null,
}));

function expectComplete(m: TracerouteMeasurement): void {
  const usable = m.results.filter((r) => r.status === 'finished' && r.hops.length >= 1).slice(0, 3);
  const models = buildCorridorModels(m);
  expect(models.length).toBe(usable.length);
  expect(models.length).toBeLessThanOrEqual(3);
  models.forEach((model, i) => {
    const trace = usable[i] as ProbeTrace;
    expect(model.letter).toBe(['a', 'b', 'c'][i]);
    expect(model.hops).toBe(trace.hops);
    // One card (and so one lantern) per hop, in hop order. Nothing is dropped.
    expect(model.cards.length).toBe(trace.hops.length);
    expect(model.cards.map((c) => c.hop)).toEqual(trace.hops.map((h) => h.index));
    // One lantern position per hop, in hop order from the archway (decreasing z), inside the corridor.
    const lanterns = corridorLayout(model.hops.length, model.letter);
    expect(lanterns.length).toBe(trace.hops.length);
    lanterns.forEach((p, k) => {
      expect(p[2]).toBeLessThan(NORTH_Z);
      expect(p[2]).toBeGreaterThan(END_Z);
      if (k > 0) expect(p[2]).toBeLessThan((lanterns[k - 1] as readonly number[])[2] as number);
    });
  });
}

describe('buildCorridorModels', () => {
  it('keeps every hop of the real 3-probe fixture', () => {
    const parsed = parseTraceroute(fixture.raw);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expectComplete(parsed.value);
    expect(buildCorridorModels(parsed.value).length).toBeGreaterThan(0);
  });

  it('keeps every hop when a probe has more hops than the greybox lanterns', () => {
    const many: TracerouteMeasurement = fc.sample(measurementArb, 1)[0] as TracerouteMeasurement;
    expect(many).toBeDefined();
    const trace: ProbeTrace = {
      ...(fc.sample(probeArb, 1)[0] as ProbeTrace),
      status: 'finished',
      hops: fc.sample(fc.tuple(...Array.from({ length: LANTERNS_PER_CORRIDOR + 6 }, (_, i) => hopArb(i + 1))), 1)[0] as TraceHop[],
    };
    const models = buildCorridorModels({ ...many, results: [trace] });
    expect(models[0]?.cards.length).toBe(LANTERNS_PER_CORRIDOR + 6);
    expect(corridorLayout(models[0]?.hops.length ?? 0, 'a').length).toBe(LANTERNS_PER_CORRIDOR + 6);
    expect(corridorLayout(LANTERNS_PER_CORRIDOR, 'a').length).toBe(LANTERNS_PER_CORRIDOR);
  });

  it('builds one card per hop for any measurement (0 to 20 hops, 0 to 3 probes)', () => {
    fc.assert(fc.property(measurementArb, (m) => { expectComplete(m); }), { numRuns: 200 });
  });
});
