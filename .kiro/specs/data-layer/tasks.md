# Data Layer: Implementation Plan

Work one task at a time. After any task that touches `src/adapters/`, delegate a review to `network-accuracy-reviewer` and fix every FAIL before ticking the box (lead agent rule 2). Property tests are required, not optional.

Task numbers are referenced from `design.md` (tasks 1, 5.4, 8.4, 9.5, 10).

- [ ] 1. Baseline and foundation types
  - [ ] 1.1 Run `npm ls --depth=0`, `npm run typecheck` and `npx vitest run --passWithNoTests`. Record any version problem (TypeScript, Vite, Vitest) and stop to ask if one blocks the work.
    - _Requirements: 20_
  - [ ] 1.2 Create `src/adapters/types.ts` with `ProvenanceBadge`, `GhostEventRef`, `Provenance`, `Telemetry<T>`, `AdapterError`, `Attempt`, `TelemetryResult<T>` and `Result<T, E>` exactly as in design section 5.
    - Add small helpers `ok()`, `err()`, `adapterError(kind, message, extra)` and `isoUtc(date)` (returns `toISOString()`).
    - Add a type-level test (`expectTypeOf`) that `TelemetryResult` cannot expose `telemetry` without narrowing on `ok`.
    - _Requirements: 1.1, 1.2, 1.6, 2.1, 2.2, 2.3, 2.5_

- [ ] 2. Timeout wrapper and `fetchJson`
  - [ ] 2.1 Implement `src/adapters/http/timeout.ts`: `withTimeout(work, ms, parentSignal)` with one `AbortController`, timer cleared in `finally`, parent listener removed, abort reason mapped to `timeout` or `network` with `aborted: true`.
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [ ] 2.2 Implement `src/adapters/http/fetchJson.ts`: maps 429 to `rate-limited` (reads `Retry-After`, then `X-RateLimit-Reset`), other non-2xx to `http` (keeps parsed body), invalid JSON to `parse`, thrown errors to `network`.
    - _Requirements: 3.6, 3.7, 2.1_
  - [ ] 2.3 Unit tests with `vi.useFakeTimers()` and a fake `fetch`: timeout fires at `ms`, timer cleared on success and on abort, parent abort, 429 with and without headers, bad JSON, a rejected fetch never escapes.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6, 3.7_
  - [ ] 2.4 Export the per-adapter default timeout constants (`TIMEOUTS`) from one file: RIPEstat 10 000, IODA 12 000, Radar 8 000, Globalping create 10 000, Globalping total 40 000, RIS Live connect 8 000.
    - _Requirements: 3.5_

- [ ] 3. Input normalizers (pure, no network)
  - [ ] 3.1 `src/adapters/normalize/asn.ts`: `normalizeAsn()` per design 9.1, reason codes `empty`, `format`, `zero`, `out-of-range`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_
  - [ ] 3.2 `src/adapters/normalize/cidr.ts`: `parseCidr()` and `formatCidr()` per design 9.2 with `bigint` addresses, IPv4 leading-zero rejection, full IPv6 grammar (compression, embedded IPv4, no zones), RFC 5952 output, `hostBitsSet`, `implicitHost`.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_
  - [ ] 3.3 `src/adapters/normalize/ip.ts`: `isGloballyRoutable(ip)` using the range list in design 9.3.
    - Unit-test each listed range at both edges (first and last address) and one address just outside.
    - _Requirements: 10.8, 12.2_
  - [ ] 3.4 `src/adapters/normalize/domain.ts` and `target.ts`: `normalizeDomain()` and `classifyTarget()` per design 9.3.
    - Unit-test: `https://Example.COM:8443/path?x#y` gives `example.com`; `bücher.de` gives the punycode form; `1.2.3.4` is an IP; `13335` is an ASN; `localhost` and `a..b` are rejected; a 64-character label and a 254-character name are rejected.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7_
  - [ ] 3.5 Table-driven unit tests for the normalizers using concrete examples from the requirements (the three ASN forms, `1.1.1.0/24`, `2606:4700::/32`, `::ffff:192.0.2.1/128`, `fe80::1%eth0` rejected, `01.1.1.0/24` rejected).
    - _Requirements: 8.1, 9.1, 9.2, 9.3, 9.4_

