import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTraceroute } from '../globalping';

// Fixtures are real Globalping responses written by scripts/capture-fixtures.mjs.
interface Fixture {
  readonly raw: { results: { result: Record<string, unknown> }[] } & Record<string, unknown>;
}

function load(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/${name}.json`, import.meta.url), 'utf8')) as Fixture;
}

describe('parseTraceroute, one probe fixture', () => {
  const f = load('globalping-traceroute-1probe');
  const r = parseTraceroute(f.raw);

  it('maps every result and every hop', () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.results.length).toBe(r.value.probesCount);
    const trace = r.value.results[0];
    expect(trace?.hops.length).toBe(10);
    expect(trace?.hops.map((h) => h.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(trace?.probe.asn).toBe(36352);
  });

  it('hop 3 timed out with null RTTs, and keeps no address', () => {
    const hop = r.ok ? r.value.results[0]?.hops[2] : undefined;
    expect(hop).toMatchObject({ timedOut: true, rttAvgMs: null, rttMinMs: null, rttMaxMs: null, address: null, rttMs: [] });
  });

  it('RTT summary equals a hand calculation (hop 1: 14.602 and 14.518)', () => {
    const hop = r.ok ? r.value.results[0]?.hops[0] : undefined;
    expect(hop?.rttMs).toEqual([14.602, 14.518]);
    expect(hop?.rttAvgMs).toBe(14.6); // (14.602 + 14.518) / 2 = 14.560, rounded to 0.1
    expect(hop?.rttMinMs).toBe(14.518);
    expect(hop?.rttMaxMs).toBe(14.602);
  });

  it('does not smooth: hop 9 (30.8 ms) stays lower than hop 8 (47.7 ms)', () => {
    const hops = r.ok ? r.value.results[0]?.hops : undefined;
    expect(hops?.[8]?.rttAvgMs).toBe(30.8);
    expect(hops?.[7]?.rttAvgMs).toBe(47.7);
  });

  it('marks the private hop 2 as private, never gives it an ASN, and leaves public hops unresolved', () => {
    const hops = r.ok ? r.value.results[0]?.hops : undefined;
    expect(hops?.[1]).toMatchObject({ address: '10.9.10.137', asnStatus: 'private', asn: null, asns: [] });
    expect(hops?.[3]).toMatchObject({ asnStatus: 'unresolved', asn: null });
  });

  it('keeps the probe ASN off the hops', () => {
    const hops = r.ok ? r.value.results[0]?.hops : undefined;
    expect(hops?.some((h) => h.asn === 36352)).toBe(false);
  });
});

describe('parseTraceroute, three probe fixture', () => {
  const f = load('globalping-traceroute-3probes');
  const r = parseTraceroute(f.raw);

  it('has one trace per probe in the API order, with matching hop counts', () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.results.length).toBe(r.value.probesCount);
    expect(r.value.results.map((t) => t.probe.country)).toEqual(f.raw.results.map((x) => (x as unknown as { probe: { country: string } }).probe.country));
    r.value.results.forEach((t, i) => {
      const rawHops = f.raw.results[i]?.result['hops'] as unknown[];
      expect(t.hops.length).toBe(rawHops.length);
    });
  });
});

describe('parseTraceroute, mutated fixtures', () => {
  it('mutated fixture: probe 2 failed keeps probes 1 and 3 and gives probe 2 an empty hops list', () => {
    const f = load('globalping-traceroute-3probes');
    const results = f.raw.results.map((x, i) =>
      i === 1 ? { ...x, result: { status: 'failed', rawOutput: 'mutated fixture: probe failed' } } : x,
    );
    const r = parseTraceroute({ ...f.raw, title: 'mutated fixture: probe 2 failed', results });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.results.map((t) => t.status)).toEqual(['finished', 'failed', 'finished']);
    expect(r.value.results[1]?.hops).toEqual([]);
    expect(r.value.results[1]?.rawOutput).toBe('mutated fixture: probe failed');
    expect(r.value.results[0]?.hops.length).toBeGreaterThan(0);
    expect(r.value.results[2]?.hops.length).toBeGreaterThan(0);
  });

  it('mutated fixture: results [] on a finished measurement is a schema error', () => {
    const f = load('globalping-traceroute-1probe');
    const r = parseTraceroute({ ...f.raw, title: 'mutated fixture: no results', results: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('schema');
  });

  it('rejects non-objects without throwing', () => {
    for (const v of [null, 1, 'x', [], undefined]) expect(parseTraceroute(v).ok).toBe(false);
  });
});
