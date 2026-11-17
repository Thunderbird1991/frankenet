import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FINALE_CONFIG } from '../config';
import { FinderHarness, REJECTED_CALL, replyOf } from './finderHarness';
import type { Behaviour } from './finderHarness';
import { INVALID_FIXTURES, NOT_FOUND, REAL_UPDATES, VALID } from './realPossessions';

const F = FINALE_CONFIG.finder;
const DEADLINE_MS = F.deadlineSeconds * 1000;
const INTERVAL_MS = F.callIntervalSeconds * 1000;

/** Tick times: cumulative steps from `start`, plus the exact moments the rules care about. */
function schedule(start: number, steps: readonly number[], extra: readonly number[], untilMs: number): number[] {
  const times = new Set<number>([start, ...extra.map((e) => start + e)]);
  let t = start;
  for (let i = 0; t < start + untilMs; i++) {
    t += steps[i % steps.length] as number;
    times.add(t);
  }
  return [...times].sort((a, b) => a - b);
}

/** Feeds two real updates per tick, so the queue never runs dry before the deadline. */
async function drive(h: FinderHarness, times: readonly number[], offerEvery = true): Promise<void> {
  let n = 0;
  for (const t of times) {
    await h.advanceTo(t);
    if (offerEvery) {
      h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
      h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
    }
    h.tick();
  }
}

const stepsArb = fc.array(fc.integer({ min: 1, max: 250 }), { minLength: 20, maxLength: 120 });
const startArb = fc.integer({ min: 0, max: 1_000_000 });