- [ ] 4. T568B validator
  - [ ] 4.1 Create `src/engine/t568b.ts` with `T568B_ORDER`, `T568B_PAIRS`, `GIGABIT_1000BASE_T_PAIRS_USED`, `WireColor`, `T568BProblem` and `validateT568B()` per design 9.4. Pure module: no DOM, Three.js or network imports.
    - Pin order must read exactly: 1 White/Orange, 2 Orange, 3 White/Green, 4 Blue, 5 White/Blue, 6 Green, 7 White/Brown, 8 Brown.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7_
  - [ ] 4.2 Unit tests: the canonical order is valid; one known wrong order (T568A: white-green, green, white-orange, blue, white-blue, orange, white-brown, brown) is invalid with mismatches at pins 1, 2, 3 and 6; empty array, 7 items, 9 items, duplicates and an unknown color each return their problem code.
    - _Requirements: 18.3, 18.4, 18.5_

- [ ] 5. Cache layer, bundled snapshots, ghost loader, fallback chain
  - [ ] 5.1 `src/adapters/cache/snapshot.ts`: `SnapshotFile` type, `parseSnapshotFile(unknown)`, `snapshotKey()`. Tolerates the existing `scripts/capture-ghosts.mjs` output (no `name` field, name taken from the file name after `__`).
    - _Requirements: 6.2, 6.7, 5.7_
  - [ ] 5.2 `src/adapters/cache/localCache.ts`: `StorageLike`, memory fallback, `frankenet:v1:` keys, quota eviction (oldest 10 then retry once), corrupt-entry deletion.
    - Unit tests: storage that throws on access, storage that throws `QuotaExceededError` once, corrupt JSON, entry missing `capturedAt`.
    - _Requirements: 5.1, 5.2, 5.4, 5.5, 5.6, 5.7_
  - [ ] 5.3 `src/adapters/cache/bundled.ts` and `bundled.node.ts`: the `BundledLoader` interface and the `node:fs` implementation (newest `capturedAt` wins, malformed files skipped, missing folder is a miss).
    - Unit tests use a temp directory with real-shaped snapshot files created by the test through the same capture helper used by scripts (not hand-typed telemetry values; use a loaded fixture from task 7 once available, otherwise sequence this test after task 7).
    - _Requirements: 6.1, 6.5, 6.6, 6.7_
  - [ ] 5.4 `src/adapters/cache/bundled.vite.ts`: lazy loader using `import.meta.glob('../../../data/cache/**/*.json')`.
    - First confirm that Vite 8 (as installed) supports `import.meta.glob` with lazy dynamic imports and that `npm run build` emits one chunk per JSON file and does not enlarge the entry chunk. Record the entry chunk size before and after in the task notes.
    - _Requirements: 6.4, 6.6_
  - [ ] 5.5 `src/adapters/cache/ghosts.ts`: `listGhostEvents()`, `loadGhost(eventId, name)`, manifest parser (`id`, `title`, `occurredAt`, `snapshots[]`).
    - _Requirements: 7.2, 7.3, 7.4, 1.5_
  - [ ] 5.6 `src/adapters/cache/resolve.ts`: `resolveTelemetry()` per design 6.3, with the exact order fresh cache, live, stale and bundled (newest wins), ghost, unavailable. Wrap each step in `try/catch`. Never cache a payload that failed `parse`.
    - Unit tests for: fresh hit, live success writes cache, live fail with stale only, live fail with bundled newer than stale, bundled payload that fails `parse` is skipped with a `schema` attempt, ghost only, everything fails (`unavailable`, attempts listed), `preferLive` skips step 1, a snapshot for a different query is never returned, a thrown exception inside `fetchLive` becomes an error result.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 2.1, 2.2, 2.3, 2.4, 1.3, 1.4_
  - [ ] 5.7 `src/adapters/context.ts`: `AdapterContext` and `createDefaultContext()` (browser: `globalThis.fetch`, localStorage cache, vite loader, `/api/ioda`; node: fs loader, direct IODA base).
    - _Requirements: 14.1_
  - [ ] 5.8 Checkpoint: `npm run typecheck` and `npx vitest run src/adapters` pass. Ask the user if questions have come up.

