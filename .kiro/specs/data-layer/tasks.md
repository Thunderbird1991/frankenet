# Data Layer: Implementation Plan

## How to work

- One task at a time. Each task ends with its own tests passing (`npx vitest run <path>`) and `npm run typecheck` clean.
- Tool rules (workflow steering): read and search files with the built-in file tools, check external APIs with the web fetch tool and read the result directly, and use the terminal only for `npm`, `npx`, `node` and `git status/diff/add/log`. Capture scripts are `node` scripts, so they are allowed. Never run `git push`, `git reset` or any delete command without asking.
- After any task that adds or changes an adapter, delegate a review to `network-accuracy-reviewer` and fix every FAIL before ticking the box.
- Property tests are required, not optional.
- If a network fact is unclear, stop and ask the user. Do not guess.

## Priority groups

| Group | Contents | Build when |
|---|---|---|
| **P0** | types, timeout and `fetchJson`, local cache, bundled loader, `resolveTelemetry`, ASN/CIDR/domain normalizers, T568B validator, property tests, RIPEstat RPKI adapter, boundaries test | First |
| **P1** | Globalping and hop ASN enrichment, IODA adapter and proxy, RIS Live stream and replay, `capture-fixtures` script, Facebook ghost capture | After P0 checkpoint |
| **P2** | Cloudflare Radar proxy and adapter | Only after the Cloudflare token exists |

Task ids (`P0-7`, `P1-16` and so on) are referenced from `design.md`.

---

## P0: Core, normalizers, T568B, RPKI

- [x] P0-1. Toolchain check and Node engine
  - Run `npm ls --depth=0`, `npm run typecheck` and `npx vitest run --passWithNoTests`. Record any version problem with TypeScript, Vite or Vitest. Stop and ask if one blocks the work.
  - Set `engines.node` to `>=22` in `package.json`.
  - Confirm `AbortSignal.any` and `AbortSignal.timeout` exist on the installed Node, and note whether `import.meta.glob` is available in the installed Vite (checked for real in P0-7).
  - _Requirements: 20.8_

- [x] P0-2. Core types
  - Create `src/adapters/types.ts` with `ProvenanceBadge`, `GhostEventRef`, `Provenance`, `Telemetry<T>`, `AdapterError`, `AdapterErrorKind`, `Attempt`, `TelemetryResult<T>`, `Result<T, E>`, `Initiator` and `CommonOptions`, as in design section 5.
  - Add helpers `ok()`, `err()`, `adapterError(kind, message, extra)`, `isoUtc(date)`.
  - Add a type-level test (`expectTypeOf`) that `telemetry` is only reachable after narrowing on `ok`.
  - _Requirements: 1.1, 1.2, 1.6, 2.1, 2.2, 2.3, 2.5, 4.8_

- [x] P0-3. Timeout wrapper
  - Implement `src/adapters/http/timeout.ts` with `withTimeout(work, ms, parentSignal)`: one `AbortController`, timer cleared in `finally`, parent listener removed, abort mapped to `timeout`, or to `network` with `aborted: true`.
  - Tests with `vi.useFakeTimers()`: fires at `ms`, timer cleared on success and on abort (`vi.getTimerCount() === 0`), parent abort, a thrown non-abort error becomes `network`.
  - _Requirements: 3.1, 3.2, 3.3, 3.4_

- [x] P0-4. `fetchJson` and timeout constants
  - Implement `src/adapters/http/fetchJson.ts` on top of `withTimeout`: 429 to `rate-limited` (reads `Retry-After`, then `X-RateLimit-Reset`), other non-2xx to `http` (keeps the parsed body), invalid JSON to `parse`, a rejected fetch to `network`.
  - Export `TIMEOUTS` from one file: RIPEstat 10 000, IODA 12 000, Radar 8 000, Globalping create 10 000, Globalping total 40 000, RIS Live connect 8 000.
  - Tests with a fake `fetch`: each mapping above, with and without the headers.
  - _Requirements: 3.5, 3.6, 3.7, 2.1_

- [x] P0-5. Snapshot schema and local cache
  - `src/adapters/cache/snapshot.ts`: `SnapshotFile`, `parseSnapshotFile(unknown)`, key helper. Accept the existing `scripts/capture-ghosts.mjs` shape (no `name`, so take the name from the file name after `__`).
  - `src/adapters/cache/localCache.ts`: `StorageLike`, memory fallback, `frankenet:v1:<adapterId>:<queryKey>` keys, eviction of the oldest 10 on quota error then one retry, corrupt entry deleted and treated as a miss.
  - Tests (opaque `mechanics-` payloads): storage that throws on access, quota error once, corrupt JSON, entry missing `capturedAt`, stale entry still readable.
  - _Requirements: 5.1, 5.2, 5.4, 5.5, 5.6, 5.7, 6.2, 20.7_

