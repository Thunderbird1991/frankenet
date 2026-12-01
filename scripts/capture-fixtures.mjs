// FRANKENET fixture capture. Saves REAL API responses for adapter tests.
// Run all:   npm run fixtures:capture
// Run one:   npm run fixtures:capture -- --only <name>     (names are printed as SAVED lines)
// Each HTTP file is { source, capturedAt, httpStatus, raw } in src/adapters/__fixtures__/.
// Globalping files add `headers` and `create`. RIS Live captures are WebSocket captures, so they have
// no httpStatus (a WebSocket gives the page no HTTP status); they keep source, capturedAt and raw.
// Fixtures are never edited by hand. To change one, run this script again.
// Captures run one at a time in a fixed order: RIPEstat (rpki-validation x5, network-info), IODA (events,
// summary, signals), Globalping (two traceroutes, 250 per hour limit, run rarely), RIS Live (fixture, sample).
// A failed capture prints FAILED and the run continues. Exit code is 1 if any capture failed, 2 for an unknown --only name.
// Ghost captures of past events are NOT here: see scripts/capture-ghosts.mjs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';

// Node tries IPv6 and IPv4 in turn ("happy eyeballs") and gives each attempt only 250 ms by default.
// On a high-latency path to stat.ripe.net that is too short, so fetch fails with ETIMEDOUT.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

const OUT = join('src', 'adapters', '__fixtures__');
const TIMEOUT_MS = 30000; // an uncached RIPEstat query took about 6.5 s

function save(name, body, indent) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(body, null, indent) + '\n');
}

const rpki = (asn, prefix) =>
  `https://stat.ripe.net/data/rpki-validation/data.json?resource=${asn}&prefix=${encodeURIComponent(prefix)}&sourceapp=frankenet`;

const HTTP_CAPTURES = [
  { name: 'ripestat-rpki-valid', url: rpki('AS13335', '1.1.1.0/24') },
  { name: 'ripestat-rpki-invalid-asn', url: rpki('AS12345', '1.1.1.0/24') },
  { name: 'ripestat-rpki-invalid-length', url: rpki('AS13335', '1.1.1.0/25') },
  { name: 'ripestat-rpki-unknown', url: rpki('AS64500', '192.0.2.0/24') },
  { name: 'ripestat-rpki-bad-input-400', url: rpki('AS13335', 'garbage') },
  // Hop ASN lookup: Cogent router hop seen in a traceroute on 2026-11-15.
  {
    name: 'ripestat-network-info-154-54-164-233',
    url: 'https://stat.ripe.net/data/network-info/data.json?resource=154.54.164.233&sourceapp=frankenet',
  },
  // Possessed Mode origin lookup for a typed prefix: the RIPE NCC RPKI test beacon (exact prefix) and a
  // longer prefix inside it (not announced as such, so RIPEstat aligns to the covering /24).
  {
    name: 'ripestat-prefix-overview-beacon',
    url: 'https://stat.ripe.net/data/prefix-overview/data.json?resource=93.175.147.0%2F24&sourceapp=frankenet',
  },
  {
    name: 'ripestat-prefix-overview-less-specific',
    url: 'https://stat.ripe.net/data/prefix-overview/data.json?resource=93.175.147.0%2F25&sourceapp=frankenet',
  },
];

// IODA v2. Times are epoch seconds (relative values such as "-7d" are NOT parsed: the API echoes from: 0).
// Confirmed live on 2026-11-23, see docs/AGENT_CATCHES.md.
const IODA = 'https://api.ioda.inetintel.cc.gatech.edu/v2';
const nowS = Math.floor(Date.now() / 1000);
const DAY_S = 86_400;
const iodaWindow = (secs) => `from=${nowS - secs}&until=${nowS}`;
HTTP_CAPTURES.push(
  { name: 'ioda-outages-events', url: `${IODA}/outages/events?entityType=country&${iodaWindow(7 * DAY_S)}&limit=5` },
  { name: 'ioda-outages-summary', url: `${IODA}/outages/summary?entityType=country&${iodaWindow(7 * DAY_S)}&orderBy=score/desc&limit=3` },
  { name: 'ioda-signals-asn-13335-bgp', url: `${IODA}/signals/raw/asn/13335?${iodaWindow(6 * 3600)}&datasource=bgp&maxPoints=6` },
  { name: 'ioda-signals-asn-13335-ping-slash24', url: `${IODA}/signals/raw/asn/13335?${iodaWindow(6 * 3600)}&datasource=ping-slash24&maxPoints=6` },
);

