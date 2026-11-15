// Kiroween 2026 submission audit. Run: npm run audit:submit
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const results = [];
const check = (name, ok, hint = '') => results.push({ name, ok, hint });
const sh = (cmd) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };

// 1. Open source license
const lic = existsSync('LICENSE') ? readFileSync('LICENSE', 'utf8') : '';
check('LICENSE file exists and is MIT', /MIT License/i.test(lic), 'Add an MIT LICENSE at repo root so GitHub shows it in About.');

// 2. .kiro present, not ignored, tracked
check('.kiro directory exists', existsSync('.kiro'), 'Create .kiro/ at repo root.');
const ignored = sh('git check-ignore .kiro');
check('.kiro is NOT gitignored', !ignored, 'Remove .kiro from .gitignore. This can disqualify the entry.');
const tracked = sh('git ls-files .kiro');
check('.kiro files are tracked in git', !!tracked, 'Run: git add .kiro && git commit');
for (const sub of ['specs', 'steering', 'hooks']) {
  check(`.kiro/${sub} has content`, existsSync(join('.kiro', sub)) && readdirSync(join('.kiro', sub)).length > 0);
}

// 3. README
check('README.md exists', existsSync('README.md'));

// 4. No secrets in client code
const walk = (dir) => existsSync(dir) ? readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
}) : [];
const leaks = walk('src').filter((f) => /\.(ts|js|tsx|jsx|json)$/.test(f))
  .filter((f) => /CLOUDFLARE_API_TOKEN\s*[:=]\s*['"][A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9_-]{30,}/.test(readFileSync(f, 'utf8')));
check('No hardcoded API tokens in src/', leaks.length === 0, `Move tokens to Netlify env vars: ${leaks.join(', ')}`);

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${!r.ok && r.hint ? `  -> ${r.hint}` : ''}`);
console.log(failed.length ? `\n${failed.length} check(s) failed.` : '\nAll submission checks passed.');
process.exit(failed.length ? 1 : 0);