- [ ] 6. Property-based tests (required)
  - [ ] 6.1 Create `src/adapters/__tests__/telemetry.pbt.test.ts` with ASN properties from design 9.5 (`fc.integer`, random case, random surrounding whitespace, `fc.string`, `fc.fullUnicodeString`).
    - _Requirements: 19.1, 19.2, 19.5_
  - [ ] 6.2 Add CIDR properties: no-throw on arbitrary strings, valid IPv4 and IPv6 generators (random zero runs, random `::` placement, mixed case, embedded IPv4 tail), canonical idempotence, zero host bits, format-then-parse round trip, out-of-range length rejection, IPv4 leading-zero and octet-range rejection.
    - _Requirements: 19.3, 9.7, 9.8, 9.9_
  - [ ] 6.3 Add the IPv6 oracle: `net.isIPv6` agreement on generated text and an RFC 5952 reference formatter written inside the test file (independent from `src/`). If the two disagree on a case, stop and ask the user which one is right before changing either.
    - _Requirements: 19.3_
  - [ ] 6.4 Add T568B properties: canonical valid, non-identity permutations invalid with at least 2 mismatches and correct `expected`, any single swap gives exactly 2 mismatches, arbitrary arrays never throw and always carry a problem code.
    - _Requirements: 19.4, 18.3, 18.4, 18.5_
  - [ ] 6.5 Configure `numRuns: 200` and `verbose` seed printing, and confirm `npx vitest run src/adapters --reporter=dot` (the save hook command) passes and finishes in under 60 s.
    - _Requirements: 19.5, 19.6_

- [ ] 7. Real fixtures (needed before adapter tests)
  - [ ] 7.1 Write `scripts/capture-fixtures.mjs`. It calls: RIPEstat `rpki-validation` for the four cases in design 2.2 (valid `AS13335 1.1.1.0/24`, invalid_asn `AS12345 1.1.1.0/24`, invalid_length `AS13335 1.1.1.0/25`, unknown `AS64500 192.0.2.0/24`) plus one HTTP 400 case; RIPEstat `network-info` for one public IP; one Globalping traceroute to `one.one.one.one` from `country: US` (create plus polling); IODA events, summary and `signals/raw` for `bgp` and `ping-slash24` on `asn/13335` over 6 h; and 20 seconds of RIS Live `rrc00` UPDATE frames. Each file is `{ source, capturedAt, httpStatus, raw }` in `src/adapters/__fixtures__/`.
    - Reuse the helper style of `scripts/capture-ghosts.mjs`. Record the real `source` URL and the real time. Never edit the output.
    - Respect limits: one Globalping measurement per run.
    - _Requirements: 20.2, 6.3_
  - [ ] 7.2 Run the script, review the files for secrets (none expected), and commit them. Add `npm run fixtures:capture` to `package.json`.
    - _Requirements: 20.2_

- [ ] 8. Netlify proxies
  - [ ] 8.1 `netlify/functions/ioda.ts`: path allowlist, query pass-through, 11 s upstream abort, `Cache-Control: public, max-age=60` on 2xx, 404 for non-allowlisted paths, 504 on timeout.
    - Unit tests import the handler with a fake `fetch`: allowlisted path forwarded with the same query string, `/v2/entities/query` returns 404 without an upstream call, upstream 500 is passed through without the cache header.
    - _Requirements: 15.1, 15.2, 15.3_
  - [ ] 8.2 `netlify/functions/radar.ts`: reads `CLOUDFLARE_API_TOKEN`, query allowlist (no `format`), `Authorization: Bearer`, `Cache-Control: public, max-age=300` on 2xx, 503 `not-configured` when the token is missing, no token in any body, header or log.
    - Unit tests: missing token returns 503 and the fake `fetch` is never called; the token string never appears in the response or in captured `console` output; disallowed params are dropped.
    - Add `/api/radar-leaks` only if the user approved open question 2.
    - _Requirements: 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10_
  - [ ] 8.3 Update `netlify.toml` with the redirects in design section 8 and `vite.config.ts` with the dev proxy for `/api/ioda`. Keep the existing build settings unchanged.
    - _Requirements: 15.11_
  - [ ] 8.4 User step, then capture. Ask the user to create the Cloudflare API token (confirm the exact Radar permission in the dashboard, since the docs page lists `User Details Read`) and set `CLOUDFLARE_API_TOKEN` in the Netlify site settings and in a local, git-ignored `.env`. Then run one real call to each Radar endpoint through `netlify dev`, save the responses as fixtures via `capture-fixtures.mjs`, and update design section 2.6 to "verified live".
    - If the user cannot provide a token before the deadline, leave the Radar parser tests as `todo`, state that clearly in the README, and rely on the ghost chain.
    - _Requirements: 15.10, 16.1, 16.3, 20.2_

