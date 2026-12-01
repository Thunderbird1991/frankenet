// FRANKENET outage case capture (Floor 2 ghost). Saves REAL IODA responses with source + capturedAt.
// Run: npm run outage:capture -- --ghost rogers-2022-07-08
// Nothing is hand written, edited or smoothed. Every file holds the untouched IODA body in `raw`.
//
// What it does for a ghost event:
//  1. Reads the IODA events of the entity around the date (the start time is READ, never assumed).
//  2. Picks the anchor event: only `bgp` and `ping-slash24` events, highest score first (same rule as
//     the Floor 2 selection in .kiro/specs/floor2-gameplay/design.md).
//  3. Refuses to continue if the anchor start is not the `occurredAt` the maintainer confirmed.
//  4. Requests bgp, ping-slash24 and merit-nt over the Case_Window (12 h before the start, up to 24 h after, 1800 s step).
//  5. Checks the structure (series present, step at most 3600 s, enough baseline and event points).
//     bgp and ping-slash24 must pass. merit-nt is saved even when empty (reported as EMPTY).
//     It does NOT decide a verdict: the rules engine does (src/floors/floor2/rules.ts).
//  6. Writes files only if every check passed. On any failure nothing is written and the exit code is 1.
//
// Output: data/cache/ghosts/<id>/<stamp>__ghost-<id>-ioda-*.json and manifest.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';

// Node's 250 ms happy-eyeballs default is too short on some paths (see docs/AGENT_CATCHES.md, 2026-11-18).
setDefaultAutoSelectFamilyAttemptTimeout(1000);

const IODA = 'https://api.ioda.inetintel.cc.gatech.edu/v2';
const TIMEOUT_MS = 30_000;
// The anchor event is read from these two. `merit-nt` (the telescope) is captured too, but an empty or
// unusable `merit-nt` response is saved as it is and reported, never fatal: the ghost then stays Inconclusive.
const DATASOURCES = ['bgp', 'ping-slash24'];
const TELESCOPE = 'merit-nt';
const WINDOW = { baselineSeconds: 43_200, maxEventSeconds: 86_400, stepSeconds: 1_800, maxStepSeconds: 3_600 };
const MIN_BASELINE_POINTS = 6;
const MIN_EVENT_POINTS = 2;

// Ghost events. `occurredAt` was confirmed by the maintainer on 2026-11-23 and is verified against IODA below.
const GHOSTS = {
  'rogers-2022-07-08': {
    entityType: 'asn',
    entityCode: '812',
    searchFrom: '2022-07-07T00:00:00Z',
    searchUntil: '2022-07-10T00:00:00Z',
    title: 'AS812 (ROGERS-COMMUNICATIONS) outage seen by IODA',
    occurredAt: '2022-07-08T08:40:00Z',
  },
};

const isoSeconds = (epochS) => new Date(epochS * 1000).toISOString().replace('.000Z', 'Z');
const epochOf = (iso) => Math.floor(Date.parse(iso) / 1000);

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const raw = await res.json();
    return { ok: res.ok, status: res.status, raw, capturedAt: new Date().toISOString() };
  } finally {
    clearTimeout(timer);
  }
}

function stats(values) {
  const nums = values.filter((v) => v !== null);
  return {
    points: values.length,
    nulls: values.length - nums.length,
    min: nums.length ? Math.min(...nums) : null,
    max: nums.length ? Math.max(...nums) : null,
  };
}

