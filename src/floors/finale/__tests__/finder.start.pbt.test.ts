import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RisPulse, RisStatus, RisUpdate } from '../../../adapters';
import { extractCandidates } from '../candidateRules';
import { FINALE_CONFIG } from '../config';
import { fillTemplate } from '../format';
import { createFinaleSession } from '../session';
import { DOCTOR_LINES } from '../strings';
import { flush, frame, mountController } from './controllerHarness';
import type { Env } from './controllerHarness';
import { REJECTED_CALL, replyOf } from './finderHarness';
import type { Behaviour } from './finderHarness';
import { FINALE_CAPTURES, INVALID_ASN, REAL_UPDATES, RIS_PROVENANCE, VALID } from './realPossessions';
import type { RealRpki } from './realPossessions';

const STEP = 250; // one controller frame; 8000 and 30000 are on the grid
const MIN_MS = FINALE_CONFIG.calm.minSeconds * 1000;
const DEADLINE_MS = FINALE_CONFIG.finder.deadlineSeconds * 1000;
const MAX_FRAMES = DEADLINE_MS / STEP + 10;

const pulseOf = (update: RisUpdate): RisPulse => ({ update, provenance: RIS_PROVENANCE });

/** A real update pointed at one real query pair, with only that prefix announced. */
function updateFor(real: RealRpki, which: number): RisUpdate {
  const base = REAL_UPDATES[which % REAL_UPDATES.length] as RisUpdate;
  return { ...base, originAsn: real.validation.asn, announced: [real.validation.prefix] };
}

/** Real updates with pairwise different first Candidates (for the failure runs). */
const DISTINCT_UPDATES: readonly RisUpdate[] = (() => {
  const seen = new Set<string>();
  const out: RisUpdate[] = [];
  for (const u of REAL_UPDATES) {
    const first = extractCandidates(u)[0];
    if (first === undefined || seen.has(first.key)) continue;
    seen.add(first.key);
    out.push({ ...u, announced: [first.prefix] });
  }
  return out;
})();

const BEACON_CAPTURE = FINALE_CAPTURES.find((f) => f.name === 'finale-possession-beacon-invalid-asn');
const BUNDLED_SOURCES: readonly string[] = (() => {
  const routing = (BEACON_CAPTURE?.raw as { routing: { source: string } }).routing;
  return [(BEACON_CAPTURE as { source: string }).source, routing.source];
})();
const LIVE_RPKI_SOURCES: readonly string[] = [INVALID_ASN.provenance.source];

/** The first Invalid-with-LIVE_STREAM answer, with the live pulse at frame `pulseFrame`. */
function liveInvalidEnv(pulseFrame: number, latencyMs: number, which: number, startMs: number, session = createFinaleSession()): Env {
  const env = mountController({
    startMs,
    session,
    behave: (): Behaviour => ({ latencyMs, reply: replyOf(INVALID_ASN, 'LIVE_STREAM') }),
  });
  let reads = 0;
  env.stream.feed = () => (reads++ === pulseFrame ? pulseOf(updateFor(INVALID_ASN, which)) : null);
  return env;
}

/**
 * Runs frames until the phase leaves `calm`. While it is calm nothing of the Possession may be visible.
 * Returns `s`, the possession start time in ms from mount.
 */
async function runToStart(env: Env, forbiddenSources: readonly string[]): Promise<number> {
  await flush();
  for (let i = 0; i <= MAX_FRAMES; i++) {
    await frame(env, env.mountMs + i * STEP);
    if (env.controller.phase !== 'calm') break;
    const sources = env.session.ledger.entries().map((e) => e.source);
    for (const f of forbiddenSources) expect(sources).not.toContain(f);
  }
  expect(env.controller.phase).toBe('possession');
  const startedAt = env.controller.possessionStartedAtMs as number;
  assertNothingVisibleBefore(env, startedAt);
  return startedAt - env.mountMs;
}

function assertNothingVisibleBefore(env: Env, startedAt: number): void {
  const p = env.controller.currentPossession;
  expect(p).not.toBeNull();
  if (p === null) return;
  expect(env.visuals.moodCalls().filter((c) => c.atMs < startedAt)).toEqual([]);
  for (const h of env.ui.huds.filter((x) => x.atMs < startedAt)) {
    expect(h.view.alert).toBeNull();
    expect(h.view.result).toBeNull();
    expect(h.view.strapsBroken).toBe(0);
  }
  const possessionLines = [
    fillTemplate(DOCTOR_LINES.possessionAnnounce, { announcedAsn: p.asn, announcedPrefix: p.prefix }),
    fillTemplate(DOCTOR_LINES.possessionCached, { capturedAt: p.rpkiProvenance.capturedAt }),
  ];
  for (const s of env.subtitles.shown.filter((x) => x.atMs < startedAt)) expect(possessionLines).not.toContain(s.text);
  // On the start frame the possession becomes visible.
  expect(env.visuals.calls.some((c) => c.name === 'setPossessed' && c.args[0] === true && c.atMs === startedAt)).toBe(true);
  expect(env.subtitles.shown.some((x) => x.text === possessionLines[0] && x.atMs === startedAt)).toBe(true);
  expect(env.ui.huds.some((h) => h.view.alert !== null && h.atMs === startedAt)).toBe(true);
}