async function captureHttp({ name, url }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const raw = await res.json();
    save(name, { source: url, capturedAt: new Date().toISOString(), httpStatus: res.status, raw }, 2);
    console.log(`SAVED  ${name} (HTTP ${res.status})`);
    return true;
  } catch (error) {
    console.log(`FAILED ${name}: ${String(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// RIS Live (WebSocket). Needs Node 22+ for the global WebSocket.
// rrc00 sent about 280 to 620 updates a second in the captures so far (the rate varies), at about
// 450 bytes each, so 65 seconds is roughly 8 to 18 MB. The fixture
// keeps every Nth update plus the first few unusual ones (withdrawal-only, nested path). Counts in `summary` cover ALL frames received, so they are exact.
// Every kept frame is the untouched text as received, with its receive offset in ms.
// ---------------------------------------------------------------------------
const RIS_URL = 'wss://ris-live.ripe.net/v1/ws/?client=frankenet';
const RIS_SUBSCRIBE = { type: 'ris_subscribe', data: { host: 'rrc00', type: 'UPDATE', socketOptions: { acknowledge: true } } };
const RIS_CONNECT_TIMEOUT_MS = 8_000;
const RIS_PING_AT_MS = 20_000; // one ping, to see whether a pong really comes back

// Two RIS Live captures:
//  - fixture: a test fixture in src/adapters/__fixtures__/ (65 s, every 40th update plus unusual ones).
//  - snapshot: a bundled replay sample in data/cache/ris-live/ (30 s, every 50th update, written in
//    the SnapshotFile shape with the `<stamp>__<name>.json` file name the loaders expect).
const RIS_CAPTURES = [
  { name: 'ris-live-rrc00-60s', kind: 'fixture', durationMs: 65_000, stride: 40, maxUnusual: 50, ping: true },
  { name: 'ris-live-rrc00-sample', kind: 'snapshot', durationMs: 30_000, stride: 50, maxUnusual: 0, ping: false },
];

function classify(text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return { kind: 'unparseable' };
  }
  if (msg === null || typeof msg !== 'object') return { kind: 'unparseable' };
  if (msg.type !== 'ris_message') return { kind: 'other', type: String(msg.type) };
  const d = msg.data ?? {};
  const path = Array.isArray(d.path) ? d.path : [];
  const announced = Array.isArray(d.announcements) ? d.announcements.reduce((n, a) => n + (a.prefixes?.length ?? 0), 0) : 0;
  const withdrawn = Array.isArray(d.withdrawals) ? d.withdrawals.length : 0;
  return {
    kind: 'update',
    withdrawalOnly: announced === 0 && withdrawn > 0,
    announcedOnly: announced > 0 && withdrawn === 0,
    both: announced > 0 && withdrawn > 0,
    emptyPath: path.length === 0,
    nestedPath: path.some((p) => Array.isArray(p)),
    lastIsSet: Array.isArray(path[path.length - 1]),
    originAttr: d.origin,
  };
}

async function captureRisLive(cfg) {
  const { name, kind, durationMs: RIS_DURATION_MS, stride: RIS_STRIDE, maxUnusual: RIS_MAX_UNUSUAL, ping } = cfg;
  const frames = [];
  const summary = {
    totalFrames: 0,
    byType: {},
    updates: 0,
    withdrawalOnly: 0,
    announcedOnly: 0,
    announcedAndWithdrawn: 0,
    emptyPath: 0,
    pathsWithNestedArray: 0,
    pathsEndingInNestedArray: 0,
    unparseable: 0,
    originAttributeValues: {},
  };
  const events = []; // close, error, ping, pong with offsets
  let ackOffsetMs = null;
  let ackText = null;
  let startedAt = null;
  let t0 = 0;
  let kept = 0;
  let keptWithdrawalOnly = 0;
  let keptNested = 0;

  const ws = new WebSocket(RIS_URL);
  // Declared outside the promise, so every timer is cleared once the capture is over and none keeps Node alive.
  let connectTimer;
  let endTimer;
  let pingTimer;
  const outcome = await new Promise((resolve) => {
    connectTimer = setTimeout(() => resolve('connect-timeout'), RIS_CONNECT_TIMEOUT_MS);
    ws.addEventListener('open', () => {
      t0 = Date.now();
      ws.send(JSON.stringify(RIS_SUBSCRIBE));
    });
    ws.addEventListener('message', (e) => {
      const text = String(e.data);
      const offsetMs = Date.now() - t0;
      const c = classify(text);
      summary.totalFrames++;
      if (c.kind === 'unparseable') {
        summary.unparseable++;
        frames.push({ offsetMs, data: text });
        return;
      }
      if (c.kind === 'other') {
        summary.byType[c.type] = (summary.byType[c.type] ?? 0) + 1;
        if (c.type === 'ris_subscribe_ok' && ackOffsetMs === null) {
          ackOffsetMs = offsetMs;
          ackText = text;
          startedAt = new Date().toISOString();
          clearTimeout(connectTimer);
          endTimer = setTimeout(() => resolve('done'), RIS_DURATION_MS);
          if (ping) {
            pingTimer = setTimeout(() => {
              events.push({ offsetMs: Date.now() - t0, event: 'sent ping' });
              ws.send(JSON.stringify({ type: 'ping' }));
            }, RIS_PING_AT_MS);
          }
        } else {
          events.push({ offsetMs, event: 'frame', data: text });
        }
        return;
      }
      summary.byType.ris_message = (summary.byType.ris_message ?? 0) + 1;
      summary.updates++;
      if (c.withdrawalOnly) summary.withdrawalOnly++;
      if (c.announcedOnly) summary.announcedOnly++;
      if (c.both) summary.announcedAndWithdrawn++;
      if (c.emptyPath) summary.emptyPath++;
      if (c.nestedPath) summary.pathsWithNestedArray++;
      if (c.lastIsSet) summary.pathsEndingInNestedArray++;
      const attr = String(c.originAttr);
      summary.originAttributeValues[attr] = (summary.originAttributeValues[attr] ?? 0) + 1;
      const unusual =
        (c.withdrawalOnly && keptWithdrawalOnly++ < RIS_MAX_UNUSUAL) || (c.nestedPath && keptNested++ < RIS_MAX_UNUSUAL);
      if (unusual || summary.updates % RIS_STRIDE === 1) {
        frames.push({ offsetMs, data: text });
        kept++;
      }
    });
    ws.addEventListener('error', () => events.push({ offsetMs: Date.now() - t0, event: 'error' }));
    ws.addEventListener('close', (e) => {
      events.push({ offsetMs: Date.now() - t0, event: 'close', code: e.code });
      resolve('closed');
    });
  });
  clearTimeout(connectTimer);
  clearTimeout(endTimer);
  clearTimeout(pingTimer);
  // Wait until the socket is really closed before the script goes on (and later exits by itself).
  await closeSocket(ws);

  if (outcome !== 'done') {
    console.log(`FAILED ${name}: ${outcome} (after ${summary.totalFrames} frames) events ${JSON.stringify(events)}`);
    return false;
  }
  const durationMs = Date.now() - t0 - ackOffsetMs;
  const raw = {
    subscribe: RIS_SUBSCRIBE,
    ack: { offsetMs: ackOffsetMs, data: ackText },
    durationMsAfterAck: durationMs,
    sampling: {
      everyNthUpdate: RIS_STRIDE,
      plus:
        RIS_MAX_UNUSUAL > 0
          ? `the first ${RIS_MAX_UNUSUAL} withdrawal-only updates and the first ${RIS_MAX_UNUSUAL} updates with a nested path array`
          : 'nothing',
      keptUpdates: kept,
    },
    summary,
    events,
    frames,
  };
  if (kind === 'fixture') {
    save(name, { source: RIS_URL, capturedAt: startedAt, raw }, undefined); // capturedAt: when the subscription was acknowledged
  } else {
    const dir = join('data', 'cache', 'ris-live');
    mkdirSync(dir, { recursive: true });
    const stamp = startedAt.replace(/[:.]/g, '-');
    writeFileSync(
      join(dir, `${stamp}__${name}.json`),
      JSON.stringify({ name, source: RIS_URL, capturedAt: startedAt, provenance: 'CACHED_SNAPSHOT', raw }) + '\n',
    );
  }
  console.log(`SAVED  ${name} (${summary.totalFrames} frames received in ${durationMs} ms after the ack, ${frames.length} kept)`);
  console.log(`       summary ${JSON.stringify(summary)}`);
  console.log(`       events  ${JSON.stringify(events.map((e) => ({ ...e, data: e.data?.slice(0, 120) })))}`);
  return true;
}

// ---------------------------------------------------------------------------
// Globalping traceroute: POST /v1/measurements, then poll GET /v1/measurements/{id},
// waiting 500 ms AFTER each response. Anonymous limit is 250 measurements per hour, so run
// these once. With several locations the API takes the probe count per location (each
// location gets 1 probe), so the three-country capture sends no top-level `limit`.
// File: { source, capturedAt, httpStatus, raw: <final measurement body>, headers, create: {...} }.
// ---------------------------------------------------------------------------
const GP_BASE = 'https://api.globalping.io/v1/measurements';
const GP_TOTAL_TIMEOUT_MS = 60_000;
const GP_HEADERS = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-credits-remaining', 'x-request-cost'];
const GP_CAPTURES = [
  {
    name: 'globalping-traceroute-1probe',
    body: { type: 'traceroute', target: 'one.one.one.one', limit: 1, locations: [{ country: 'US' }] },
  },
  {
    name: 'globalping-traceroute-3probes',
    body: {
      type: 'traceroute',
      target: 'one.one.one.one',
      locations: [{ country: 'US' }, { country: 'DE' }, { country: 'JP' }],
    },
  },
];

const pick = (res) => Object.fromEntries(GP_HEADERS.filter((h) => res.headers.has(h)).map((h) => [h, res.headers.get(h)]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function captureGlobalping({ name, body }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GP_TOTAL_TIMEOUT_MS);
  try {
    const created = await fetch(GP_BASE, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const createBody = await created.json();
    const create = { request: body, httpStatus: created.status, headers: pick(created), body: createBody };
    if (created.status !== 202) {
      console.log(`FAILED ${name}: create returned HTTP ${created.status} ${JSON.stringify(createBody)}`);
      return false;
    }
    const url = `${GP_BASE}/${createBody.id}`;
    let res;
    let raw;
    for (;;) {
      await sleep(500); // wait after the previous response, never in parallel with it
      res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
      raw = await res.json();
      if (res.status !== 200 || raw.status !== 'in-progress') break;
    }
    save(name, { source: url, capturedAt: new Date().toISOString(), httpStatus: res.status, raw, headers: pick(res), create }, 2);
    console.log(`SAVED  ${name} (HTTP ${res.status}, status ${raw.status}, ${raw.results?.length} results of ${createBody.probesCount} probes)`);
    return res.status === 200 && raw.status !== 'in-progress';
  } catch (error) {
    console.log(`FAILED ${name}: ${String(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Closes a WebSocket and resolves when it is closed (or after 3 s, so a dead peer cannot hang the script). */
function closeSocket(socket) {
  return new Promise((resolve) => {
    if (socket.readyState === 3) return resolve(); // already CLOSED
    const timer = setTimeout(resolve, 3000);
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      socket.close();
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

const ALL = [
  ...HTTP_CAPTURES.map((c) => ({ name: c.name, run: () => captureHttp(c) })),
  ...GP_CAPTURES.map((c) => ({ name: c.name, run: () => captureGlobalping(c) })),
  ...RIS_CAPTURES.map((c) => ({ name: c.name, run: () => captureRisLive(c) })),
];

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

const onlyAt = process.argv.indexOf('--only');
const only = onlyAt === -1 ? null : process.argv[onlyAt + 1];
const selected = only === null ? ALL : ALL.filter((c) => c.name === only);
if (selected.length === 0) {
  console.log(`No capture named "${only}". Names: ${ALL.map((c) => c.name).join(', ')}`);
  process.exitCode = 2;
} else {
  // One at a time: be polite to public APIs, and keep the output order stable.
  let failed = 0;
  try {
    for (const c of selected) {
      // A capture that throws (for example no global WebSocket) must not stop the others.
      let done = false;
      try {
        done = await c.run();
      } catch (error) {
        console.log(`FAILED ${c.name}: ${String(error)}`);
      }
      if (!done) failed++;
    }
  } finally {
    await closeHandles();
  }
  console.log(`\n${selected.length - failed}/${selected.length} fixtures saved to ${OUT}`);
  process.exitCode = failed === 0 ? 0 : 1;
}
