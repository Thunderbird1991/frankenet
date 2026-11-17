import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatAsn } from '../format';
import { DOCTOR_LINES, FINALE_TEXT, PHASE_ANNOUNCEMENTS } from '../strings';

// Scans every string of src/floors/finale/strings.ts and the string literals of src/ui/finale/.

const FINALE_DIR = join(process.cwd(), 'src', 'floors', 'finale');
const UI_DIR = join(process.cwd(), 'src', 'ui', 'finale');

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((n) => /\.ts$/.test(n) && !n.includes('__tests__') && !/\.test\.ts$/.test(n))
    .map((n) => join(dir, n));
}

/** Every string reachable from a value. Functions are called with their real argument kind. */
function collect(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'function') {
    const fn = value as (arg: never) => unknown;
    for (const arg of [3, 'sample'] as const) {
      try {
        const r = fn(arg as never);
        if (typeof r === 'string') out.push(r);
      } catch {
        /* wrong argument kind, try the next */
      }
    }
  } else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value)) collect(v, out);
  }
  return out;
}

const doctorStrings = collect(Object.values(DOCTOR_LINES).flatMap((l) => [l.template, l.fallback]));
const allStrings = [...collect(DOCTOR_LINES), ...doctorStrings, ...collect(FINALE_TEXT), ...collect(PHASE_ANNOUNCEMENTS)];

const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const uiLiterals: Array<{ file: string; text: string }> = [];
for (const file of sourceFiles(UI_DIR)) {
  const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of src.matchAll(LITERAL)) uiLiterals.push({ file, text: m[2] ?? '' });
}
const scanned = [...allStrings, ...uiLiterals.map((l) => l.text)];

const CAUSE_PHRASES = [
  FINALE_TEXT.cause.unauthorizedOrigin,
  FINALE_TEXT.cause.maxLength,
  FINALE_TEXT.cause.notReported,
];
const mentionsInvalid = (s: string): boolean => /\binvalid\b|\bcursed\b/i.test(s);

/** Static strings that state no announcement is Invalid: the unavailable panel (no announcement exists), and the HUD alert prefix, which `alertCause` completes. */
const CAUSE_EXCEPTIONS = new Set<string>([FINALE_TEXT.unavailable.panel, FINALE_TEXT.hud.alertPrefix]);

describe('Terminology and wording', () => {
  it('collects a meaningful number of strings', () => {
    expect(allStrings.length).toBeGreaterThan(40);
  });

  it('no string that mentions Invalid or Cursed also names a state Sealed or Valid', () => {
    for (const s of scanned.filter(mentionsInvalid)) {
      expect(s, s).not.toMatch(/\bsealed\b/i);
      expect(s, s).not.toMatch(/\bvalid\b/i);
    }
  });

  it('every Invalid or Cursed statement carries a cause phrase or a {causeWords} token', () => {
    const statements = [...allStrings, ...uiLiterals.map((l) => l.text).filter((t) => /\s/.test(t))].filter(
      // `alertCause(...)` outputs made with a dummy argument start with the prefix; the real one is checked below.
      (s) => mentionsInvalid(s) && !CAUSE_EXCEPTIONS.has(s) && !s.startsWith(`${FINALE_TEXT.hud.alertPrefix} - `),
    );
    expect(statements.length).toBeGreaterThan(0);
    for (const s of statements) {
      expect(CAUSE_PHRASES.some((p) => s.includes(p)) || s.includes('{causeWords}'), s).toBe(true);
    }
    // The HUD alert completes its prefix with a cause phrase.
    for (const p of CAUSE_PHRASES) expect(FINALE_TEXT.hud.alertCause(p)).toContain(p);
  });

  it('no string says a router, router configuration or ROV creates a ROA', () => {
    for (const s of scanned) {
      for (const sentence of s.split(/[.!?]/)) {
        if (!/\bROA\b/.test(sentence)) continue;
        const creates = /\b(creates?|created|creating|makes?|writes?|issues?)\b/i.test(sentence);
        const actor = /\b(routers?|ROV|configs?|configuration|Route Origin Validation)\b/i.test(sentence);
        expect(creates && actor, sentence).toBe(false);
      }
    }
  });

  it('the Grimoire footer names the prefix holder, the registry portal and router ROV', () => {
    const f = FINALE_TEXT.grimoire.footer;
    expect(f).toMatch(/prefix holder creates a ROA at the registry portal/);
    expect(f).toMatch(/routers perform Route Origin Validation/i);
  });

  it('no Doctor line or fallback says BGP hijack or BGP route leak', () => {
    for (const s of doctorStrings) expect(s, s).not.toMatch(/BGP\s+(hijack|route\s+leak)/i);
  });

  it('ROUTE REJECTED BY ROV is present; ORIGIN VALIDATED and (SEALED) are absent', () => {
    expect(FINALE_TEXT.hud.result).toBe('ROUTE REJECTED BY ROV');
    for (const s of scanned) {
      expect(s, s).not.toMatch(/ORIGIN VALIDATED/i);
      expect(s, s).not.toMatch(/\(SEALED\)/i);
    }
  });

  // Feature: finale-gameplay, Property 11: Terminology and wording
  it('formatAsn gives AS plus digits for every valid ASN and null otherwise', () => {
    fc.assert(
      fc.property(fc.integer({ min: -10, max: 4_294_967_300 }), (n) => {
        const out = formatAsn(n);
        if (n >= 0 && n <= 4_294_967_295) expect(out).toMatch(/^AS\d+$/);
        else expect(out).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 11: Terminology and wording
  it('Doctor line text lives only in strings.ts', () => {
    const others = [...sourceFiles(FINALE_DIR), ...sourceFiles(UI_DIR)].filter((f) => !/strings\.ts$/.test(f));
    const texts = others.map((f) => readFileSync(f, 'utf8'));
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(DOCTOR_LINES)), (line) => {
        for (const t of [line.template, line.fallback]) {
          const probe = t.slice(0, 30);
          for (const src of texts) expect(src.includes(probe), probe).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });
});
