import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { causeWords, fillTemplate, formatAsn, type DoctorLine, type TokenKind } from '../format';
import { DOCTOR_LINES } from '../strings';

// Token values come from the real RIPEstat captures and the real rrc00 capture (no hand-written telemetry).
interface RpkiFixture {
  readonly capturedAt: string;
  readonly raw: {
    readonly data: {
      readonly resource: string;
      readonly prefix: string;
      readonly validating_roas: ReadonlyArray<{ origin: string; max_length: number }>;
    };
  };
}
interface RisFixture {
  readonly raw: { readonly frames: ReadonlyArray<unknown> };
}

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../../adapters/__fixtures__/${name}.json`, import.meta.url), 'utf8')) as T;

const invalidAsn = load<RpkiFixture>('ripestat-rpki-invalid-asn');
const invalidLength = load<RpkiFixture>('ripestat-rpki-invalid-length');
const ris = load<RisFixture>('ris-live-rrc00-60s');

const asnFrom = (s: string): number => Number(s.replace(/^AS/i, ''));
const lengthOf = (prefix: string): number => Number(prefix.split('/')[1]);

/** Real values for every token name used by a Doctor line. */
const REAL_VALUES: Readonly<Record<string, unknown>> = Object.freeze({
  updatesPerMin: ris.raw.frames.length,
  announcedAsn: asnFrom(invalidAsn.raw.data.resource),
  announcedPrefix: invalidAsn.raw.data.prefix,
  capturedAt: invalidAsn.capturedAt,
  roaAsn: asnFrom(invalidAsn.raw.data.validating_roas[0]?.origin ?? ''),
  maxLength: invalidLength.raw.data.validating_roas[0]?.max_length,
  announcedLength: lengthOf(invalidLength.raw.data.prefix),
  causeWords: causeWords('unauthorized-origin-asn'),
});

const LINES: readonly DoctorLine[] = Object.values(DOCTOR_LINES);

type Corruption = 'keep' | 'remove' | 'undefined' | 'null' | 'NaN' | 'Infinity' | 'empty' | 'wrongType';
const CORRUPTIONS: readonly Corruption[] = [
  'keep', 'remove', 'undefined', 'null', 'NaN', 'Infinity', 'empty', 'wrongType',
];

function corrupt(values: Record<string, unknown>, name: string, kind: TokenKind, how: Corruption): void {
  switch (how) {
    case 'keep': return;
    case 'remove': delete values[name]; return;
    case 'undefined': values[name] = undefined; return;
    case 'null': values[name] = null; return;
    case 'NaN': values[name] = Number.NaN; return;
    case 'Infinity': values[name] = Number.POSITIVE_INFINITY; return;
    case 'empty': values[name] = ''; return;
    case 'wrongType': values[name] = kind === 'asn' || kind === 'int' ? 'not a number' : 42; return;
  }
}

describe('Token guard', () => {
  it('real values cover every token of every line', () => {
    for (const line of LINES) {
      for (const name of Object.keys(line.tokens)) {
        expect(REAL_VALUES[name], `${line.id}.${name}`).toBeDefined();
      }
    }
  });

  // Feature: finale-gameplay, Property 9: Token guard
  it('returns the fallback iff a required token is unusable, and never leaves a brace', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...LINES),
        fc.array(fc.constantFrom(...CORRUPTIONS), { minLength: 8, maxLength: 8 }),
        (line, choices) => {
          const values: Record<string, unknown> = { ...REAL_VALUES };
          const names = Object.keys(line.tokens);
          let anyBad = false;
          names.forEach((name, i) => {
            const how = choices[i] ?? 'keep';
            if (how !== 'keep') anyBad = true;
            corrupt(values, name, line.tokens[name] as TokenKind, how);
          });
          const out = fillTemplate(line, values);
          expect(out).not.toMatch(/[{}]/);
          if (anyBad) {
            expect(out).toBe(line.fallback);
          } else {
            expect(out).toBe(
              names.reduce((t, n) => t.replace(`{${n}}`, formatToken(line.tokens[n] as TokenKind, REAL_VALUES[n])), line.template),
            );
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 9: Token guard
  it('with all tokens valid, the text holds every value: ASNs as AS+digits, integers in base 10', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LINES), (line) => {
        const out = fillTemplate(line, { ...REAL_VALUES });
        for (const [name, kind] of Object.entries(line.tokens)) {
          const v = REAL_VALUES[name];
          expect(out).toContain(formatToken(kind, v));
          if (kind === 'asn') expect(out).toMatch(/AS\d+/);
          if (kind === 'int') expect(Number.isInteger(v)).toBe(true);
        }
        expect(out).not.toMatch(/[{}]/);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: finale-gameplay, Property 9: Token guard
  it('every fallback has no digit and no brace', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LINES), (line) => {
        expect(line.fallback).not.toMatch(/[\d{}]/);
      }),
      { numRuns: 200 },
    );
  });

  it('the update rate is a whole number and appears as such', () => {
    const out = fillTemplate(DOCTOR_LINES.calmRate, { updatesPerMin: REAL_VALUES.updatesPerMin });
    expect(out).toContain(String(ris.raw.frames.length));
    expect(fillTemplate(DOCTOR_LINES.calmRate, { updatesPerMin: 12.5 })).toBe(DOCTOR_LINES.calmRate.fallback);
  });
});

function formatToken(kind: TokenKind, value: unknown): string {
  if (kind === 'asn') return formatAsn(value as number) ?? '';
  return String(value);
}