- [ ] 9. Adapters (one at a time; real fixtures drive the tests)
  - [ ] 9.1 `ripestatRpki.ts`: `getRpkiValidation()` using `normalizeAsn`, `parseCidr`, `resolveTelemetry`, the status mapping table in design 7.2, and a parser that rejects a payload whose `resource` or `prefix` differs from the request. Tests use the four real fixtures plus the 400 fixture, plus a mutated-status test titled "mutated fixture: unknown status".
    - Delegate review to `network-accuracy-reviewer` (Valid, Invalid, NotFound naming, cause wording, no "create a ROA on the router").
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_
  - [ ] 9.2 `ripestatNetworkInfo.ts`: `lookupAsnForIp()` with 24 h cache and a 4-worker pool helper. Tests with the real `network-info` fixture, an empty `asns` list (mutated fixture, named), and a private address that triggers no `fetch`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_
  - [ ] 9.3 `globalping.ts`: create, poll with the 500 ms rule, parse, hop mapping, `getTraceroute()` with enrichment, `prefetchTraceroute()` with a shared in-flight promise.
    - Tests: the real fixture has 11 hops and hop 5 is `timedOut` with null RTTs; RTT summary values checked against hand-computed numbers from the fixture; fake timers prove the 500 ms wait happens after the response; 429, 400 and 422 mapping; `failed` result; `prefetchTraceroute` plus `getTraceroute` with the same query makes one POST; enrichment failure still returns the trace; `rateLimitRemaining` is read from the header.
    - Delegate review to `network-accuracy-reviewer`.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12_
  - [ ] 9.4 `ioda.ts`: `getOutageEvents`, `getOutageSummary`, `getSignals`, `getOutageSignalPair`. Tests with the real events, summary and signals fixtures, an empty `data` array, a non-null `error` field (mutated fixture, named), and `null` gaps in `values`.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9_
  - [ ] 9.5 `risLive.ts`: ring buffer, lazy parse, 250 ms throttle (newest message), state machine, backoff, replay, `close()`.
    - First capture and read a longer real sample (at least 60 s) with `scripts/capture-fixtures.mjs --ris-sample` and report whether any `path` contains an AS_SET (nested array) or whether `ris_error` or `pong` frames appear. Update design 2.5 with the outcome. If no AS_SET is seen, say so in the test file instead of claiming coverage.
    - Tests with a fake socket replaying the real frames: ack to `live`; never more than 4 pulses per simulated second at 1000 msg/s; origin ASN from the last path element; withdrawal-only update has `originAsn: null`; `peer_asn` string becomes a number; three failed connects switch to replay with `CACHED_SNAPSHOT`; ghost replay uses `HISTORICAL_GHOST`; `close()` leaves no timers (`vi.getTimerCount() === 0`); double `close()` is safe.
    - Delegate review to `network-accuracy-reviewer` and to `threejs-perf-auditor` (per-message cost and memory growth).
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12, 17.13, 17.14_
  - [ ] 9.6 `radar.ts`: `getHijackEvents()` and, if approved, `getLeakEvents()`. Parser and tests use the real fixtures from task 8.4. `not-configured` is returned for a 503 and continues down the chain.
    - Doc comments state that a hijack event is a Cloudflare detection, not an RFC 6811 state, and keep "BGP hijack" and "BGP route leak" as separate types.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_
  - [ ] 9.7 Checkpoint: `npm run typecheck` and `npx vitest run` pass. Ask the user if questions have come up.

