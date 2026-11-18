import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RisStatus } from '../../../adapters';
import { fillTemplate } from '../format';
import { beaconDoctorLine } from '../possession';
import type { Possession } from '../possession';
import { createFinaleSession } from '../session';
import { DOCTOR_LINES, FINALE_TEXT } from '../strings';
import { flush, frame, mountController } from './controllerHarness';
import type { Env } from './controllerHarness';
import { replyOf } from './finderHarness';
import type { Behaviour } from './finderHarness';
import { INVALID_ASN, REAL_UPDATES } from './realPossessions';
import type { RisUpdate } from '../../../adapters';

const STEP = 250;
const MAX_FRAMES = 140;
type Scenario = 'gave-up-at-deadline' | 'gave-up-early' | 'retry' | 'judge-tour';

async function runUntilPossession(env: Env): Promise<Possession> {
  await flush();
  for (let i = 0; i <= MAX_FRAMES && env.controller.phase === 'calm'; i++) await frame(env, env.mountMs + i * STEP);
  expect(env.controller.phase).toBe('possession');
  return env.controller.currentPossession as Possession;
}

/** Mounts and runs a scenario whose Possession comes from the real bundled capture. */
async function bundledRun(scenario: Scenario, startMs: number): Promise<{ env: Env; p: Possession }> {
  if (scenario === 'judge-tour') {
    const env = mountController({ startMs, judgeTour: true });
    return { env, p: await runUntilPossession(env) };
  }
  if (scenario === 'retry') {
    const session = createFinaleSession();
    const first = mountController({ startMs, status: 'closed', session });
    await runUntilPossession(first);
    first.controller.dispose();
    // The remount after TRY THE FINALE AGAIN: same session, new controller, new fakes.
    const env = mountController({ startMs: startMs + 60_000, session });
    return { env, p: await runUntilPossession(env) };
  }
  const status: RisStatus = scenario === 'gave-up-early' ? 'closed' : 'live';
  const env = mountController({ startMs, status }); // 'live' with no pulse: the finder reaches its deadline
  return { env, p: await runUntilPossession(env) };
}

function linesOf(p: Possession): { announce: string; cached: string; beacon: string | null } {
  return {
    announce: fillTemplate(DOCTOR_LINES.possessionAnnounce, { announcedAsn: p.asn, announcedPrefix: p.prefix }),
    cached: fillTemplate(DOCTOR_LINES.possessionCached, { capturedAt: p.rpkiProvenance.capturedAt }),
    beacon: beaconDoctorLine(p),
  };
}

describe('beacon label in the controller', () => {
  // Feature: finale-gameplay, Property 26: The beacon label is shown whenever the beacon snapshot is used
  it('Property 26: a snapshot Possession shows the possession line, the capture line, then the beacon line, and the Grimoire beaconNote', async () => {
    const scenarioArb = fc.constantFrom<Scenario>('gave-up-at-deadline', 'gave-up-early', 'retry', 'judge-tour');
    await fc.assert(
      fc.asyncProperty(scenarioArb, fc.integer({ min: 0, max: 1_000_000_000 }), async (scenario, startMs) => {
        const { env, p } = await bundledRun(scenario, startMs);
        expect(p.origin).toBe('bundled');
        expect(p.beacon).toBe(true);
        const l = linesOf(p);
        expect(l.beacon).not.toBeNull();
        expect(l.beacon).toBe(
          fillTemplate(DOCTOR_LINES.possessionBeacon, { announcedAsn: p.asn, announcedPrefix: p.prefix }),
        );

        const texts = env.subtitles.texts();
        const a = texts.lastIndexOf(l.announce);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(texts[a + 1]).toBe(l.cached);
        expect(texts[a + 2]).toBe(l.beacon);
        expect(texts.filter((t) => t === l.beacon)).toHaveLength(1);

        env.controller.openGrimoire();
        expect(env.ui.grimoireViews).toHaveLength(1);
        expect(env.ui.grimoireViews[0]?.pages.beaconNote).toBe(FINALE_TEXT.grimoire.beaconNote);
        env.controller.dispose();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 26: The beacon label is shown whenever the beacon snapshot is used
  it('Property 26: a live Possession shows no capture line, no beacon line and no beaconNote', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: REAL_UPDATES.length - 1 }),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 1_000_000_000 }),
        async (which, pulseFrame, startMs) => {
          const env = mountController({
            startMs,
            behave: (): Behaviour => ({ latencyMs: 0, reply: replyOf(INVALID_ASN, 'LIVE_STREAM') }),
          });
          let reads = 0;
          env.stream.feed = () => {
            if (reads++ !== pulseFrame) return null;
            const base = REAL_UPDATES[which] as RisUpdate;
            const update: RisUpdate = { ...base, originAsn: INVALID_ASN.validation.asn, announced: [INVALID_ASN.validation.prefix] };
            return { update, provenance: { badge: 'LIVE_STREAM', source: INVALID_ASN.provenance.source, capturedAt: INVALID_ASN.provenance.capturedAt } };
          };
          const p = await runUntilPossession(env);
          expect(p.origin).toBe('live');
          expect(p.beacon).toBe(false);
          expect(beaconDoctorLine(p)).toBeNull();
          const texts = env.subtitles.texts();
          expect(texts).toContain(linesOf(p).announce);
          expect(texts).not.toContain(linesOf(p).cached);
          expect(texts).not.toContain(fillTemplate(DOCTOR_LINES.possessionBeacon, { announcedAsn: p.asn, announcedPrefix: p.prefix }));
          expect(texts).not.toContain(DOCTOR_LINES.possessionBeacon.fallback);
          expect(texts.some((t) => t.includes('test beacon'))).toBe(false);

          env.controller.openGrimoire();
          expect(env.ui.grimoireViews[0]?.pages.beaconNote).toBeNull();
          env.controller.dispose();
        },
      ),
      { numRuns: 200 },
    );
  });
});
