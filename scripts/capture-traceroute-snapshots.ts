// FRANKENET Floor 1 traceroute capture (floor1-gameplay design, "Snapshots and fallback"). Saves REAL API responses.
// Run manually: npm run traceroute:capture
//
// For each Floor 1 Target it runs the same live Globalping measurement the game runs
// (TRACEROUTE_QUERY, adapter fetchTracerouteLive), validates the untouched final body, and saves it with its
// source and capturedAt. Nothing is hand written. A Target that fails a check writes nothing, and the script
// exits 1 after trying every Target.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';
import { GLOBALPING_BASE, fetchTracerouteLive, parseTraceroute } from '../src/adapters/globalping';
import { createDefaultContext } from '../src/adapters/context';
import { TARGETS, TRACEROUTE_QUERY } from '../src/floors/floor1/config';

// See docs/AGENT_CATCHES.md (2026-11-18): Node's default 250 ms happy-eyeballs attempt timeout is too short here.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

const OUT = join('data', 'cache', 'globalping');
const TOTAL_TIMEOUT_MS = 90_000;

const snapshotName = (target: string): string => `globalping-traceroute-${target.replace(/[^0-9a-zA-Z]+/g, '-')}`;

async function capture(target: (typeof TARGETS)[number]): Promise<string | null> {
  const name = snapshotName(target);
  const ctx = createDefaultContext({ env: 'node' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TOTAL_TIMEOUT_MS);
  try {
    const query = TRACEROUTE_QUERY(target);
    console.log(`Measuring ${target} with ${JSON.stringify({ locations: query.locations, limit: query.limit })}`);
    const live = await fetchTracerouteLive(query, target, ctx, ctrl.signal);
    if (!live.ok) return `live request failed: ${live.error.message}`;
    const parsed = parseTraceroute(live.value.raw);
    if (!parsed.ok) return `response did not parse: ${parsed.error.message}`;
    const m = parsed.value;
    if (m.target.toLowerCase() !== target) return `payload is for ${m.target}, not ${target}`;
    if (m.status !== 'finished') return `measurement status is ${m.status}`;
    const good = m.results.filter((r) => r.status === 'finished' && r.hops.length >= 1);
    if (good.length < 1) return 'no finished probe with at least 1 hop';

    for (const r of m.results) {
      console.log(
        `  probe ${r.probe.country} ${r.probe.city} AS${r.probe.asn} ${r.probe.network}: ${r.status}, ${r.hops.length} hops`,
      );
    }
    console.log(`  probesCount ${m.probesCount}, ${good.length} usable`);

    const stamp = live.value.receivedAt.replace(/[:.]/g, '-');
    mkdirSync(OUT, { recursive: true });
    const file = {
      name,
      source: `${GLOBALPING_BASE}/${m.measurementId}`,
      capturedAt: live.value.receivedAt,
      provenance: 'CACHED_SNAPSHOT',
      raw: live.value.raw,
    };
    const path = join(OUT, `${stamp}__${name}.json`);
    writeFileSync(path, JSON.stringify(file, null, 2) + '\n');
    console.log(`SAVED  ${path}`);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  let failed = 0;
  for (const target of TARGETS) {
    const reason = await capture(target);
    if (reason !== null) {
      failed++;
      console.error(`FAILED ${snapshotName(target)}: ${reason}`);
    }
  }
  if (failed > 0) process.exitCode = 1;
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

main()
  .catch((e: unknown) => {
    console.error(`FAILED ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(closeHandles);