/** Structure check of one signals response. Returns { series } or { problem }. */
function checkSeries(body, datasource, startS, entityCode) {
  if (body.error !== null && body.error !== undefined) return { problem: `${datasource}: IODA error ${JSON.stringify(body.error)}` };
  const group = Array.isArray(body.data) ? body.data[0] : undefined;
  if (!Array.isArray(group)) return { problem: `${datasource}: data is not an array of arrays` };
  const series = group.find((s) => s && s.datasource === datasource && String(s.entityCode) === entityCode);
  if (!series) return { problem: `${datasource}: IODA returned no series for the entity` };
  const { from, step, values } = series;
  if (![from, step].every((n) => typeof n === 'number' && Number.isFinite(n))) return { problem: `${datasource}: from or step missing` };
  if (step > WINDOW.maxStepSeconds) return { problem: `${datasource}: step ${step} s is above ${WINDOW.maxStepSeconds} s` };
  if (!Array.isArray(values) || values.length === 0) return { problem: `${datasource}: no values` };
  if (!values.every((v) => v === null || (typeof v === 'number' && Number.isFinite(v)))) return { problem: `${datasource}: a value is not a number or null` };
  let baseline = 0;
  let event = 0;
  values.forEach((v, i) => {
    if (v === null) return;
    if (from + i * step < startS) baseline++;
    else event++;
  });
  if (baseline < MIN_BASELINE_POINTS) return { problem: `${datasource}: only ${baseline} non-null baseline points` };
  if (event < MIN_EVENT_POINTS) return { problem: `${datasource}: only ${event} non-null event points` };
  return { series, baselinePoints: baseline, eventPoints: event };
}

