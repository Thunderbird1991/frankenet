import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FINALE_LAYOUT } from '../finale/layout';
import {
  CORRIDORS,
  FLOOR1_LAYOUT,
  LANTERNS_PER_CORRIDOR,
  LANTERN_NAMES,
  lanternName,
} from '../floor1/layout';
import { FLOOR2_LAYOUT } from '../floor2/layout';
import { PROLOGUE_LAYOUT } from '../prologue/layout';
import type { FloorLayout } from '../types';

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LAYOUTS: FloorLayout[] = [PROLOGUE_LAYOUT, FLOOR1_LAYOUT, FLOOR2_LAYOUT, FINALE_LAYOUT];

/** Every Prop_Name of a floor: props, zones and, for Floor 1, lanterns. */
function allNames(l: FloorLayout): string[] {
  const names = [...l.props.map((p) => p.name), ...l.zones.map((z) => z.name)];
  if (l.id === 'floor1') names.push(...LANTERN_NAMES);
  return names;
}

describe('Prop_Name rules', () => {
  // Feature: engine-and-greybox, Property 15: Prop_Name uniqueness and format
  it('Property 15: lanternName matches the pattern for every letter and hop', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...CORRIDORS),
        fc.integer({ min: 1, max: LANTERNS_PER_CORRIDOR }),
        (letter, hop) => {
          const n = lanternName(letter, hop);
          expect(n).toMatch(NAME);
          expect(n).toBe(`lantern-${letter}-${hop}`);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('Property 15: lantern names are unique across all letters and hops', () => {
    const names = CORRIDORS.flatMap((c) =>
      Array.from({ length: LANTERNS_PER_CORRIDOR }, (_, i) => lanternName(c, i + 1)),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...LANTERN_NAMES]);
  });

  it.each(LAYOUTS.map((l) => [l.id, l] as const))('Property 15: %s names are unique and well formed', (_id, l) => {
    const names = allNames(l);
    for (const n of names) expect(n).toMatch(NAME);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('zero fake telemetry in the greybox', () => {
  // ASN, IPv4, percentages and millisecond values would look like telemetry.
  const TELEMETRY = /\bAS\d+\b|\d+\.\d+\.\d+\.\d+|\d+\s*%|\d+\s*ms\b|\/\d{1,3}\b/i;

  it.each(LAYOUTS.map((l) => [l.id, l] as const))('%s shows no telemetry-looking text', (_id, l) => {
    const texts = l.props.flatMap((p) => [p.prompt, p.lockedPrompt]).filter((t): t is string => t !== undefined);
    for (const t of texts) expect(t).not.toMatch(TELEMETRY);
    // Prompts contain no digits at all.
    for (const t of texts) expect(t).not.toMatch(/\d/);
  });
});
