import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isGloballyRoutable, parseCidr, parseRisUpdate } from '../../../adapters';
import type { RisUpdate } from '../../../adapters';
import { CANDIDATE_RULES, CandidateQueue, extractCandidates } from '../candidateRules';
import type { CandidateCore } from '../candidateRules';
import { FINALE_CONFIG } from '../config';

// Every parsed update of the real rrc00 capture, including AS_SET paths and withdrawal-only updates.
const fixture = JSON.parse(
  readFileSync(new URL('../../../adapters/__fixtures__/ris-live-rrc00-60s.json', import.meta.url), 'utf8'),
) as { raw: { frames: { data: string }[] } };
const ALL: readonly RisUpdate[] = fixture.raw.frames.flatMap((f) => {
  const r = parseRisUpdate(f.data);
  return r.ok ? [r.value] : [];
});

const QUEUE_SIZE = FINALE_CONFIG.finder.queueSize;
const updatesArb = fc.array(fc.constantFrom(...ALL), { minLength: 0, maxLength: 150 });

function drain(q: CandidateQueue<CandidateCore>): CandidateCore[] {
  const out: CandidateCore[] = [];
  for (let c = q.take(); c !== null; c = q.take()) out.push(c);
  return out;
}

describe('candidate rules', () => {
  it('runs over a real capture that has the awkward update shapes', () => {
    expect(ALL.length).toBeGreaterThan(100);
    expect(ALL.some((u) => u.originAsn !== null && u.announced.length > 0)).toBe(true);
  });

  it('CANDIDATE_RULES is exported and non-empty', () => {
    expect(typeof CANDIDATE_RULES).toBe('string');
    expect(CANDIDATE_RULES.length).toBeGreaterThan(0);
  });

  // Feature: finale-gameplay, Property 3: Candidate extraction
  it('Property 3: extractCandidates follows the rules for any order and repetition', () => {
    fc.assert(
      fc.property(updatesArb, (updates) => {
        for (const u of updates) {
          const cs = extractCandidates(u);
          if (u.originAsn === null || u.announced.length === 0) {
            expect(cs).toEqual([]);
            continue;
          }
          const expected: string[] = [];
          for (const raw of u.announced) {
            const p = parseCidr(raw);
            if (!p.ok) continue;
            if (!isGloballyRoutable(p.value.canonical.split('/')[0] as string)) continue;
            expected.push(`${u.originAsn}|${p.value.canonical}`);
          }
          expect(cs.map((c) => c.key)).toEqual(expected);
          for (const c of cs) {
            expect(c.asn).toBe(u.originAsn);
            expect(c.key).toBe(`${c.asn}|${c.prefix}`);
            expect(isGloballyRoutable(c.prefix.split('/')[0] as string)).toBe(true);
            expect(u.announced.some((raw) => {
              const p = parseCidr(raw);
              return p.ok && p.value.canonical === c.prefix;
            })).toBe(true);
          }
          // A withdrawn prefix alone never makes a Candidate.
          for (const w of u.withdrawn) {
            if (!u.announced.includes(w)) expect(cs.some((c) => c.prefix === w)).toBe(false);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 3: Candidate extraction
  it('Property 3: the queue holds no duplicate, respects capacity and hands out each entry once', () => {
    fc.assert(
      fc.property(updatesArb, fc.integer({ min: 1, max: QUEUE_SIZE }), (updates, capacity) => {
        const q = new CandidateQueue<CandidateCore>(capacity);
        const taken = new Set<string>();
        updates.forEach((u, i) => {
          for (const c of extractCandidates(u)) {
            const added = q.add(c);
            if (taken.has(c.key)) expect(added).toBe(false);
            expect(q.size).toBeLessThanOrEqual(capacity);
          }
          // Interleave takes on a fixed schedule so taken keys are exercised.
          if (i % 7 === 6) {
            const t = q.take();
            if (t !== null) {
              expect(taken.has(t.key)).toBe(false);
              taken.add(t.key);
              expect(q.add(t)).toBe(false);
            }
          }
        });
        const rest = drain(q);
        const keys = rest.map((c) => c.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const k of keys) expect(taken.has(k)).toBe(false);
        expect(q.size).toBe(0);
        expect(q.take()).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 3: Candidate extraction
  it('Property 3: when full the oldest is dropped and take() is newest first', () => {
    fc.assert(
      fc.property(updatesArb, fc.integer({ min: 1, max: QUEUE_SIZE }), (updates, capacity) => {
        const distinct: CandidateCore[] = [];
        const seen = new Set<string>();
        for (const u of updates) {
          for (const c of extractCandidates(u)) {
            if (!seen.has(c.key)) {
              seen.add(c.key);
              distinct.push(c);
            }
          }
        }
        const q = new CandidateQueue<CandidateCore>(capacity);
        for (const c of distinct) expect(q.add(c)).toBe(true);
        expect(q.size).toBe(Math.min(capacity, distinct.length));
        expect(drain(q).map((c) => c.key)).toEqual(
          distinct
            .slice(-capacity)
            .reverse()
            .map((c) => c.key),
        );
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 3: Candidate extraction
  it('Property 3: scripts/capture-invalid.ts holds no copy of the rules and no RIS Live code', () => {
    const text = readFileSync(new URL('../../../../scripts/capture-invalid.ts', import.meta.url), 'utf8');
    // The rules exist once, in candidateRules.ts and the adapters.
    expect(text).not.toMatch(/function\s+isGloballyRoutable/);
    expect(text).not.toMatch(/BlockList/);
    expect(text).not.toContain('${asn}|${prefix}');
    expect(text).not.toMatch(/\$\{[^}]*\}\|\$\{[^}]*\}/);
    expect(text).not.toMatch(/new\s+Set\b/);
    expect(text).not.toMatch(/class\s+\w*Queue\b/);
    // No RIS Live: RIPEstat only.
    expect(text).not.toMatch(/WebSocket/);
    expect(text).not.toMatch(/ris_subscribe/);
    // Node's happy-eyeballs default is too short on the path to stat.ripe.net.
    expect(text).toMatch(/setDefaultAutoSelectFamilyAttemptTimeout\(/);
  });

  // Feature: finale-gameplay, Property 3: Candidate extraction
  it('Property 3: two runs over the same input give the same sequence', () => {
    fc.assert(
      fc.property(updatesArb, (updates) => {
        const run = (): string[] => {
          const q = new CandidateQueue<CandidateCore>(QUEUE_SIZE);
          for (const u of updates) for (const c of extractCandidates(u)) q.add(c);
          return drain(q).map((c) => c.key);
        };
        expect(run()).toEqual(run());
      }),
      { numRuns: 200 },
    );
  });
});
