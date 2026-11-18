// FRANKENET ghost capture. Saves REAL API responses with source + capturedAt.
// Run manually: npm run ghosts:capture   (or nightly via a Kiro Crew command job)
// No LLM involved, so a Crew command job running this costs zero credits.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';

// Node tries IPv6 and IPv4 in turn ("happy eyeballs") and gives each attempt only 250 ms by default.
// On a high-latency path to stat.ripe.net that is too short, so fetch fails with ETIMEDOUT.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

const OUT = join('data', 'cache', 'ghosts', 'nightly');
const TIMEOUT_MS = 15000;

// Edit this watchlist freely. Keep it small to respect public API limits.
const RPKI_WATCH = [
  { asn: 'AS13335', prefix: '1.1.1.0/24' },   // Cloudflare
  { asn: 'AS15169', prefix: '8.8.8.0/24' },   // Google DNS
  { asn: 'AS32934', prefix: '157.240.0.0/16' } // Meta
];

const now = new Date();
const stamp = now.toISOString().replace(/[:.]/g, '-');
const dayAgo = Math.floor(now.getTime() / 1000) - 86400;
const nowSec = Math.floor(now.getTime() / 1000);

const sources = [
  ...RPKI_WATCH.map(({ asn, prefix }) => ({
    name: `ripestat-rpki-${asn}`,
    url: `https://stat.ripe.net/data/rpki-validation/data.json?resource=${asn}&prefix=${encodeURIComponent(prefix)}&sourceapp=frankenet`
  })),
  {
    name: 'ioda-outage-events-24h',
    url: `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?from=${dayAgo}&until=${nowSec}&limit=50`
  }
];

async function grab({ name, url }) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const raw = await res.json();
    return { name, ok: res.ok, status: res.status, snapshot: { source: url, capturedAt: now.toISOString(), provenance: 'CACHED_SNAPSHOT', raw } };
  } catch (err) {
    return { name, ok: false, status: 0, error: String(err) };
  } finally {
    clearTimeout(t);
  }
}

mkdirSync(OUT, { recursive: true });
const results = await Promise.all(sources.map(grab));
let saved = 0;
for (const r of results) {
  if (r.ok) {
    writeFileSync(join(OUT, `${stamp}__${r.name}.json`), JSON.stringify(r.snapshot, null, 2));
    saved++;
    console.log(`SAVED  ${r.name}`);
  } else {
    console.log(`SKIP   ${r.name} (status ${r.status}${r.error ? `, ${r.error}` : ''})`);
  }
}
console.log(`\n${saved}/${results.length} snapshots saved to ${OUT}`);
// Never fail the cron just because one public API was slow.
process.exit(0);