- [x] P0-6. Bundled loader interface and Node loader
  - `src/adapters/cache/bundled.ts` (the `BundledLoader` interface and `GhostManifest` parser) and `bundled.node.ts` (`node:fs/promises`): newest `capturedAt` wins for a `name`, malformed or missing files are a miss, `listGhostEvents()` and `findGhost()` read `ghosts/<eventId>/manifest.json`.
  - Tests build a temp directory of `mechanics-` snapshots and one manifest, and check: newest wins, a malformed file is skipped, a missing folder is a miss, a manifest lists its events.
  - _Requirements: 6.1, 6.5, 6.6, 6.7, 7.2, 7.4, 20.7_

- [x] P0-7. Vite bundled loader
  - `src/adapters/cache/bundled.vite.ts` using lazy `import.meta.glob('../../../data/cache/**/*.json')`, one import per file.
  - Verify with `npm run build`: the JSON files appear as separate chunks and the entry chunk size does not grow. Record the entry chunk size before and after in the task notes. Add one placeholder `mechanics-` snapshot only for the check and remove it afterwards.
  - If Vite 8 does not behave as expected, stop and ask.
  - Notes (Vite 8.3.8): entry chunk 526.09 kB before, 531.51 kB after (+5.42 kB). The growth is the loader and parser code. Accepted by the user: the rule is that no snapshot data lands in the entry chunk, and none does. A 200 kB placeholder JSON built as its own chunk and left the entry at 531.51 kB. The placeholder was removed afterwards. Snapshot files must be named `<stamp>__<name>.json`, because the loader picks candidates by the name in the file name.
  - _Requirements: 6.4, 6.6_

- [x] P0-8. Adapter context
  - `src/adapters/context.ts`: `AdapterContext` and `createDefaultContext()` (browser: global `fetch`, localStorage cache, Vite loader, `iodaBase: '/api/ioda'`; Node: fs loader, direct IODA base).
  - Test that a context built with fakes (fetch, clock, memory cache, in-memory loader) satisfies the type and that the default context does not throw when `localStorage` is missing.
  - _Requirements: 14.1, 5.5_

- [x] P0-9. `resolveTelemetry`
  - `src/adapters/cache/resolve.ts` per design 6.3: fresh cache, live, stale and bundled (newest wins), ghost, `unavailable`. Each step in `try/catch`. A payload that fails `parse` is never cached. `initiator: 'user'` implies `preferLive` unless `preferLive === false`.
  - Tests (`mechanics-` payloads and a toy parser): fresh hit; live success writes the cache; live fail with stale only; live fail with bundled newer than stale; bundled payload that fails `parse` is skipped with a `schema` attempt; ghost only gives `HISTORICAL_GHOST` with event metadata; everything fails gives `unavailable` with the attempts listed; `initiator: 'user'` skips a fresh entry; `initiator: 'floor'` serves it; `initiator: 'user'` with `preferLive: false` serves it; a snapshot for a different query is never returned; an exception thrown inside `fetchLive` becomes an error result; cached `capturedAt` is kept, not replaced by the read time.
  - _Requirements: 4.1 to 4.11, 2.1, 2.2, 2.3, 2.4, 1.3, 1.4, 1.5_

- [x] P0-10. ASN normalizer
  - `src/adapters/normalize/asn.ts`: `normalizeAsn()` per design 9.1 with reason codes `empty`, `format`, `zero`, `out-of-range`.
  - Table-driven tests: `13335`, `as13335`, `AS13335`, `As13335`, padded whitespace, `AS0013335`; rejects `0`, `AS`, `4294967296`, `1.10`, `AS 13335`, `13335x`, empty.
  - _Requirements: 8.1 to 8.7_

- [x] P0-11. CIDR parser, IPv4
  - `src/adapters/normalize/cidr.ts`: `parseCidr()` for IPv4 only at first, returning the `ParsedCidr` shape in design 9.2 (`bigint` address and network, `hostBitsSet`, `implicitHost`).
  - Tests: `1.1.1.0/24`, `1.1.1.1/24` (host bits set, canonical `1.1.1.0/24`), `1.1.1.1` (implicit `/32`), `0.0.0.0/0`, `01.1.1.0/24` rejected, octet 256 rejected, `/33` rejected, `/-1`, `/ 24`, `1.1.1/24`.
  - _Requirements: 9.1, 9.2, 9.5, 9.6, 9.7_

- [x] P0-12. CIDR parser, IPv6 and formatter
  - Extend `cidr.ts` with the IPv6 grammar (full, `::`, embedded IPv4 tail, no zone ids, no second `::`, groups of 1 to 4 hex digits, at most 8 groups) and `formatCidr()` with RFC 5952 output.
  - Tests: `2606:4700::/32`, `2001:db8::1/128`, `::/0`, `::1`, `::ffff:192.0.2.1/128` (canonical is pure hex), `fe80::1%eth0` rejected, `1::2::3` rejected, `12345::/16` rejected, `/129` rejected, single zero group not compressed (`2001:db8:0:1:1:1:1:1`), tie between zero runs compresses the first.
  - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7_

