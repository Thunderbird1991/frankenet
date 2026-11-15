import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Scans source text for module boundary violations. This file and __fixtures__ are skipped.
// Patterns are built from fragments so this file does not match itself even if it were scanned.

const SRC = fileURLToPath(new URL('../../', import.meta.url)); // .../src/
const SELF = fileURLToPath(import.meta.url);
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;

function filesUnder(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  } catch {
    return []; // a folder that does not exist yet has nothing to violate
  }
  return names
    .map((n) => join(dir, n))
    .filter((p) => SOURCE_EXT.test(p) && p !== SELF && !p.includes('__fixtures__'));
}

interface Hit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

function scan(files: readonly string[], patterns: readonly RegExp[]): Hit[] {
  const hits: Hit[] = [];
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((text, i) => {
      if (patterns.some((p) => p.test(text))) {
        hits.push({ file: relative(SRC, file).replaceAll('\\', '/'), line: i + 1, text: text.trim() });
      }
    });
  }
  return hits;
}

const MATH_RANDOM = new RegExp(String.raw`Math\s*\.\s*random`);
const NETWORK_CALLS = [
  new RegExp(String.raw`\bfetch\s*\(`),
  new RegExp(String.raw`new\s+WebSocket\s*\(`),
  new RegExp('XMLHttp' + 'Request'),
];
const ANY_TYPE = [new RegExp(String.raw`:\s*any\b`), new RegExp('<any>'), new RegExp(String.raw`\bas\s+any\b`)];

describe('module boundaries', () => {
  it('src/adapters has no Math.random', () => {
    expect(scan(filesUnder(join(SRC, 'adapters')), [MATH_RANDOM])).toEqual([]);
  });

  it('src/floors and src/ui make no network calls of their own', () => {
    const files = [...filesUnder(join(SRC, 'floors')), ...filesUnder(join(SRC, 'ui'))];
    expect(scan(files, NETWORK_CALLS)).toEqual([]);
  });

  it('src/adapters has no any type', () => {
    expect(scan(filesUnder(join(SRC, 'adapters')), ANY_TYPE)).toEqual([]);
  });

  it('actually scans files (the scan is not vacuously empty)', () => {
    expect(filesUnder(join(SRC, 'adapters')).length).toBeGreaterThan(10);
  });
});

describe('the scanner patterns', () => {
  const matches = (patterns: readonly RegExp[], text: string): boolean => patterns.some((p) => p.test(text));

  it('catches each forbidden form', () => {
    expect(matches([MATH_RANDOM], 'const x = Math.random();')).toBe(true);
    expect(matches(NETWORK_CALLS, 'await fetch(url)')).toBe(true);
    expect(matches(NETWORK_CALLS, 'const s = new WebSocket(u)')).toBe(true);
    expect(matches(NETWORK_CALLS, 'const x = new XMLHttp' + 'Request()')).toBe(true);
    expect(matches(ANY_TYPE, 'let a: any = 1')).toBe(true);
    expect(matches(ANY_TYPE, 'f<any>(x)')).toBe(true);
    expect(matches(ANY_TYPE, 'x as any')).toBe(true);
  });

  it('does not flag look-alikes', () => {
    expect(matches(NETWORK_CALLS, 'prefetchTraceroute(q)')).toBe(false);
    expect(matches(ANY_TYPE, 'const company = 1')).toBe(false);
    expect(matches([MATH_RANDOM], 'Math.floor(x)')).toBe(false);
  });
});
