import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RisStatus } from '../../../adapters';
import { FINALE_CONFIG } from '../config';
import { UpdateRateMeter, updatesPerMinute } from '../rateMeter';
import type { RateSample } from '../rateMeter';

// Real rrc00 capture. The received counts below are derived from its frame offsets.
const fixture = JSON.parse(
  readFileSync(new URL('../../../adapters/__fixtures__/ris-live-rrc00-60s.json', import.meta.url), 'utf8'),
) as { raw: { frames: { offsetMs: number }[] } };
const OFFSETS = fixture.raw.frames.map((f) => f.offsetMs);
const SPAN = (OFFSETS[OFFSETS.length - 1] as number) - (OFFSETS[0] as number);

/** Frames of the real capture received up to `tMs` after its first frame. */
function receivedAt(tMs: number): number {
  const t = (OFFSETS[0] as number) + Math.min(tMs, SPAN);
  let n = 0;
  while (n < OFFSETS.length && (OFFSETS[n] as number) <= t) n++;
  return n;
}

const STATUSES: RisStatus[] = ['idle', 'connecting', 'live', 'replay', 'error', 'closed'];
const WINDOW = FINALE_CONFIG.rate.windowSeconds;

const stepArb = fc.record({
  dtMs: fc.integer({ min: 200, max: 3000 }),
  status: fc.constantFrom(...STATUSES, 'live' as RisStatus, 'live' as RisStatus),
  bumpReconnect: fc.boolean(),
});

function build(steps: { dtMs: number; status: RisStatus; bumpReconnect: boolean }[]): RateSample[] {
  const out: RateSample[] = [];
  let at = 0;
  let reconnects = 0;
  for (const s of steps) {
    at += s.dtMs;
    if (s.bumpReconnect && s.status === 'live') reconnects++;
    out.push({ atMs: at, received: receivedAt(at), status: s.status, reconnects });
  }
  return out;
}

/** Independent reference: the last window closed inside the current unbroken live run. */
function reference(samples: RateSample[]): number | null {
  let value: number | null = null;
  let startIdx = -1;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] as RateSample;
    if (s.status !== 'live') {
      startIdx = -1;
      value = null;
      continue;
    }
    if (startIdx < 0 || (samples[startIdx] as RateSample).reconnects !== s.reconnects) {
      startIdx = i;
      continue;
    }
    const a = samples[startIdx] as RateSample;
    const seconds = (s.atMs - a.atMs) / 1000;
    if (seconds >= WINDOW) {
      value = Math.max(0, Math.round(((s.received - a.received) * 60) / seconds));
      startIdx = i;
    }
  }
  return value;
}

describe('rate meter', () => {
  it('uses real fixture counts', () => {
    expect(OFFSETS.length).toBeGreaterThan(100);
  });

  // Feature: finale-gameplay, Property 2: Honest updates per minute
  it('Property 2: value() is honest for any status sequence', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 60 }), (steps) => {
        const samples = build(steps);
        const meter = new UpdateRateMeter(WINDOW);
        samples.forEach((s, i) => {
          meter.sample(s);
          const v = meter.value();
          if (s.status !== 'live') expect(v).toBeNull();
          expect(v).toBe(reference(samples.slice(0, i + 1)));
          if (v !== null) {
            expect(Number.isInteger(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(0);
          }
        });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 2: Honest updates per minute
  it('Property 2: updatesPerMinute is null unless both ends are live, and rounds as specified', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STATUSES),
        fc.constantFrom(...STATUSES),
        fc.integer({ min: 0, max: 40_000 }),
        fc.integer({ min: 1000, max: 20_000 }),
        (sa, sb, t0, len) => {
          const a: RateSample = { atMs: t0, received: receivedAt(t0), status: sa, reconnects: 0 };
          const b: RateSample = { atMs: t0 + len, received: receivedAt(t0 + len), status: sb, reconnects: 0 };
          const v = updatesPerMinute(a, b, len / 1000);
          if (sa !== 'live' || sb !== 'live') {
            expect(v).toBeNull();
          } else {
            expect(v).toBe(Math.round(((b.received - a.received) * 60) / (len / 1000)));
          }
          const c: RateSample = { ...b, status: 'live', reconnects: 1 };
          expect(updatesPerMinute({ ...a, status: 'live' }, c, len / 1000)).toBeNull();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('rounds halves up', () => {
    const a: RateSample = { atMs: 0, received: 0, status: 'live', reconnects: 0 };
    // 5 updates in 120 s is 2.5 per minute, which rounds to 3.
    expect(updatesPerMinute(a, { ...a, atMs: 120_000, received: 5 }, 120)).toBe(3);
  });
});