- [x] P0-13. Routable address helper
  - `src/adapters/normalize/ip.ts`: `isGloballyRoutable(ip)` using the range list in design 9.3.
  - Tests: first address, last address and one address just outside each listed range.
  - _Requirements: 10.8_

- [x] P0-14. Domain normalizer and target classifier
  - `src/adapters/normalize/domain.ts` and `target.ts`: `normalizeDomain()` and `classifyTarget()`.
  - Tests: `https://Example.COM:8443/path?x#y` gives `example.com`; `bücher.de` gives its punycode form; trailing dot removed; `1.2.3.4` is an IPv4 host prefix and not a domain; `13335` is an ASN; `localhost`, `a..b`, `-a.com`, a 64-character label and a 254-character name are rejected; every function returns a result for arbitrary strings.
  - _Requirements: 10.1 to 10.7_

- [x] P0-15. T568B validator
  - `src/engine/t568b.ts` (pure, no DOM, Three.js or network imports): `T568B_ORDER`, `T568B_PAIRS`, `GIGABIT_1000BASE_T_PAIRS_USED`, `WireColor`, `T568BProblem`, `validateT568B()` per design 9.4.
  - Pin order must read exactly: 1 White/Orange, 2 Orange, 3 White/Green, 4 Blue, 5 White/Blue, 6 Green, 7 White/Brown, 8 Brown.
  - Tests: canonical order valid; the T568A order (white-green, green, white-orange, blue, white-blue, orange, white-brown, brown) invalid with mismatches at pins 1, 2, 3 and 6; empty array, 7 items, 9 items, a duplicate and an unknown color each return their problem code.
  - _Requirements: 18.1 to 18.7_

- [x] P0-16. Property tests: ASN
  - Create `src/adapters/__tests__/telemetry.pbt.test.ts` with the ASN properties from design 9.5: round trip over `fc.integer` with random case, prefix and whitespace; never throws on `fc.string()` and `fc.string({ unit: 'binary' })`; accepted results are in range and idempotent; out-of-range and non-digit strings rejected. `numRuns: 200`.
  - _Requirements: 19.1, 19.2, 19.5_

- [x] P0-17. Property tests: CIDR
  - Add CIDR properties: never throws; generated IPv4 and IPv6 prefixes (random zero runs, random `::` placement, mixed case, embedded IPv4 tail) parse; `canonical` idempotent with `hostBitsSet === false`; host bits of `canonical` are zero; format then parse round trips; out-of-range length rejected; IPv4 leading zero and octet above 255 rejected.
  - _Requirements: 19.3, 9.7, 9.8, 9.9_

- [x] P0-18. Property tests: IPv6 oracle
  - Add the oracle: `net.isIPv6` must agree with `parseCidr(text + '/64').ok` on generated text, and the `canonical` address must equal an RFC 5952 reference formatter written inside the test file (independent code, not imported from `src/`).
  - If the oracle and the parser disagree, stop and ask which one is right before changing either.
  - _Requirements: 19.3_

- [x] P0-19. Property tests: T568B and hook command
  - Add T568B properties: canonical valid; every non-identity permutation invalid with at least 2 mismatches and `expected` equal to `T568B_ORDER[pin - 1]`; any single swap gives exactly 2 mismatches; arbitrary arrays never throw and carry a problem code.
  - Confirm that `npx vitest run src/adapters --reporter=dot` (the `test-adapters-on-save` command) passes in under 60 seconds and that a failing property prints its seed.
  - _Requirements: 19.4, 19.5, 19.6, 18.3, 18.4, 18.5_

- [x] P0-20. RPKI fixtures (first slice of `capture-fixtures`)
  - Create `scripts/capture-fixtures.mjs` with only the RIPEstat `rpki-validation` cases: valid (`AS13335 1.1.1.0/24`), invalid_asn (`AS12345 1.1.1.0/24`), invalid_length (`AS13335 1.1.1.0/25`), unknown (`AS64500 192.0.2.0/24`) and the HTTP 400 case (`prefix=garbage`). Output `src/adapters/__fixtures__/<name>.json` as `{ source, capturedAt, httpStatus, raw }`, with a timeout of 30 s per call (an uncached query took about 6.5 s).
  - Add `npm run fixtures:capture`. Run it, read the files with the file tool and confirm the four `data.status` values and the 400 body match design 2.2. Commit the fixtures. Never edit them by hand.
  - _Requirements: 20.2, 6.3_

