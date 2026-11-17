// FRANKENET Possession capture (finale-gameplay design 3.7, F27). Saves REAL API responses.
// Run manually: npm run invalid:capture [-- --max-seconds 900 --only length]
// Watches RIS Live (rrc00), applies the shared Candidate_Rules, asks RIPEstat for RFC 6811 validation
// and saves the first `invalid_asn` and the first `invalid_length` result. Nothing is hand written.
// The Candidate_Rules live only in src/floors/finale/candidateRules.ts. This file imports them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANDIDATE_RULES, CandidateQueue, extractCandidates } from '../src/floors/finale/candidateRules';
import type { CandidateCore } from '../src/floors/finale/candidateRules';
import { FINALE_CONFIG } from '../src/floors/finale/config';
import { parseRisUpdate } from '../src/adapters/risLive';
import { RIS_LIVE_SOURCE, RIS_LIVE_URL, RIS_SUBSCRIBE_MESSAGE, PULSE_INTERVAL_MS } from '../src/adapters/risLive';
import { parseRpkiValidation } from '../src/adapters/ripestatRpki';
import type { InvalidCause } from '../src/adapters/ripestatRpki';

type Kind = 'asn' | 'length';

interface KindInfo {
  readonly status: 'invalid_asn' | 'invalid_length';
  readonly cause: InvalidCause;
  readonly name: string;
}

const KINDS: Readonly<Record<Kind, KindInfo>> = {
  asn: { status: 'invalid_asn', cause: 'unauthorized-origin-asn', name: 'finale-possession-invalid-asn' },
  length: { status: 'invalid_length', cause: 'max-length-violation', name: 'finale-possession-invalid-length' },
};

interface Candidate extends CandidateCore {
  readonly frame: string;
  readonly timestampMs: number;
}

const OUT = join('data', 'cache', 'finale');
const REQUEST_INTERVAL_MS = 1000;
const MAX_IN_FLIGHT = 4;
const REQUEST_TIMEOUT_MS = 30_000;

function parseArgs(argv: readonly string[]): { maxSeconds: number; wanted: Kind[] } {
  let maxSeconds = 600;
  let wanted: Kind[] = ['asn', 'length'];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--max-seconds') {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) throw new Error('--max-seconds needs a positive number');
      maxSeconds = n;
    } else if (a === '--only') {
      const v = argv[++i];
      if (v !== 'asn' && v !== 'length') throw new Error('--only needs asn or length');
      wanted = [v];
    } else {
      throw new Error(`unknown argument ${String(a)}`);
    }
  }
  return { maxSeconds, wanted };
}

const { maxSeconds, wanted } = parseArgs(process.argv.slice(2));
const missing = new Set<Kind>(wanted);

const stats = { frames: 0, malformed: 0, queued: 0, calls: 0, valid: 0, notFound: 0, invalidAsn: 0, invalidLength: 0, invalidOther: 0, failed: 0 };

const queue = new CandidateQueue<Candidate>(FINALE_CONFIG.finder.queueSize);
let latestFrame: string | null = null;
let inFlight = 0;
let ws: WebSocket | null = null;
let finished = false;

console.log(`Candidate_Rules: ${CANDIDATE_RULES}`);
console.log(`Looking for: ${wanted.map((k) => KINDS[k].status).join(', ')} (max ${maxSeconds} s)\n`);

function save(kind: Kind, c: Candidate, source: string, capturedAt: string, rpki: unknown): void {
  const info = KINDS[kind];
  const stamp = capturedAt.replace(/[:.]/g, '-');
  mkdirSync(OUT, { recursive: true });
  const file = {
    name: info.name,
    source,
    capturedAt,
    provenance: 'CACHED_SNAPSHOT',
    raw: {
      rpki,
      ris: { source: RIS_LIVE_SOURCE, capturedAt: new Date(c.timestampMs).toISOString(), frame: c.frame },
    },
  };
  writeFileSync(join(OUT, `${stamp}__${info.name}.json`), JSON.stringify(file, null, 2));
  missing.delete(kind);
  console.log(`SAVED  ${info.name} (AS${c.asn} ${c.prefix})`);
}

