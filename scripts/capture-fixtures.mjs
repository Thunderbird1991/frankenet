// FRANKENET fixture capture. Saves REAL API responses for adapter tests.
// Run: npm run fixtures:capture
// Each file is { source, capturedAt, httpStatus, raw } in src/adapters/__fixtures__/.
// Fixtures are never edited by hand. To change one, run this script again.
// Current captures: RIPEstat rpki-validation (four statuses plus an HTTP 400).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join('src', 'adapters', '__fixtures__');
const TIMEOUT_MS = 30000; // an uncached RIPEstat query took about 6.5 s

const rpki = (asn, prefix) =>
  `https://stat.ripe.net/data/rpki-validation/data.json?resource=${asn}&prefix=${encodeURIComponent(prefix)}&sourceapp=frankenet`;

const CAPTURES = [
  { name: 'ripestat-rpki-valid', url: rpki('AS13335', '1.1.1.0/24') },
  { name: 'ripestat-rpki-invalid-asn', url: rpki('AS12345', '1.1.1.0/24') },
  { name: 'ripestat-rpki-invalid-length', url: rpki('AS13335', '1.1.1.0/25') },
  { name: 'ripestat-rpki-unknown', url: rpki('AS64500', '192.0.2.0/24') },
  { name: 'ripestat-rpki-bad-input-400', url: rpki('AS13335', 'garbage') },
];

async function capture({ name, url }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const raw = await res.json();
    const capturedAt = new Date().toISOString();
    mkdirSync(OUT, { recursive: true });
    writeFileSync(
      join(OUT, `${name}.json`),
      JSON.stringify({ source: url, capturedAt, httpStatus: res.status, raw }, null, 2) + '\n',
    );
    console.log(`SAVED  ${name} (HTTP ${res.status})`);
    return true;
  } catch (error) {
    console.log(`FAILED ${name}: ${String(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// One at a time: be polite to a public API, and keep the output order stable.
let failed = 0;
for (const c of CAPTURES) {
  if (!(await capture(c))) failed++;
}
console.log(`\n${CAPTURES.length - failed}/${CAPTURES.length} fixtures saved to ${OUT}`);
process.exit(failed === 0 ? 0 : 1);