- [x] P0-21. RIPEstat RPKI adapter
  - `src/adapters/ripestatRpki.ts`: `getRpkiValidation(input, opts, ctx)` using `normalizeAsn`, `parseCidr`, `resolveTelemetry`, `CommonOptions` and the status table in design 7.2. The parser rejects a payload whose `resource` or `prefix` differs from the request. Return `invalid-input` before any fetch for bad input. It is the only producer of `RpkiState`.
  - Tests with the real fixtures: all four statuses map correctly with the right cause; `validating_roas` origin and `max_length` become numbers; the 400 fixture gives an `http` error; a mutated fixture (title starts "mutated fixture:") with `status: "bogus"` gives a `schema` error and one with `status: "invalid"` gives cause `unspecified`; bad ASN or prefix gives `invalid-input` and no `fetch` call; with `initiator: 'user'` a fresh cache entry is skipped and `LIVE_STREAM` is returned; with `initiator: 'floor'` the fresh entry is served as `CACHED_SNAPSHOT` with the original `capturedAt`; a live failure with no snapshot returns `unavailable`.
  - _Requirements: 13.1 to 13.10, 4.8, 4.9, 4.10_

- [x] P0-22. RPKI accuracy review
  - Delegate `ripestatRpki.ts` and its tests to `network-accuracy-reviewer`. Check: Valid, Invalid, NotFound and Sealed, Cursed, Unprotected map 1:1; Invalid names its cause; no text says a router creates a ROA; ASNs display as `AS13335`. Fix every FAIL.
  - _Requirements: 13.2, 13.8, 13.9_

- [x] P0-23. Barrel and boundaries test
  - `src/adapters/index.ts` exporting the P0 adapters, types, normalizers and the ghost loader, and nothing else. Extend the barrel in later groups.
  - `src/adapters/__tests__/boundaries.test.ts`: fail on `Math.random` anywhere in `src/adapters/**`; fail on `fetch(`, `new WebSocket(` or `XMLHttpRequest` in `src/floors/**` and `src/ui/**`; fail on `: any`, `<any>` or `as any` in `src/adapters/**`. (The scan skips its own file and `__fixtures__`.)
  - _Requirements: 20.1, 20.4, 20.5, 2.5_

- [x] P0-24. P0 checkpoint
  - Run `npm run typecheck`, `npx vitest run` and `npm run build`. Run `npm run audit:submit`.
  - Report to the user: what is done, any open item, and wait for a go-ahead before P1.

---

## P1: Globalping, IODA, RIS Live, ghost capture

### Hop ASN lookup

- [x] P1-1. Fixtures: `network-info`
  - Extend `capture-fixtures.mjs` with one RIPEstat `network-info` call for a public router IP (for example the Cogent hop seen on 2026-11-15, `154.54.164.233`). Run, inspect, commit.
  - _Requirements: 20.2, 12.1_

- [x] P1-2. `network-info` adapter
  - `src/adapters/ripestatNetworkInfo.ts`: `lookupAsnForIp(ip, opts, ctx)` through `resolveTelemetry` (adapter id `ripestat-network-info`, 24 h TTL), plus a `mapWithConcurrency(items, 4, fn)` helper.
  - Tests: the real fixture gives `asns: [174]`, `prefix: '154.48.0.0/12'`; an empty `asns` list (mutated fixture, named) gives an empty result; a private address makes no `fetch` call; the helper never runs more than 4 calls at once (instrumented fake).
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

### Globalping

- [x] P1-3. Fixtures: Globalping
  - Notes (2026-11-22, run once, `x-ratelimit-remaining` 249 then 246 of 250): `globalping-traceroute-1probe`: 1 probe (US, AS36352 HostPapa), finished, 10 hops, hop 3 has no reply (`timings: []`), hop 9 RTT (30.8 ms) is lower than hop 8 (47.7 ms). `globalping-traceroute-3probes`: 3 probes (US AS36352 12 hops, DE AS24940 8 hops, JP AS31898 6 hops, one timed-out hop), all `finished`, none failed. The 3-probe request uses one probe per location and no top-level `limit` (the per-location form guarantees three countries). Poll responses carried no rate-limit headers, so the create response headers are stored under `create.headers`. P1-4 expectations (11 hops, hop 5) must use these real values instead.
  - Extend `capture-fixtures.mjs` with two real measurements: a traceroute to `one.one.one.one` with `limit: 1` from `country: US`, and one with `limit: 3` from three different countries (for example US, DE, JP). Each uses create plus polling that waits 500 ms after each response. Save the final measurement body and the response headers needed (`x-ratelimit-remaining`). Run once only (limit is 250 per hour).
  - Inspect the files. Record in the task notes how many probes each returned and whether any probe failed.
  - _Requirements: 20.2, 11.1, 11.2_

- [x] P1-4. Globalping parser
  - `src/adapters/globalping.ts` (parse part): map **every** `results[]` entry to a `ProbeTrace` and build a `TracerouteMeasurement` per design 7.4. Hop mapping: `timings: []` gives `timedOut: true` and null RTTs; `rttAvgMs` is the mean rounded to 0.1 ms; no reordering or smoothing.
  - Tests: for the `limit: 1` fixture, `results.length === probesCount`, 11 hops, hop 5 `timedOut`, RTT summary equals a hand calculation on one hop, hop 4 RTT stays lower than hop 3 (no smoothing). For the `limit: 3` fixture, `results.length === probesCount`, order matches the API, each probe's hop count equals its `hops` length. Mutated fixtures (titles start "mutated fixture:"): probe 2 `status: "failed"` keeps probes 1 and 3 and gives probe 2 an empty `hops`; `results: []` on a finished measurement gives a `schema` error.
  - _Requirements: 11.5, 11.6, 11.7, 11.8, 11.13_

