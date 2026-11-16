import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROMPTS, UI } from '../strings';

const ROOT = process.cwd();
const DIRS = [join(ROOT, 'src', 'engine'), join(ROOT, 'src', 'floors')];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === '__tests__') continue;
      walk(p, out);
    } else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const FILES = DIRS.flatMap((d) => walk(d));
const rel = (p: string) => relative(ROOT, p).split(sep).join('/');

/** Source with block and line comments removed. */
function code(p: string): string {
  return readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('source rules', () => {
  it('finds source files to check', () => {
    expect(FILES.length).toBeGreaterThan(20);
  });

  it('uses no Math.random in src/engine or src/floors', () => {
    // Clay grain and candle flicker come from the seeded prng. A line comment may mention
    // Math.random, but no code may call it.
    const offenders = FILES.filter((f) => /Math\s*\.\s*random/.test(code(f))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('uses no `any` type in src/engine or src/floors', () => {
    const ANY = /(:\s*any\b|\bas\s+any\b|<any\b|\bany\s*\[\]|\bany\s*>|\bArray<any)/;
    const offenders = FILES.filter((f) => ANY.test(code(f))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('keeps prompt and UI text in strings.ts only', () => {
    const texts = [...Object.values(PROMPTS), ...Object.values(UI)].filter((t) => t.length > 2);
    const offenders: string[] = [];
    for (const f of FILES) {
      if (rel(f) === 'src/engine/strings.ts') continue;
      const src = code(f);
      for (const t of texts) if (src.includes(t)) offenders.push(`${rel(f)}: ${t}`);
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the string check honest: the text exists in strings.ts', () => {
    const src = readFileSync(join(ROOT, 'src', 'engine', 'strings.ts'), 'utf8');
    for (const t of Object.values(PROMPTS)) expect(src).toContain(t);
  });

  it('tsconfig turns strict mode on, and tsc --noEmit passes', { timeout: 120_000 }, () => {
    const tsconfig = readFileSync(join(ROOT, 'tsconfig.json'), 'utf8');
    expect(tsconfig).toMatch(/"strict"\s*:\s*true/);
    const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
    // Throws with the compiler output when there are errors.
    execFileSync(process.execPath, [tsc, '--noEmit'], { cwd: ROOT, stdio: 'pipe', timeout: 110_000 });
  });
});