async function captureGhost(id) {
  const g = GHOSTS[id];
  if (!g) {
    console.log(`No ghost named "${id}". Known: ${Object.keys(GHOSTS).join(', ')}`);
    return 2;
  }
  const run = new Date();
  const stamp = run.toISOString().replace(/[:.]/g, '-');

  // 1. events
  const eventsUrl =
    `${IODA}/outages/events?entityType=${g.entityType}&entityCode=${g.entityCode}` +
    `&from=${epochOf(g.searchFrom)}&until=${epochOf(g.searchUntil)}&limit=20`;
  const events = await getJson(eventsUrl);
  if (!events.ok || events.raw.error !== null || !Array.isArray(events.raw.data)) {
    console.log(`FAILED events: HTTP ${events.status}, error ${JSON.stringify(events.raw?.error)}`);
    return 1;
  }
  const location = `${g.entityType}/${g.entityCode}`;
  const seen = events.raw.data.filter((e) => e && e.location === location);
  for (const e of seen) console.log(`EVENT  ${e.datasource.padEnd(13)} start ${isoSeconds(e.start)} duration ${e.duration}s score ${Math.round(e.score)}`);

  // 2. anchor
  const candidates = seen
    .filter((e) => DATASOURCES.includes(e.datasource) && typeof e.start === 'number' && typeof e.duration === 'number')
    .sort((a, b) => b.score - a.score || b.start - a.start);
  const anchor = candidates[0];
  if (!anchor) {
    console.log('FAILED no bgp or ping-slash24 event for the entity in the search window');
    return 1;
  }
  console.log(`ANCHOR ${anchor.datasource} start ${isoSeconds(anchor.start)} (${anchor.start})`);

  // 3. the manifest states a fact: it must match what IODA says and what the maintainer confirmed
  if (isoSeconds(anchor.start) !== g.occurredAt) {
    console.log(`FAILED anchor start ${isoSeconds(anchor.start)} is not the confirmed occurredAt ${g.occurredAt}. Nothing written.`);
    return 1;
  }

  // 4. window
  const nowRounded = Math.floor(Date.now() / 1000 / 300) * 300;
  const fromS = anchor.start - WINDOW.baselineSeconds;
  const untilS = Math.min(anchor.start + Math.max(anchor.duration, 3600), anchor.start + WINDOW.maxEventSeconds, nowRounded);
  const maxPoints = Math.min(1000, Math.max(1, Math.round((untilS - fromS) / WINDOW.stepSeconds)));
  console.log(`WINDOW from ${fromS} (${isoSeconds(fromS)}) until ${untilS} (${isoSeconds(untilS)}) maxPoints ${maxPoints}`);

  const files = [];
  files.push({ name: `ghost-${id}-ioda-events-asn-${g.entityCode}`, url: eventsUrl, got: events });

  for (const ds of DATASOURCES) {
    const url =
      `${IODA}/signals/raw/${g.entityType}/${g.entityCode}` +
      `?from=${fromS}&until=${untilS}&datasource=${ds}&maxPoints=${maxPoints}`;
    const got = await getJson(url);
    if (!got.ok) {
      console.log(`FAILED ${ds}: HTTP ${got.status}`);
      return 1;
    }
    // 5. structure check
    const checked = checkSeries(got.raw, ds, anchor.start, g.entityCode);
    if (checked.problem) {
      console.log(`FAILED ${checked.problem}`);
      return 1;
    }
    const s = checked.series;
    const st = stats(s.values);
    console.log(
      `SIGNAL ${ds.padEnd(13)} points ${st.points} step ${s.step}s from ${isoSeconds(s.from)} until ${isoSeconds(s.until)} ` +
        `min ${st.min} max ${st.max} nulls ${st.nulls} (baseline points ${checked.baselinePoints}, event points ${checked.eventPoints})`,
    );
    files.push({ name: `ghost-${id}-ioda-signals-${g.entityType}-${g.entityCode}-${ds}`, url, got });
  }

  // 5b. telescope over the same window. Never fatal; record what IODA says, even when it is empty.
  {
    const url =
      `${IODA}/signals/raw/${g.entityType}/${g.entityCode}` +
      `?from=${fromS}&until=${untilS}&datasource=${TELESCOPE}&maxPoints=${maxPoints}`;
    const got = await getJson(url);
    if (!got.ok) {
      console.log(`FAILED ${TELESCOPE}: HTTP ${got.status}`);
      return 1;
    }
    const checked = checkSeries(got.raw, TELESCOPE, anchor.start, g.entityCode);
    if (checked.problem) {
      console.log(`EMPTY  ${checked.problem}. Saved as returned; record it in docs/AGENT_CATCHES.md. The ghost stays Inconclusive.`);
    } else {
      const s = checked.series;
      const st = stats(s.values);
      console.log(
        `SIGNAL ${TELESCOPE.padEnd(13)} points ${st.points} step ${s.step}s from ${isoSeconds(s.from)} until ${isoSeconds(s.until)} ` +
          `min ${st.min} max ${st.max} nulls ${st.nulls} (baseline points ${checked.baselinePoints}, event points ${checked.eventPoints})`,
      );
    }
    files.push({ name: `ghost-${id}-ioda-signals-${g.entityType}-${g.entityCode}-${TELESCOPE}`, url, got });
  }

  // 6. write, only now
  const dir = join('data', 'cache', 'ghosts', id);
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    const snapshot = {
      name: f.name,
      source: f.url,
      capturedAt: f.got.capturedAt,
      provenance: 'HISTORICAL_GHOST',
      httpStatus: f.got.status,
      raw: f.got.raw,
    };
    writeFileSync(join(dir, `${stamp}__${f.name}.json`), JSON.stringify(snapshot, null, 2) + '\n');
    console.log(`SAVED  ${f.name}`);
  }
  const manifest = { id, title: g.title, occurredAt: g.occurredAt, snapshots: files.map((f) => f.name) };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`SAVED  manifest.json (${manifest.snapshots.length} snapshots) in ${dir}`);
  return 0;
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

const at = process.argv.indexOf('--ghost');
const ghostId = at === -1 ? null : process.argv[at + 1];
if (ghostId === null || ghostId === undefined) {
  console.log('Usage: npm run outage:capture -- --ghost <id>');
  console.log(`Known ghosts: ${Object.keys(GHOSTS).join(', ')}`);
  console.log('Capturing a recent live event is a later task (floor2-gameplay 4.3).');
  process.exitCode = 2;
} else {
  let code = 1;
  try {
    code = await captureGhost(ghostId);
  } catch (error) {
    console.log(`FAILED ${String(error)}`);
  } finally {
    await closeHandles();
  }
  process.exitCode = code;
}