- [x] P1-5. Globalping create and poll
  - Add `fetchLive` to `globalping.ts`: validate the target with `classifyTarget`, `POST /v1/measurements`, handle 202 with `{ id, probesCount }`, poll `GET /v1/measurements/{id}` waiting 500 ms **after** each response until `status !== 'in-progress'`, bound by the total timeout, read `X-RateLimit-Remaining`. Build the query key from target, protocol, ip version, limit and sorted locations.
  - Tests with fake timers and a fake `fetch` serving the real fixtures: the wait happens after the response; polling stops when the status changes; 429 gives `rate-limited` with `retryAfterSeconds`; 400, 403 and 422 give `http` with the API message; the total timeout stops polling; `rateLimitRemaining` is read.
  - _Requirements: 11.1 to 11.4, 11.9, 11.10, 11.11, 11.14, 3.5_

- [x] P1-6. `getTraceroute`, enrichment, prefetch
  - Notes: the in-flight entry is removed when the promise settles (success or failure), not only on failure. After that the 15 minute cache serves repeat calls, so `initiator: 'user'` can still force a live run. Private hops are marked `private` in the parser, so enrichment never looks them up.
  - Add `getTraceroute()` and `prefetchTraceroute()`. Enrichment collects distinct routable addresses across all probes, looks each up once with `lookupAsnForIp` (concurrency 4), and sets `asn`, `asns`, `asnStatus`, `asnProvenance` on each hop. Enrichment runs after `resolveTelemetry` on every path. A failed enrichment still returns the trace. `initiator: 'user'` also bypasses the fresh cache for the enrichment calls. A rate-limited or failed measurement falls through to a bundled snapshot.
  - Tests: three probes sharing an address cause one `network-info` call for it; private hops get `asnStatus: 'private'` and no call; all lookups failing still returns the trace; `prefetchTraceroute` then `getTraceroute` with the same query makes one POST; a different `locations` value does not join the prefetch; `initiator: 'floor'` within 15 minutes makes no POST; `initiator: 'user'` makes one; 429 with a bundled snapshot returns `CACHED_SNAPSHOT`.
  - _Requirements: 11.12, 12.1 to 12.8, 4.9, 4.10_

- [x] P1-7. Globalping and hop ASN accuracy review
  - Notes: one pass. Fixed: ghost traces are not enriched (a present-day origin must not land on a historical hop; `getTraceroute` has no ghost path today, so no test); hop `asn` is set only when there is one origin, MOAS uses `asns`; the test double for network-info is labeled as mutated. Not reviewed: range coverage of `isGloballyRoutable` (done in P0-13).
  - Delegate `globalping.ts` and `ripestatNetworkInfo.ts` to `network-accuracy-reviewer` (the probe ASN is not a hop ASN; private hops are not given an ASN; RTT is not smoothed). Fix every FAIL.
  - _Requirements: 11.7, 12.2_

### IODA

- [x] P1-8. IODA fixtures, events and summary
  - Extend `capture-fixtures.mjs` with IODA `outages/events` (last 7 days, `entityType=country`, `limit=5`) and `outages/summary` (`orderBy=score/desc`, `limit=3`). Run, inspect, commit.
  - `src/adapters/ioda.ts`: `getOutageEvents()` and `getOutageSummary()` through the context's `iodaBase`. An empty `data` is an empty list. A non-null `error` is an `http` error. Parse `location` into `entityType` and `entityCode`.
  - Tests with the real fixtures plus mutated ones (empty `data`, non-null `error`).
  - _Requirements: 14.1 to 14.3, 14.8, 14.9, 20.2_

- [x] P1-9. IODA signals
  - Extend `capture-fixtures.mjs` with `signals/raw/asn/13335` for `bgp` and for `ping-slash24` over 6 hours with `maxPoints=6`. Run, inspect, commit.
  - Add `getSignals()` and `getOutageSignalPair()` to `ioda.ts`. Parse `data[][]` (array of arrays), keep only `bgp` and `ping-slash24` series, preserve `null` gaps, and apply no thresholds.
  - Tests: the real series have the fields in design 2.4; a mutated fixture with a `null` value keeps the gap; a series of another datasource is ignored; the pair helper makes exactly two calls.
  - _Requirements: 14.4, 14.5, 14.6, 14.7_