async function check(c: Candidate): Promise<void> {
  const source = `https://stat.ripe.net/data/rpki-validation/data.json?resource=AS${c.asn}&prefix=${encodeURIComponent(c.prefix)}&sourceapp=frankenet`;
  stats.calls++;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(source, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const capturedAt = new Date().toISOString();
    if (!res.ok) {
      stats.failed++;
      return;
    }
    const body: unknown = await res.json();
    const parsed = parseRpkiValidation(body, { asn: c.asn, prefix: c.prefix });
    if (!parsed.ok) {
      stats.failed++;
      return;
    }
    const v = parsed.value;
    if (v.state === 'Valid') stats.valid++;
    else if (v.state === 'NotFound') stats.notFound++;
    else if (v.invalidCause === 'unauthorized-origin-asn') stats.invalidAsn++;
    else if (v.invalidCause === 'max-length-violation') stats.invalidLength++;
    else stats.invalidOther++; // `invalid` with no cause is never saved
    if (v.state !== 'Invalid') return;
    for (const kind of missing) {
      if (v.invalidCause === KINDS[kind].cause) {
        save(kind, c, source, capturedAt, body);
        break;
      }
    }
  } catch {
    stats.failed++;
  } finally {
    clearTimeout(timer);
    inFlight--;
  }
}

function connect(): void {
  if (finished) return;
  const sock = new WebSocket(RIS_LIVE_URL);
  ws = sock;
  sock.onopen = () => sock.send(RIS_SUBSCRIBE_MESSAGE);
  sock.onmessage = (ev: MessageEvent) => {
    const data: unknown = ev.data;
    if (typeof data !== 'string') return;
    stats.frames++;
    latestFrame = data;
  };
  sock.onclose = () => {
    if (!finished) setTimeout(connect, 1000);
  };
  sock.onerror = () => {
    // onclose follows and reconnects.
  };
}

function finish(): void {
  if (finished) return;
  finished = true;
  clearInterval(sampleTimer);
  clearInterval(requestTimer);
  clearInterval(doneTimer);
  clearTimeout(deadlineTimer);
  ws?.close();
  console.log(
    `\nframes ${stats.frames}, malformed ${stats.malformed}, candidates queued ${stats.queued}, RIPEstat calls ${stats.calls}, ` +
      `failed ${stats.failed}, Valid ${stats.valid}, NotFound ${stats.notFound}, ` +
      `Invalid asn ${stats.invalidAsn} / length ${stats.invalidLength} / unspecified ${stats.invalidOther}`,
  );
  if (missing.size === 0) {
    console.log('Both requested captures saved.');
    process.exit(0);
  }
  for (const kind of missing) console.log(`MISSING ${KINDS[kind].name} (${KINDS[kind].status})`);
  process.exit(1);
}

// Newest frame, at most once per PULSE_INTERVAL_MS (the same cap as the game).
const sampleTimer = setInterval(() => {
  const frame = latestFrame;
  latestFrame = null;
  if (frame === null) return;
  const u = parseRisUpdate(frame);
  if (!u.ok) {
    stats.malformed++;
    return;
  }
  for (const core of extractCandidates(u.value)) {
    if (queue.add({ ...core, frame, timestampMs: u.value.timestampMs })) stats.queued++;
  }
}, PULSE_INTERVAL_MS);

// At most one RIPEstat request per second, at most four in flight.
const requestTimer = setInterval(() => {
  if (inFlight >= MAX_IN_FLIGHT) return;
  const c = queue.take();
  if (c === null) return;
  inFlight++;
  void check(c);
}, REQUEST_INTERVAL_MS);

const doneTimer = setInterval(() => {
  if (missing.size === 0) finish();
}, 250);
const deadlineTimer = setTimeout(finish, maxSeconds * 1000);

connect();