describe('finder rate limit, deadline and possession start time', () => {
  it('uses the literal values of requirement 18.6', () => {
    expect(F.callIntervalSeconds).toBe(1);
    expect(F.deadlineSeconds).toBe(30);
    expect(F.maxInFlight).toBe(4);
    expect(F.maxConsecutiveFailures).toBe(5);
    expect(F.liveWaitSeconds).toBe(5);
    expect(REAL_UPDATES.length).toBeGreaterThan(40);
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4: call spacing, maxInFlight and the deadline hold for any tick schedule and latency', async () => {
    await fc.assert(
      fc.asyncProperty(
        startArb,
        stepsArb,
        fc.array(fc.integer({ min: 0, max: 12_000 }), { minLength: 1, maxLength: 40 }),
        async (start, steps, latencies) => {
          const behave = (i: number): Behaviour => ({
            latencyMs: latencies[i % latencies.length] as number,
            // Real Valid and NotFound answers, so the finder never accepts anything.
            reply: replyOf(i % 2 === 0 ? VALID : NOT_FOUND, 'LIVE_STREAM'),
          });
          const h = new FinderHarness(start, behave);
          h.setStatus('live');
          const times = schedule(start, steps, [DEADLINE_MS - 1, DEADLINE_MS], DEADLINE_MS + 1500);
          let openAtDeadline: number | null = null;
          let callsAtDeadline = 0;
          let n = 0;
          for (const t of times) {
            await h.advanceTo(t);
            h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
            h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
            h.tick();
            if (t === start + DEADLINE_MS) {
              openAtDeadline = h.open();
              callsAtDeadline = h.calls.length;
            }
          }

          // Spacing between any two call starts.
          for (let i = 1; i < h.calls.length; i++) {
            const gap = (h.calls[i] as { startedAt: number }).startedAt - (h.calls[i - 1] as { startedAt: number }).startedAt;
            expect(gap).toBeGreaterThanOrEqual(INTERVAL_MS);
          }
          expect(h.maxOpen).toBeLessThanOrEqual(F.maxInFlight);
          expect(h.calls.length).toBeGreaterThan(0);
          for (const c of h.calls) expect(c.startedAt).toBeLessThan(start + DEADLINE_MS);

          // Exactly one report, at exactly start + 30 000 ms, tolerance 0.
          expect(h.settled.length).toBe(1);
          const only = h.settled[0] as (typeof h.settled)[number];
          expect(only.outcome).toEqual({ kind: 'gave-up', reason: 'deadline' });
          expect(only.at).toBe(start + DEADLINE_MS);
          expect(h.finder.state).toBe('gave-up');

          // Every in-flight call was aborted at that moment, and nothing started afterwards.
          expect(openAtDeadline).toBe(0);
          expect(h.calls.length).toBe(callsAtDeadline);
          for (const c of h.calls) expect(c.done || c.signal.aborted).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4: five consecutive failures give up at the moment of the fifth failure', async () => {
    await fc.assert(
      fc.asyncProperty(
        startArb,
        stepsArb,
        fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
        async (start, steps, asReject) => {
          const behave = (i: number): Behaviour => ({
            latencyMs: 0,
            reply: asReject[i % 5] ? { kind: 'reject' } : REJECTED_CALL,
          });
          const h = new FinderHarness(start, behave);
          h.setStatus('live');
          await drive(h, schedule(start, steps, [DEADLINE_MS], DEADLINE_MS + 500));
          expect(h.settled.length).toBe(1);
          const only = h.settled[0] as (typeof h.settled)[number];
          expect(only.outcome).toEqual({ kind: 'gave-up', reason: 'failures' });
          expect(h.calls.length).toBe(F.maxConsecutiveFailures);
          // Zero latency, so the fifth failure lands the instant the fifth call started.
          expect(only.at).toBe((h.calls[F.maxConsecutiveFailures - 1] as { startedAt: number }).startedAt);
          expect(only.at).toBeLessThan(start + DEADLINE_MS);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4: a stream that is not live within 5 s gives up at 5 s with no call started', async () => {
    await fc.assert(
      fc.asyncProperty(
        startArb,
        stepsArb,
        fc.constantFrom('idle', 'connecting', 'replay', 'error', 'closed'),
        async (start, steps, status) => {
          const h = new FinderHarness(start, () => ({ latencyMs: 0, reply: replyOf(VALID, 'LIVE_STREAM') }));
          h.setStatus(status);
          const liveWaitMs = F.liveWaitSeconds * 1000;
          const times = schedule(start, steps, [liveWaitMs - 1, liveWaitMs], liveWaitMs + 2000);
          let n = 0;
          for (const t of times) {
            await h.advanceTo(t);
            h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
            h.tick();
            if (t < start + liveWaitMs) expect(h.settled.length).toBe(0);
          }
          expect(h.calls.length).toBe(0);
          expect(h.finder.callsStarted).toBe(0);
          expect(h.settled.length).toBe(1);
          const only = h.settled[0] as (typeof h.settled)[number];
          expect(only.outcome).toEqual({ kind: 'gave-up', reason: 'no-live' });
          expect(only.at).toBe(start + liveWaitMs);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4: a stream that turns live before 5 s does not give up for no-live', async () => {
    await fc.assert(
      fc.asyncProperty(
        startArb,
        stepsArb,
        fc.integer({ min: 0, max: F.liveWaitSeconds * 1000 - 1 }),
        async (start, steps, liveAfterMs) => {
          const h = new FinderHarness(start, () => ({ latencyMs: 0, reply: replyOf(VALID, 'LIVE_STREAM') }));
          h.setStatus('connecting');
          const times = schedule(start, steps, [liveAfterMs, DEADLINE_MS], DEADLINE_MS + 500);
          let n = 0;
          let live = false;
          for (const t of times) {
            await h.advanceTo(t);
            if (!live && t >= start + liveAfterMs) {
              h.setStatus('live');
              live = true;
            }
            h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
            h.offer(REAL_UPDATES[n++ % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
            h.tick();
          }
          expect(h.settled.length).toBe(1);
          expect((h.settled[0] as (typeof h.settled)[number]).outcome).toEqual({ kind: 'gave-up', reason: 'deadline' });
          expect(h.calls.length).toBeGreaterThan(0);
          for (const c of h.calls) expect(c.startedAt).toBeGreaterThanOrEqual(start + liveAfterMs);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4: an accepted result is reported at the moment it is confirmed, never later', async () => {
    await fc.assert(
      fc.asyncProperty(
        startArb,
        stepsArb,
        fc.integer({ min: 0, max: 12_000 }),
        fc.constantFrom(...INVALID_FIXTURES),
        fc.integer({ min: 0, max: REAL_UPDATES.length - 1 }),
        async (start, steps, latency, fixture, which) => {
          const h = new FinderHarness(start, () => ({ latencyMs: latency, reply: replyOf(fixture, 'LIVE_STREAM') }));
          h.setStatus('live');
          const base = REAL_UPDATES[which] as (typeof REAL_UPDATES)[number];
          // A real update pointed at the real validation pair, with that one prefix announced.
          const update = { ...base, originAsn: fixture.validation.asn, announced: [fixture.validation.prefix] };
          const times = schedule(start, steps, [latency, latency + 1], 14_000);
          let offered = false;
          for (const t of times) {
            await h.advanceTo(t);
            if (!offered) {
              h.offer(update);
              offered = true;
            }
            h.tick();
          }
          expect(h.settled.length).toBe(1);
          const only = h.settled[0] as (typeof h.settled)[number];
          expect(only.outcome.kind).toBe('accepted');
          expect(h.calls.length).toBe(1);
          const call = h.calls[0] as (typeof h.calls)[number];
          expect(only.at).toBe(call.startedAt + latency);
          expect(only.at).toBeLessThan(start + DEADLINE_MS);
          expect(h.finder.state).toBe('accepted');
        },
      ),
      { numRuns: 200 },
    );
  });
});