- [x] P1-10. IODA proxy
  - `netlify/functions/ioda.ts`: path allowlist, query pass-through, 11 s upstream abort, `Cache-Control: public, max-age=60` on 2xx only, 404 for other paths, 504 on timeout. Update `netlify.toml` with the `/api/ioda/*` redirect (keep the build settings) and `vite.config.ts` with the dev proxy.
  - Tests import the handler with a fake `fetch`: an allowlisted path is forwarded with the same query; `/v2/entities/query` returns 404 with no upstream call; an upstream 500 passes through without the cache header; a timeout returns 504.
  - _Requirements: 15.1, 15.2, 15.3, 15.11_

- [x] P1-10b. IODA accuracy review
  - Delegate `ioda.ts` to `network-accuracy-reviewer`. Confirm no outage verdict is computed in the data layer. Fix every FAIL.
  - _Requirements: 14.7_

### RIS Live

- [x] P1-11. RIS Live capture and AS_SET check
  - Notes (2026-11-15, fixture `ris-live-rrc00-60s.json`, 65 s after the ack): 34,925 frames, 34,923 updates, 1,381 withdrawal-only (4.0%), 65 with both announcements and withdrawals. AS_SET **seen**: 9 updates with a nested array in `path`, all ending the path. `pong` seen after our own ping. `ris_error` not seen. An earlier 65 s run (not kept) had 40,365 updates and no AS_SET. The fixture keeps every 40th update plus the first 50 withdrawal-only and every nested-path update (all 9) because the full capture is about 15 MB; `summary` counts cover every frame. Design 2.5 is updated.
  - Extend `capture-fixtures.mjs` with a RIS Live capture (global `WebSocket`, `rrc00`, `UPDATE`, `acknowledge: true`) that records at least 60 seconds of real frames with their receive offsets, plus the ack. Save as a fixture with `source` and `capturedAt`.
  - Report in the task notes: whether any `path` contains a nested array (AS_SET), whether `ris_error` or `pong` appeared, how many messages arrived and how many were withdrawal-only. Update design 2.5 with the outcome. If no AS_SET appears, say so and do not claim AS_SET coverage in tests.
  - _Requirements: 20.2, 17.7_

- [x] P1-12. RIS Live parser and ring buffer
  - `src/adapters/risLive.ts` (pure parts): `RisUpdate` parser (`peer_asn` string to number, `timestamp` seconds to ms, `originAsn` from the last path element if it is a number, `origin: "IGP"` ignored, withdrawal-only message gives `originAsn: null`), and the fixed-capacity ring buffer of raw strings counting `received` and `dropped`.
  - Tests with real frames: each rule above; overflow overwrites the oldest and counts `dropped`; a malformed frame is skipped and counted.
  - _Requirements: 17.4, 17.6, 17.7, 17.8, 17.9_

- [x] P1-13. RIS Live stream and throttle
  - Notes: failover was changed by decision on 2026-11-15 (requirement 17.10, design 7.6): the first failed connect or stall starts replay at once, and the stream keeps reconnecting in the background (1 s, 2 s, 4 s, 8 s, then every 15 s) and returns to `LIVE_STREAM` on the next ack. A 10 s stall watchdog and `stats().slowPathParses` were added after review.
  - Add `createRisLiveStream()`: connect to `wss://ris-live.ripe.net/v1/ws/?client=frankenet`, send the subscribe message, `live` on `ris_subscribe_ok`, `error` on `ris_error`, `readPulse(nowMs)` returns at most one pulse per 250 ms and takes the newest buffered message, reconnect with backoff 1, 2, 4, 8 s (cap 15 s) up to 3 attempts, then `replay` status. The socket factory comes from the context.
  - Tests with a fake socket replaying the real frames and fake timers: ack gives `live`; at 1000 messages per simulated second no more than 4 pulses are returned; the connect timeout is 8 s measured to the ack; backoff delays; 3 failures give `replay`.
  - _Requirements: 17.1, 17.2, 17.3, 17.5, 17.10, 17.14_