const startArb = fc.integer({ min: 0, max: 1_000_000_000 });
const whichArb = fc.integer({ min: 0, max: REAL_UPDATES.length - 1 });
/** Confirmation frame f = pulseFrame + d. The latency makes the answer due inside frame f's interval. */
const confirmArb = (minF: number, maxF: number): fc.Arbitrary<{ pulseFrame: number; latencyMs: number; f: number }> =>
  fc
    .integer({ min: minF, max: maxF })
    .chain((f) =>
      fc.record({ f: fc.constant(f), pulseFrame: fc.integer({ min: 0, max: f - 1 }), o: fc.integer({ min: 1, max: STEP }) }),
    )
    .map(({ f, pulseFrame, o }) => ({ f, pulseFrame, latencyMs: (f - pulseFrame - 1) * STEP + o }));

describe('possession start time (controller)', () => {
  it('uses the literal requirement values and no calmSeconds key', () => {
    expect(FINALE_CONFIG.calm.minSeconds).toBe(8);
    expect(FINALE_CONFIG.finder.deadlineSeconds).toBe(30);
    expect('calmSeconds' in FINALE_CONFIG).toBe(false);
    expect('calmSeconds' in FINALE_CONFIG.calm).toBe(false);
    expect(DISTINCT_UPDATES.length).toBeGreaterThanOrEqual(FINALE_CONFIG.finder.maxConsecutiveFailures);
    expect(BEACON_CAPTURE).toBeDefined();
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4 (1): a live Invalid confirmed before 8 s is held and the possession starts at exactly 8 s', async () => {
    await fc.assert(
      fc.asyncProperty(confirmArb(1, MIN_MS / STEP - 1), whichArb, startArb, async (c, which, startMs) => {
        const env = liveInvalidEnv(c.pulseFrame, c.latencyMs, which, startMs);
        const s = await runToStart(env, LIVE_RPKI_SOURCES);
        expect(c.f * STEP).toBeLessThan(MIN_MS);
        expect(s).toBe(MIN_MS);
        expect(env.controller.currentPossession?.origin).toBe('live');
        expect(env.controller.currentPossession?.rpkiProvenance.badge).toBe('LIVE_STREAM');
        env.controller.dispose();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4 (2): a live Invalid confirmed at or after 8 s starts on the confirmation frame', async () => {
    await fc.assert(
      fc.asyncProperty(confirmArb(MIN_MS / STEP, DEADLINE_MS / STEP), whichArb, startArb, async (c, which, startMs) => {
        const env = liveInvalidEnv(c.pulseFrame, c.latencyMs, which, startMs);
        const s = await runToStart(env, LIVE_RPKI_SOURCES);
        expect(s).toBe(c.f * STEP);
        expect(s).toBeGreaterThanOrEqual(MIN_MS);
        expect(s).toBeLessThanOrEqual(DEADLINE_MS);
        expect(env.controller.currentPossession?.origin).toBe('live');
        env.controller.dispose();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4 (3): never confirmed starts at exactly 30 s with the bundled snapshot', async () => {
    const modeArb = fc.constantFrom('no-pulse', 'valid-answer', 'late-invalid');
    await fc.assert(
      fc.asyncProperty(
        modeArb,
        whichArb,
        startArb,
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: DEADLINE_MS / STEP + 1, max: DEADLINE_MS / STEP + 40 }),
        async (mode, which, startMs, pulseFrame, lateFrame) => {
          const env = mountController({
            startMs,
            behave: (): Behaviour =>
              mode === 'late-invalid'
                ? { latencyMs: lateFrame * STEP - pulseFrame * STEP, reply: replyOf(INVALID_ASN, 'LIVE_STREAM') }
                : { latencyMs: 0, reply: replyOf(VALID, 'LIVE_STREAM') },
          });
          let reads = 0;
          env.stream.feed = () => {
            const n = reads++;
            if (n !== pulseFrame || mode === 'no-pulse') return null;
            return pulseOf(updateFor(mode === 'valid-answer' ? VALID : INVALID_ASN, which));
          };
          const s = await runToStart(env, BUNDLED_SOURCES);
          expect(s).toBe(DEADLINE_MS);
          expect(env.controller.currentPossession?.origin).toBe('bundled');
          expect(env.controller.possessionStartedAtMs).toBe(startMs + DEADLINE_MS);
          env.controller.dispose();
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4 (4a): five consecutive failures before 8 s start at exactly 8 s with the bundled snapshot', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 400 }),
        fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
        startArb,
        async (latencyMs, rejects, startMs) => {
          const env = mountController({
            startMs,
            behave: (i): Behaviour => ({ latencyMs, reply: rejects[i % rejects.length] === true ? { kind: 'reject' } : REJECTED_CALL }),
          });
          let reads = 0;
          env.stream.feed = () => pulseOf(DISTINCT_UPDATES[reads++ % DISTINCT_UPDATES.length] as RisUpdate);
          const s = await runToStart(env, BUNDLED_SOURCES);
          expect(env.rpki.calls.length).toBe(FINALE_CONFIG.finder.maxConsecutiveFailures);
          expect(s).toBe(MIN_MS);
          expect(env.controller.currentPossession?.origin).toBe('bundled');
          env.controller.dispose();
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('Property 4 (4b): a stream that is not live within 5 s starts at exactly 8 s with the bundled snapshot', async () => {
    const statusArb = fc.constantFrom<RisStatus>('idle', 'connecting', 'error', 'closed', 'replay');
    await fc.assert(
      fc.asyncProperty(statusArb, startArb, async (status, startMs) => {
        const env = mountController({ startMs, status });
        const s = await runToStart(env, BUNDLED_SOURCES);
        expect(FINALE_CONFIG.finder.liveWaitSeconds * 1000).toBeLessThan(MIN_MS);
        expect(env.rpki.calls.length).toBe(0);
        expect(s).toBe(MIN_MS);
        expect(env.controller.currentPossession?.origin).toBe('bundled');
        env.controller.dispose();
      }),
      { numRuns: 200 },
    );
  });
});

describe('possession start time examples', () => {
  it('a retry starts the kept Possession on the first frame, with no minimum, no search and no calm lines', async () => {
    const session = createFinaleSession();
    const first = mountController({ startMs: 5000, status: 'closed', session });
    expect(await runToStart(first, [])).toBe(MIN_MS);
    first.controller.dispose();

    const second = mountController({ startMs: 90_000, session });
    await flush();
    expect(second.controller.phase).toBe('calm');
    await frame(second, 90_000);
    expect(second.controller.phase).toBe('possession');
    expect(second.controller.possessionStartedAtMs).toBe(90_000);
    expect(second.controller.currentPossession).toBe(session.possession);
    expect(second.rpki.calls.length).toBe(0);
    expect(second.subtitles.texts()).not.toContain(fillTemplate(DOCTOR_LINES.calmExplain, {}));
  });

  it('the Judge Tour mode starts the bundled Possession as soon as the snapshot loads, without the minimum', async () => {
    const env = mountController({ startMs: 777, judgeTour: true });
    await flush();
    expect(env.controller.phase).toBe('possession');
    expect(env.controller.possessionStartedAtMs).toBe(777);
    expect(env.controller.currentPossession?.origin).toBe('bundled');
    expect(env.rpki.calls.length).toBe(0);
  });

  // Feature: finale-gameplay, Property 4: Finder rate limit, deadline and possession start time
  it('restartSearch() starts the possession on the settle frame, without the 8 s minimum', async () => {
    await fc.assert(
      fc.asyncProperty(confirmArb(2, 30), whichArb, startArb, async (c, which, startMs) => {
        // Search 1 ends unavailable: the stream is not live and no snapshot can be loaded.
        const env = mountController({
          startMs,
          status: 'closed',
          bundled: { find: () => Promise.resolve(null) },
          behave: (): Behaviour => ({ latencyMs: c.latencyMs, reply: replyOf(INVALID_ASN, 'LIVE_STREAM') }),
        });
        await flush();
        for (let i = 0; i <= MIN_MS / STEP; i++) await frame(env, env.mountMs + i * STEP);
        expect(env.controller.phase).toBe('unavailable');

        // TRY AGAIN with a live stream. The answer settles `f` frames after the restart.
        const restartAt = env.clock.ms;
        const linesBefore = env.subtitles.shown.length;
        env.stream.statusValue = 'live';
        let reads = 0;
        env.stream.feed = () => (reads++ === c.pulseFrame ? pulseOf(updateFor(INVALID_ASN, which)) : null);
        env.controller.restartSearch();
        await flush();
        expect(env.controller.phase).toBe('calm');
        let startedAt: number | null = null;
        for (let i = 1; i <= MAX_FRAMES && startedAt === null; i++) {
          await frame(env, restartAt + i * STEP);
          if (env.controller.phase !== 'calm') startedAt = env.controller.possessionStartedAtMs;
        }
        // The pulse is read on frame pulseFrame + 1 after the restart (the first tick is frame 1).
        expect(startedAt).toBe(restartAt + (c.f + 1) * STEP);
        expect((startedAt as number) - restartAt).toBeLessThan(MIN_MS);
        expect(env.controller.currentPossession?.origin).toBe('live');
        expect(env.subtitles.texts().slice(linesBefore)).not.toContain(fillTemplate(DOCTOR_LINES.calmExplain, {}));
        env.controller.dispose();
      }),
      { numRuns: 200 },
    );
  });
});
