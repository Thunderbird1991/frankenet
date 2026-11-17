import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ProvenanceBadge } from '../../../adapters';
import { extractCandidates } from '../candidateRules';
import type { CandidateCore } from '../candidateRules';
import { FINALE_CONFIG } from '../config';
import { FinderHarness, REJECTED_CALL, replyOf } from './finderHarness';
import type { Behaviour, FakeReply } from './finderHarness';
import { INVALID_ASN, INVALID_LENGTH, NOT_FOUND, REAL_UPDATES, RIS_PROVENANCE, VALID } from './realPossessions';
import type { RealRpki } from './realPossessions';

const F = FINALE_CONFIG.finder;
const DEADLINE_MS = F.deadlineSeconds * 1000;
type Update = (typeof REAL_UPDATES)[number];
// The real NotFound fixture queries 192.0.2.0/24 (documentation range), which the Candidate_Rules skip
// by design. So its result is delivered for a real RIS candidate instead. The finder only reads the state.
const RIS_BASE = REAL_UPDATES.find((u) => extractCandidates(u).length > 0) as Update;
const RIS_CANDIDATE = extractCandidates(RIS_BASE)[0] as CandidateCore;

interface Entry {
  readonly real: RealRpki;
  readonly update: Update;
  readonly key: string;
}

/** Four candidates: the real Valid, Invalid-asn and Invalid-length pairs, and one real RIS candidate answered NotFound. */
function entriesFor(which: number): Entry[] {
  const mk = (real: RealRpki, update: Update): Entry => ({
    real,
    update,
    key: (extractCandidates(update)[0] as CandidateCore).key,
  });
  return [
    mk(VALID, updateFor(VALID, which)),
    mk(NOT_FOUND, { ...RIS_BASE, announced: [RIS_CANDIDATE.prefix] }),
    mk(INVALID_ASN, updateFor(INVALID_ASN, which)),
    mk(INVALID_LENGTH, updateFor(INVALID_LENGTH, which)),
  ];
}
type Mode = ProvenanceBadge | 'rejected-call' | 'thrown';
const MODES: readonly Mode[] = ['LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST', 'rejected-call', 'thrown'];

function replyFor(real: RealRpki, mode: Mode): FakeReply {
  if (mode === 'rejected-call') return REJECTED_CALL;
  if (mode === 'thrown') return { kind: 'reject' };
  return replyOf(real, mode);
}

/** A real update pointed at one real query pair, with only that prefix announced. */
function updateFor(real: RealRpki, which: number): (typeof REAL_UPDATES)[number] {
  const base = REAL_UPDATES[which % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number];
  return { ...base, originAsn: real.validation.asn, announced: [real.validation.prefix] };
}

const orderArb = fc.shuffledSubarray([0, 1, 2, 3], { minLength: 4, maxLength: 4 });
const modesArb = fc.array(fc.constantFrom(...MODES), { minLength: 4, maxLength: 4 });
const whichArb = fc.integer({ min: 0, max: REAL_UPDATES.length - 1 });
const latencyArb = fc.array(fc.integer({ min: 0, max: 900 }), { minLength: 4, maxLength: 4 });