- [x] P1-14. RIS Live replay and close
  - Notes: bundled sample `data/cache/ris-live/2026-11-15T14-49-15-873Z__ris-live-rrc00-sample.json` (30 s, every 50th update, 369 frames, 188 KB). Replay loops and carries a sampling note. No real RIS Live ghost capture exists: RIS Live cannot record the past, so a ghost needs a script that converts a real archive. Reviews are in `docs/AGENT_CATCHES.md`.
  - Add replay: load the newest bundled `ris-live` snapshot (or the named ghost event's) and emit its frames at their recorded relative timing through the same throttle, badge `CACHED_SNAPSHOT` (or `HISTORICAL_GHOST`). Add `close()`: closes the socket, clears timers and reconnects, releases the buffer, safe to call twice. A live pulse has `LIVE_STREAM`, source `wss://ris-live.ripe.net/v1/ws/` and `capturedAt` from the message timestamp.
  - Capture a bundled RIS Live sample into `data/cache/ris-live/` with the capture script (name `ris-live-rrc00-sample`) and commit it.
  - Tests: replay badge and `capturedAt`; ghost replay badge; `vi.getTimerCount() === 0` after `close()`; double `close()`; no `Math.random` use.
  - Delegate to `network-accuracy-reviewer` and `threejs-perf-auditor` (per-message cost, memory growth). Fix every FAIL and the top performance issue.
  - _Requirements: 17.11, 17.12, 17.13, 6.3_

### Capture script and Facebook ghost

- [x] P1-15. `capture-fixtures` script finish
  - Notes (2026-11-23): reviewed as a whole. One command runs every capture in a fixed order; a capture that throws no longer stops the run (try/catch in the main loop); `--only <name>` already existed; header now lists every capture and the exit codes. RIS Live captures have no `httpStatus` because a WebSocket exposes none, and the header says so (a value was not invented). `capture-ghosts.mjs` untouched.
  - Review the script as a whole: one command runs every capture, a failed API does not stop the others, each output has `source`, `capturedAt` and `httpStatus`, output order is stable, a `--only <name>` flag runs one capture. Document usage in the script header. Do not change the existing `capture-ghosts.mjs` behavior.
  - _Requirements: 20.2, 6.3_

- [x] P1-16. Facebook ghost: choose the RIPEstat calls
  - Notes (2026-11-28): `routing-history` (8 h buckets, 391 AS32934 prefixes): 47 prefixes show low visibility in the 2021-10-04T16:00 to 23:59 bucket and about 341 full peers from 2021-10-05T00:00 (e.g. `129.134.25.0/24` `full_peers_seeing` 23 then 342; `129.134.30.0/24` and `129.134.31.0/24` have no 16:00 bucket at all). Chosen. `bgp-update-activity` (1 h buckets): `withdrawals` is `null` in every bucket; `announcements` is 7,343 to 8,364 for 12:00 to 14:00, 101,897 in the 15:00 bucket, 268,435 at 21:00, back to 5,776 to 9,057 from 22:00. Chosen for the 15:00 burst, but it does not show withdrawals. `bgp-updates` for `129.134.30.0/24`, `129.134.25.0/24` and `157.240.0.0/17` (15:00 to 17:00): `nr_updates: 0`. Not chosen.
  - With the web fetch tool, inspect RIPEstat data calls for AS32934 around 2021-10-04 (for example `routing-history` with `resource=AS32934&starttime=2021-10-04T12:00:00&endtime=2021-10-05T03:00:00`, `bgp-update-activity`, and `bgp-updates` for prefixes that appear in the `routing-history` response, not guessed prefixes).
  - Write the findings in the task notes: for each call, whether the response shows the withdrawal and the exact evidence (field, value, time). Pick the calls that do. If none does, **stop and ask the user**.
  - _Requirements: 7.1, 7.5_

- [x] P1-17. Facebook ghost: capture RIPEstat snapshots
  - Notes (2026-11-28): `--event facebook-2021-10-04` added (60 s timeout, 3 tries, skips calls already saved). Saved `routing-history` and `bgp-update-activity`; both match P1-16. Not committed.
  - Extend `scripts/capture-ghosts.mjs` with `--event facebook-2021-10-04` (keep the nightly behavior unchanged). Write each chosen call to `data/cache/ghosts/facebook-2021-10-04/<stamp>__ghost-facebook-2021-10-04-<call>-AS32934.json` with `name`, `source`, `capturedAt` (real capture time), `provenance: "HISTORICAL_GHOST"` and the untouched `raw`. Run it. Read the files and check they match what P1-16 found. Do not commit a file that does not show the event.
  - _Requirements: 6.2, 6.3, 7.1, 7.5_

- [ ] P1-18. Facebook ghost: IODA signals
  - Notes (2026-11-28): blocked. IODA did not answer: four script runs (60 s timeout, `fetch failed` and aborts) and four web fetch attempts (30 s timeouts, also for AS13335). No IODA file saved. The capture code is in place; re-run `node scripts/capture-ghosts.mjs --event facebook-2021-10-04`.
  - Add to the ghost capture: IODA `GET /v2/signals/raw/asn/32934?from=1633348800&until=1633402800&datasource=bgp` and the same with `datasource=ping-slash24`, through the real IODA URL (no proxy; Node). Snapshot names `ghost-facebook-2021-10-04-ioda-signals-asn-32934-bgp` and `...-ping-slash24`.
  - Read both responses and **report what each series shows**: number of points, step, first and last timestamp, minimum and maximum, null count, and whether there is a visible drop and when it starts (state the values, do not label a cause). If a response is empty or all null, report that, do not commit that file, and say so.
  - Do not decide which floor uses this ghost.
  - _Requirements: 7.6, 7.7, 7.8, 14.4_

- [ ] P1-19. Ghost manifest, watchlist snapshots, ghost tests
  - Write `data/cache/ghosts/facebook-2021-10-04/manifest.json` (`id`, `title`, `occurredAt`, `snapshots`) listing only the files committed in P1-17 and P1-18. Ask the user to confirm `title` and `occurredAt` before committing, since the manifest states facts.
  - Run `npm run ghosts:capture` and the fixtures script to place `CACHED_SNAPSHOT` files in `data/cache/ripestat/`, `ioda/` and `globalping/` for the Judge Tour watchlist (RPKI for AS13335, AS15169, AS32934; IODA 24 h events; one traceroute). Commit them.
  - Tests with the Node loader on the real `data/cache`: `listGhostEvents()` returns the Facebook event; `getRpkiValidation` for AS32934 with a failing `fetch` returns a snapshot with the right badge and `capturedAt`; a ghost result carries `ghostEvent`.
  - _Requirements: 7.2, 7.3, 7.4, 6.1, 1.5_

- [ ] P1-20. P1 checkpoint
  - Extend the barrel `src/adapters/index.ts` with the P1 adapters. Run `npm run typecheck`, `npx vitest run`, `npm run build`, `npm run audit:submit`. Delegate the full P1 diff to `network-accuracy-reviewer`.
  - Report to the user: what is done, the findings from P1-11 and P1-18, and any open item. Wait for a go-ahead.

---

## P2: Cloudflare Radar (start only after a token exists)

- [ ] P2-1. Token (user step)
  - Ask the user to create the Cloudflare API token. Confirm the exact Radar permission in the Cloudflare dashboard (the docs page lists `User Details Read` or `Write`), and set `CLOUDFLARE_API_TOKEN` in Netlify site settings and in a local git-ignored `.env`. Do not write the token anywhere in the repo. **Do not start P2-2 until the user confirms the token exists.**
  - _Requirements: 15.10, 15.12_

- [ ] P2-2. Radar proxy
  - `netlify/functions/radar.ts` for `/radar/bgp/hijacks/events`: reads `CLOUDFLARE_API_TOKEN`, query allowlist from requirement 15.6 (no `format`), `Authorization: Bearer`, `Cache-Control: public, max-age=300` on 2xx, 503 `{"error":"not-configured"}` with no upstream call when the token is missing, error bodies reduced to `{error:'upstream-error', status}`.
  - Tests with a fake `fetch`: missing token gives 503 and no upstream call; the token string never appears in the response body, headers or captured `console` output; disallowed params are dropped; no leaks route exists.
  - _Requirements: 15.4, 15.5, 15.6, 15.7, 15.8, 15.9_

- [ ] P2-3. Radar redirect and local run
  - Add the `/api/radar-hijacks` redirect to `netlify.toml`. Run `netlify dev` once with the token in `.env` and confirm a 200. Run `npm run audit:submit` and check that no token pattern appears in `src/`, `data/`, `.kiro/` or `netlify.toml`.
  - _Requirements: 15.10, 15.11_

- [ ] P2-4. Radar fixture
  - Extend `capture-fixtures.mjs` with one real call to the hijack events endpoint through the proxy (`dateRange=7d&per_page=5&sortBy=CONFIDENCE&sortOrder=DESC`). Run, inspect against design 2.6, update design 2.6 to "verified live", and commit. If the result has no events, report that and capture a wider window instead.
  - _Requirements: 20.2, 16.1_

- [ ] P2-5. Radar adapter
  - `src/adapters/radar.ts`: `getHijackEvents()` through `resolveTelemetry` (adapter id `radar`, 5 minute TTL). Parse events and `asn_info`, set `detectionLabel: 'Cloudflare hijack detection'` on the result and each event. No field named `state`, `rpki`, `valid` or `invalid`. A 503 `not-configured` becomes a `not-configured` error and the chain continues. Doc comment: a Radar event never satisfies Doctor rule 3 on its own.
  - Tests with the real fixture: all fields parse; every event has the label; a scan of the result keys finds none of the forbidden names; a mutated 503 response falls through to a bundled snapshot with `CACHED_SNAPSHOT`.
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7_

- [ ] P2-6. Radar review and checkpoint
  - Delegate `radar.ts` to `network-accuracy-reviewer`. Capture one bundled Radar snapshot into `data/cache/radar/` for the fallback chain. Extend the barrel. Run `npm run typecheck`, `npx vitest run`, `npm run build`, `npm run audit:submit`.
  - _Requirements: 16.7, 15.10_

---

## Wrap-up (after P1, and again after P2 if built)

- [ ] W-1. README "Data layer" paragraph
  - Explain the three badges, the fallback chain, `initiator: 'user'` vs `'floor'`, and how to capture snapshots. Mention Radar only if P2 is built, and state plainly that without a token the Radar source falls back to cached data. Leave other README sections unchanged.
  - _Requirements: 1.3, 1.4, 1.5, 4.9_

- [ ] W-2. Final checkpoint
  - `npm run typecheck`, `npx vitest run`, `npm run build`, `npm run audit:submit` all pass. Report to the user and wait before starting spec 2 (`frankenet-mcp`).
