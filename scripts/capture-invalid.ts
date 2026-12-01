// FRANKENET Possession capture (finale-gameplay design 3.7, F27, F28). Saves REAL API responses.
// Run manually: npm run invalid:capture
//
// The bundled Possession is a RIPE NCC RPKI test beacon (a permanent, deliberately Invalid announcement,
// https://ris.ripe.net/docs/routing-beacons). RIPEstat only, no RIS Live:
//   1. looking-glass for the beacon prefix: the origin ASN the route collectors see in BGP right now.
//   2. rpki-validation for that observed origin ASN and the prefix: must be `invalid_asn`.
// Both untouched responses are saved with their source and capturedAt. Nothing is hand written, and the
// origin ASN is never assumed. If the routing data shows no announcement, or the validation is not
// `invalid_asn`, the script writes nothing and exits 1 with the reason.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';
import { parseRpkiValidation } from '../src/adapters/ripestatRpki';
import { POSSESSION_SNAPSHOT_NAMES, RPKI_TEST_BEACONS, observedOrigin } from '../src/floors/finale/snapshot';

// Node tries IPv6 and IPv4 in turn ("happy eyeballs") and gives each attempt only 250 ms by default.
// On a high-latency path to stat.ripe.net that is too short, so fetch fails with ETIMEDOUT.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

const OUT = join('data', 'cache', 'finale');
const REQUEST_TIMEOUT_MS = 60_000;
const NAME = POSSESSION_SNAPSHOT_NAMES[0];

const listed = RPKI_TEST_BEACONS[0];
if (listed === undefined) throw new Error('no test beacon listed');
const beacon: { readonly prefix: string; readonly cause: string } = listed;

async function getJson(url: string): Promise<{ body: unknown; capturedAt: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const capturedAt = new Date().toISOString();
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return { body: (await res.json()) as unknown, capturedAt };
  } finally {
    clearTimeout(timer);
  }
}

/** A stop that was meant: the message is shown as it is, and the exit code is 1. */
class Stop extends Error {}

function stop(message: string): never {
  throw new Stop(message);
}

/**
 * Closes the keep-alive sockets of fetch (the global undici dispatcher), so Node can exit on its own.
 * Calling process.exit() while they are open triggers a libuv assertion on Windows (exit code 1).
 */
async function closeHandles(): Promise<void> {
  try {
    const dispatcher = (globalThis as unknown as Record<symbol, { close?: () => Promise<void> } | undefined>)[
      Symbol.for('undici.globalDispatcher.1')
    ];
    await dispatcher?.close?.();
  } catch {
    // Nothing left to close.
  }
}

async function main(): Promise<void> {
  const q = encodeURIComponent(beacon.prefix);
  const routingSource = `https://stat.ripe.net/data/looking-glass/data.json?resource=${q}&sourceapp=frankenet`;
  console.log(`Beacon ${beacon.prefix} (RIPE NCC RPKI test beacon)`);
  console.log(`Routing lookup: ${routingSource}`);
  const routing = await getJson(routingSource);
  const seen = observedOrigin(routing.body, beacon.prefix);
  if (!seen.ok) stop(`routing data: ${seen.error.message}`);
  const { originAsn, peers } = seen.value;
  console.log(`Observed origin AS${originAsn} from ${peers} collector peers`);

  const rpkiSource = `https://stat.ripe.net/data/rpki-validation/data.json?resource=AS${originAsn}&prefix=${q}&sourceapp=frankenet`;
  console.log(`RPKI validation: ${rpkiSource}`);
  const rpki = await getJson(rpkiSource);
  const parsed = parseRpkiValidation(rpki.body, { asn: originAsn, prefix: beacon.prefix });
  if (!parsed.ok) stop(`validation did not parse: ${parsed.error.message}`);
  const v = parsed.value;
  if (v.state !== 'Invalid' || v.invalidCause !== beacon.cause) {
    stop(`expected Invalid (${beacon.cause}) but RIPEstat reports ${v.state}${v.invalidCause ? ` (${v.invalidCause})` : ''}`);
  }

  const stamp = rpki.capturedAt.replace(/[:.]/g, '-');
  mkdirSync(OUT, { recursive: true });
  const file = {
    name: NAME,
    source: rpkiSource,
    capturedAt: rpki.capturedAt,
    provenance: 'CACHED_SNAPSHOT',
    raw: {
      rpki: rpki.body,
      routing: { source: routingSource, capturedAt: routing.capturedAt, response: routing.body },
    },
  };
  const path = join(OUT, `${stamp}__${NAME}.json`);
  writeFileSync(path, JSON.stringify(file, null, 2) + '\n');
  console.log(`SAVED  ${path} (AS${originAsn} ${beacon.prefix}, ${v.invalidCause})`);
}

main()
  .catch((e: unknown) => {
    const message =
      e instanceof Error ? `${e.message}${!(e instanceof Stop) && e.cause instanceof Error ? ` (${e.cause.message})` : ''}` : String(e);
    console.error(`FAILED  ${NAME}: ${message}`);
    process.exitCode = 1;
  })
  .finally(closeHandles);
