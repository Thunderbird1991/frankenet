// FRANKENET ghost capture. Saves REAL API responses with source + capturedAt.
// Run manually: npm run ghosts:capture   (or nightly via a Kiro Crew command job)
// No LLM involved, so a Crew command job running this costs zero credits.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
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

// ---- Historical event ghosts: node scripts/capture-ghosts.mjs --event <id> ----
// Each snapshot is a real API response for a past window (HISTORICAL_GHOST), saved untouched.
const EVENT_TIMEOUT_MS = 60000; // RIPEstat took over 30 s on uncached history queries.
const EVENTS = {
  'facebook-2021-10-04': [
    {
      name: 'ghost-facebook-2021-10-04-routing-history-AS32934',
      url: 'https://stat.ripe.net/data/routing-history/data.json?resource=AS32934&starttime=2021-10-04T12:00:00&endtime=2021-10-05T03:00:00&sourceapp=frankenet'
    },
    {
      name: 'ghost-facebook-2021-10-04-bgp-update-activity-AS32934',
      url: 'https://stat.ripe.net/data/bgp-update-activity/data.json?resource=AS32934&starttime=2021-10-04T12:00:00&endtime=2021-10-05T03:00:00&sourceapp=frankenet'
    },
    // 2021-10-04T12:00:00Z to 2021-10-05T03:00:00Z
    {
      name: 'ghost-facebook-2021-10-04-ioda-signals-asn-32934-bgp',
      url: 'https://api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/asn/32934?from=1633348800&until=1633402800&datasource=bgp',
      requireData: true
    },
    {
      name: 'ghost-facebook-2021-10-04-ioda-signals-asn-32934-ping-slash24',
      url: 'https://api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/asn/32934?from=1633348800&until=1633402800&datasource=ping-slash24',
      requireData: true
    }
  ]
};

// An IODA signals response with no series, or only null values, is not a ghost worth keeping.
function hasSignalValues(raw) {
  const groups = Array.isArray(raw?.data) ? raw.data : [];
  return groups.flat().some((s) => Array.isArray(s?.values) && s.values.some((v) => v !== null));
}

/**
 * Closes the keep-alive sockets of fetch (the global undici dispatcher), so Node can exit on its own.
 * Calling process.exit() while they are open triggers a libuv assertion on Windows (exit code 1).
 */
async function closeHandles() {
  try {
    await globalThis[Symbol.for('undici.globalDispatcher.1')]?.close();
  } catch {
    // Nothing left to close.
  }
}

async function runEvent(eventId) {
  const calls = EVENTS[eventId];
  if (!calls) {
    console.log(`Unknown event "${eventId}". Known: ${Object.keys(EVENTS).join(', ')}`);
    process.exitCode = 1;
    return;
  }
  const dir = join('data', 'cache', 'ghosts', eventId);
  mkdirSync(dir, { recursive: true });
  let savedEvent = 0;
  for (const call of calls) {
    // Re-runs fill in only the missing calls, so a retry does not duplicate a saved snapshot.
    if (readdirSync(dir).some((f) => f.endsWith(`__${call.name}.json`))) {
      console.log(`HAVE   ${call.name}`);
      savedEvent++;
      continue;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), EVENT_TIMEOUT_MS);
    try {
      let res;
      let raw;
      let capturedAt;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          capturedAt = new Date();
          res = await fetch(call.url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
          raw = await res.json();
          break;
        } catch (e) {
          if (attempt === 3 || ctrl.signal.aborted) throw e;
          console.log(`RETRY  ${call.name} (${String(e).slice(0, 60)})`);
        }
      }
      if (!res.ok) {
        console.log(`SKIP   ${call.name} (status ${res.status})`);
      } else if (call.requireData && !hasSignalValues(raw)) {
        console.log(`SKIP   ${call.name} (no non-null values)`);
      } else {
        const fileStamp = capturedAt.toISOString().replace(/[:.]/g, '-');
        const snapshot = { name: call.name, source: call.url, capturedAt: capturedAt.toISOString(), provenance: 'HISTORICAL_GHOST', raw };
        writeFileSync(join(dir, `${fileStamp}__${call.name}.json`), JSON.stringify(snapshot, null, 2));
        savedEvent++;
        console.log(`SAVED  ${call.name}`);
      }
    } catch (err) {
      console.log(`SKIP   ${call.name} (${String(err)})`);
    } finally {
      clearTimeout(t);
    }
  }
  console.log(`\n${savedEvent}/${calls.length} ghost snapshots saved to ${dir}`);
}

async function runNightly() {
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
}

// Never fail the cron just because one public API was slow: the exit code stays 0 unless the event id is unknown.
const eventFlag = process.argv.indexOf('--event');
try {
  if (eventFlag !== -1) await runEvent(process.argv[eventFlag + 1]);
  else await runNightly();
} finally {
  await closeHandles();
}