describe('finder acceptance', () => {
  it('the four candidates are distinct and each passes the Candidate_Rules', () => {
    const entries = entriesFor(0);
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
    for (const e of entries) expect(extractCandidates(e.update).length).toBe(1);
    expect(INVALID_ASN.validation.state).toBe('Invalid');
    expect(INVALID_LENGTH.validation.state).toBe('Invalid');
    expect(VALID.validation.state).toBe('Valid');
    expect(NOT_FOUND.validation.state).toBe('NotFound');
  });

  // Feature: finale-gameplay, Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM
  it('Property 5: accepts a result if and only if it is Invalid with LIVE_STREAM, and reports it once', async () => {
    await fc.assert(
      fc.asyncProperty(orderArb, modesArb, whichArb, latencyArb, async (order, modes, which, latencies) => {
        const entries = entriesFor(which);
        const modeOf = new Map<string, Mode>(entries.map((e, i) => [e.key, modes[i] as Mode]));
        const entryOf = new Map(entries.map((e) => [e.key, e]));
        const h = new FinderHarness(0, (i, input): Behaviour => {
          // The answer follows the candidate the finder actually asked about.
          const e = entryOf.get(`${input.asn}|${input.prefix}`) as Entry;
          return { latencyMs: latencies[i % 4] as number, reply: replyFor(e.real, modeOf.get(e.key) as Mode) };
        });
        h.setStatus('live');
        for (const idx of order) h.offer((entries[idx] as Entry).update);

        // The queue is newest first, so the finder asks in the reverse of the offering order.
        const asking = [...order].reverse().map((i) => entries[i] as Entry);
        const accepting = asking.findIndex((e) => e.real.validation.state === 'Invalid' && modeOf.get(e.key) === 'LIVE_STREAM');

        for (let t = 0; t <= DEADLINE_MS + 1000; t += 250) {
          await h.advanceTo(t);
          h.tick();
        }

        // Never more than one report.
        expect(h.settled.length).toBe(1);
        const only = h.settled[0] as (typeof h.settled)[number];
        const asked = h.calls.map((c) => `${c.input.asn}|${c.input.prefix}`);
        if (accepting >= 0) {
          expect(only.outcome.kind).toBe('accepted');
          if (only.outcome.kind !== 'accepted') return;
          const expected = asking[accepting] as Entry;
          expect(only.outcome.validation.state).toBe('Invalid');
          expect(only.outcome.provenance.badge).toBe('LIVE_STREAM');
          expect(only.outcome.candidate.key).toBe(expected.key);
          expect(only.outcome.validation).toEqual(expected.real.validation);
          // No call starts after the accepted one.
          expect(h.calls.length).toBe(accepting + 1);
          expect(asked).toEqual(asking.slice(0, accepting + 1).map((e) => e.key));
          expect(h.finder.state).toBe('accepted');
        } else {
          // Valid, NotFound, errors and non-live badges are never reported as a Possession.
          expect(only.outcome).toEqual({ kind: 'gave-up', reason: 'deadline' });
          expect(h.calls.length).toBe(entries.length);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM
  it('Property 5: pulses with a badge other than LIVE_STREAM add no Candidate', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('CACHED_SNAPSHOT', 'HISTORICAL_GHOST'),
        fc.array(whichArb, { minLength: 1, maxLength: 30 }),
        async (badge, picks) => {
          const h = new FinderHarness(0, () => ({ latencyMs: 0, reply: replyOf(INVALID_ASN, 'LIVE_STREAM') }));
          h.setStatus('live');
          for (const w of picks) {
            h.offer(updateFor(INVALID_ASN, w), { ...RIS_PROVENANCE, badge });
            h.offer(REAL_UPDATES[w] as (typeof REAL_UPDATES)[number], { ...RIS_PROVENANCE, badge });
          }
          for (let t = 0; t <= DEADLINE_MS; t += 500) {
            await h.advanceTo(t);
            h.tick();
          }
          expect(h.calls.length).toBe(0);
          expect(h.settled.length).toBe(1);
          expect((h.settled[0] as (typeof h.settled)[number]).outcome).toEqual({ kind: 'gave-up', reason: 'deadline' });
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM
  it('Property 5: one completed result resets the failure count', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: F.maxConsecutiveFailures - 1 }),
        fc.integer({ min: 1, max: F.maxConsecutiveFailures - 1 }),
        fc.constantFrom<Mode>('LIVE_STREAM', 'CACHED_SNAPSHOT', 'HISTORICAL_GHOST'),
        fc.constantFrom(VALID, NOT_FOUND),
        async (before, after, badge, completed) => {
          // `before` failures, one completed Valid or NotFound answer, then `after` failures.
          const h = new FinderHarness(0, (i) => ({
            latencyMs: 0,
            reply: i === before ? replyFor(completed, badge) : i % 2 === 0 ? REJECTED_CALL : { kind: 'reject' },
          }));
          h.setStatus('live');
          for (let i = 0; i < 20; i++) h.offer(REAL_UPDATES[i % REAL_UPDATES.length] as (typeof REAL_UPDATES)[number]);
          const total = before + 1 + after;
          for (let t = 0; t < total * 1000; t += 250) {
            await h.advanceTo(t);
            h.tick();
          }
          expect(h.calls.length).toBe(total);
          expect(h.settled.length).toBe(0);
          expect(h.finder.state).toBe('searching');
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM
  it('Property 5: a result that arrives after stop() or after the deadline changes nothing', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'stop' | 'deadline'>('stop', 'deadline'),
        fc.integer({ min: 100, max: 20_000 }),
        fc.constantFrom(INVALID_ASN, INVALID_LENGTH),
        async (how, stopAt, fixture) => {
          const late = DEADLINE_MS + 5000;
          const h = new FinderHarness(
            0,
            () => ({ latencyMs: late, reply: replyOf(fixture, 'LIVE_STREAM') }),
            { ignoreAbort: true },
          );
          h.setStatus('live');
          h.offer(updateFor(fixture, 0));
          h.tick();
          expect(h.calls.length).toBe(1);
          if (how === 'stop') {
            await h.advanceTo(stopAt);
            h.finder.stop();
            expect(h.finder.state).toBe('stopped');
          } else {
            await h.advanceTo(DEADLINE_MS);
            h.tick();
            expect(h.settled.length).toBe(1);
          }
          const reported = h.settled.length;
          // The fake port still answers with an Invalid LIVE_STREAM result after the abort.
          await h.advanceTo(late + 1000);
          expect(h.calls[0]?.done).toBe(true);
          expect(h.settled.length).toBe(reported);
          expect(h.settled.every((s) => s.outcome.kind === 'gave-up')).toBe(true);
          expect(h.finder.state).not.toBe('accepted');
          expect(h.calls.length).toBe(1);
        },
      ),
      { numRuns: 200 },
    );
  });
});