- [ ] 10. Ghost capture (real data only)
  - [ ] 10.1 Extend `scripts/capture-ghosts.mjs` with an `--event facebook-2021-10-04` mode. Keep the existing nightly behavior unchanged. For the event, capture candidate sources from RIPEstat for AS32934 around 2021-10-04 15:00 to 23:00 UTC: `routing-history` (`resource=AS32934`), `bgp-update-activity` for a Facebook prefix, and `bgp-updates` for prefixes taken from the `routing-history` response itself (not guessed). Also try IODA `outages/events` and `signals/raw/asn/32934` for the same window.
    - Write each as a snapshot file with `name`, `source`, `capturedAt` (the real capture time), `provenance: "HISTORICAL_GHOST"`, `raw`.
    - _Requirements: 6.2, 6.3, 7.1_
  - [ ] 10.2 Review what came back. For each API, check that the payload actually shows the withdrawal (for example routes for AS32934 disappearing, or a drop in `bgp` visibility). Write the findings in the task notes with file names and the specific evidence.
    - If an API returns an empty or unrelated result, do not commit its file. If none of the APIs shows the event, **stop and ask the user** before proceeding (design open question 4).
    - _Requirements: 7.5_
  - [ ] 10.3 Write `data/cache/ghosts/facebook-2021-10-04/manifest.json` (`id`, `title`, `occurredAt`, `snapshots`) using only the APIs that passed 10.2. Confirm `occurredAt` and the title with the user, since they are facts the manifest asserts.
    - _Requirements: 7.2_
  - [ ] 10.4 Capture a real RIS Live sample into `data/cache/ris-live/` for the replay mode (name `ris-live-rrc00-sample`). If RIS Live cannot return the 2021 event (it is a live stream), say so in the manifest and use this sample only as `CACHED_SNAPSHOT` replay.
    - _Requirements: 17.11, 6.3_
  - [ ] 10.5 Capture one bundled `CACHED_SNAPSHOT` per default watchlist query used by the Judge Tour (RPKI for AS13335, AS15169, AS32934; IODA 24 h events; one Globalping traceroute) by running `npm run ghosts:capture` and the fixtures script, then commit.
    - _Requirements: 6.1, 6.3_
  - [ ] 10.6 Tests: `listGhostEvents()` returns the Facebook event; `getRpkiValidation` for AS32934 with the network blocked returns a snapshot with the right badge and `capturedAt`; a ghost result carries `ghostEvent`.
    - _Requirements: 7.3, 7.4, 1.5_

- [ ] 11. Public API, boundaries and hooks
  - [ ] 11.1 `src/adapters/index.ts` barrel exporting adapters, types, normalizers and the ghost loader. Nothing else.
    - _Requirements: 20.5_
  - [ ] 11.2 `src/adapters/__tests__/boundaries.test.ts`: fail on `Math.random` anywhere in `src/adapters/**`; fail on `fetch(`, `new WebSocket(`, `XMLHttpRequest` in `src/floors/**` and `src/ui/**`; fail on `any` type annotations in `src/adapters/**` (regex on `: any`, `<any>`, `as any`).
    - _Requirements: 20.1, 20.4, 2.5_
  - [ ] 11.3 Run `npx vitest run src/adapters --reporter=dot` once to confirm the `test-adapters-on-save` hook command works as written. If the hook matcher needs a change, report it to the user instead of editing the hook silently.
    - _Requirements: 19.6_
  - [ ] 11.4 Run `npm run audit:submit` and confirm no token pattern appears in `src/`.
    - _Requirements: 15.10_

- [ ] 12. Final review
  - [ ] 12.1 Delegate the whole diff to `network-accuracy-reviewer`. Fix every FAIL.
    - _Requirements: 13.8, 16.6, 17.8, 18.1_
  - [ ] 12.2 Delegate `src/adapters/risLive.ts` and the cache layer to `threejs-perf-auditor` for main-thread cost and memory growth. Fix the top issue if it affects 60 FPS.
    - _Requirements: 17.4, 17.5, 17.6_
  - [ ] 12.3 Write the README "Data layer" paragraph: what each badge means, how the fallback chain works, how to capture snapshots. Keep other README sections unchanged.
    - _Requirements: 1.3, 1.4, 1.5_
  - [ ] 12.4 Final checkpoint: `npm run typecheck`, `npx vitest run`, `npm run build`, `npm run audit:submit` all pass. Report to the user and wait before starting spec 2 (`frankenet-mcp`).

## Notes

- Sequence: 1, 2, 3, 4, 5, 6, 7 can be done without any network. 8.4 and 10 need the user (token, ghost confirmation).
- Fixtures from task 7 are the test source of truth. If a real API changes shape, re-run the capture, read the diff, and update the parser deliberately.
- If a network fact is unclear at any step, stop and ask the user rather than guessing (kickoff hard rule 6).
