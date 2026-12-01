> **SUPERSEDED** by `.kiro/specs/possessed-mode/`. Kept for reference only.

# Implementation Plan: Possessed Utility Mode ("Is your network possessed?")

## Overview

Language: TypeScript (existing codebase, `vitest` and `fast-check`). The mode is a DOM screen with a pure `PossessedController` (`src/possessed/`), ports for every adapter call, and DOM renderers in `src/ui/possessed/`. The order is: verify the upstream facts and the vendor syntax first, add the missing adapters with real fixtures, build the pure core (with the two required tests), build the controller, build the DOM, then wire the screen in place of the placeholder and the deep link.

Only two tests are required: the seal summary (4.2) and the Exorcism Scroll (4.4). All other test tasks are optional (`*`). No task contains a commit step.

Tool rules (workflow steering): read and search files with the built-in file tools, check external APIs and vendor documents with the web fetch tool and read the result directly, and use the terminal only for `npm`, `npx`, `node` and `git status/diff/add/log`. Capture scripts are `node` scripts, so they are allowed. Never run `git push`, `git reset` or any delete command without asking. Removing `placeholderScreen.ts` (task 8.2) needs the maintainer's go-ahead before the file is deleted.

Dependencies on the data-layer spec: `src/adapters/ioda.ts` and `netlify/functions/ioda.ts` exist but data-layer P1-8 to P1-10b are unticked, so task 1.1 confirms the IODA path. The offline demo path for `?possessed=AS13335` needs the watchlist snapshots of data-layer P1-19 (`npm run ghosts:capture`) or a dedicated capture (Open question 4 in `design.md`). The Floor 2 spec also adds the IODA barrel export, so task 3.3 checks whether it is already there.

## Tasks

- [ ] 1. Verify the facts before any code
  - [ ] 1.1 Verify the RIPEstat call shapes on real answers
    - With the web fetch tool, read real answers (nothing hand written) and record them in `docs/AGENT_CATCHES.md` with the URLs and the dates:
      - `announced-prefixes` for AS13335 in full (response size, server time): confirm the rule "announced now = the last timeline ends at the latest `endtime` of the answer", and check it on an ASN that has a prefix that was withdrawn inside the window
      - `rir` for one real prefix of each registry (APNIC seen: `APNIC`): record the exact `rir` strings for RIPE NCC, ARIN, LACNIC and AFRINIC, and what is returned for a prefix with no record
      - `dns-chain` for a domain with only IPv6, for a CNAME chain and for a name that does not exist
      - `network-info` for a more-specific prefix inside an announced one (does `prefix` return the covering announcement?) and for a prefix with several origin ASNs if one can be found
    - Run `npm run dev` once and confirm that `/api/ioda/v2/signals/raw/asn/<n>` answers through the proxy for a 7 day window with `maxPoints=168`, and note which series step comes back
    - If the answer size would not fit the local cache, record it (the cache falls back to memory without throwing)
    - Change `design.md` only if a finding contradicts it. If a network fact is unclear, stop and ask the user
    - _Requirements: 3.1 to 3.4, 5.2, 6.6, 8.4, 11.1_

  - [ ] 1.2 Verify the router template syntax and the registry portals from vendor sources
    - With the web fetch tool, read the Cisco IOS XR BGP configuration guide (RPKI server under `router bgp`, `route-policy` with `validation-state is invalid`) and the MikroTik RouterOS v7 documentation (`/routing/rpki`, the routing filter match on RPKI state, `input.filter` of a BGP connection)
    - Read the registries' own documentation for the member portal where a ROA is created: MyAPNIC, the RIPE NCC portal, ARIN Online, MiLACNIC and MyAFRINIC. Record the page URLs
    - For every template line that is not confirmed word for word, replace it with a comment line saying so. Do not invent a command. Record each source URL and the confirmed or unconfirmed status of each line in `docs/AGENT_CATCHES.md`
    - If a required fact cannot be confirmed (for example the RouterOS filter expression), stop and ask the user
    - _Requirements: 6.6, 6.9, 6.10, 6.11_

- [ ] 2. Adapters and real fixtures
  - [ ] 2.1 Extend `capture-fixtures.mjs` and capture the fixtures
    - Add real captures (same `{ source, capturedAt, httpStatus, raw }` shape, stable order, the existing `--only` flag): `ripestat-announced-prefixes` for one small ASN (a large AS13335 answer is too big to keep, so pick a real ASN with few prefixes), `ripestat-rir-1-1-1-0-24`, `ripestat-dns-chain-one-one-one-one`, `ripestat-network-info-prefix-1-1-1-0-24`
    - Run the script once, read the files with the file tool and confirm them against the findings of 1.1. Never edit a fixture by hand
    - _Requirements: 11.2_

  - [ ] 2.2 Add the `announced-prefixes` and `rir` adapters
    - `src/adapters/ripestatAnnouncedPrefixes.ts` (adapter id `ripestat-announced-prefixes`) with `getAnnouncedPrefixes(asn, opts, ctx)` returning the prefixes announced now (canonical, by the rule confirmed in 1.1) and the total, and `src/adapters/ripestatRir.ts` (`ripestat-rir`) with `getRir(prefix, opts, ctx)` returning the registry name of the latest record, or null
    - Both through `resolveTelemetry`, timeout `TIMEOUTS.RIPESTAT`, a parser that rejects a payload whose resource differs from the request, `normalizeAsn` and `parseCidr` for input, `invalid-input` before any fetch, no `Math.random()`
    - _Requirements: 11.1, 11.5, 3.1, 6.6_

  - [ ] 2.3 Add the `dns-chain` adapter, the prefix lookup and the saved check
    - `src/adapters/ripestatDnsChain.ts` (`ripestat-dns-chain`): `getDomainAddresses(domain, opts, ctx)` using `normalizeDomain`, returning the `forward_nodes` addresses of that domain in the order returned
    - `src/adapters/ripestatNetworkInfo.ts`: add `lookupOriginForPrefix(prefixOrIp, opts, ctx)` that accepts a prefix (reusing `parseNetworkInfo`), with its own adapter id so it does not collide with the IP lookup cache
    - `src/adapters/ripestatRpki.ts`: add `getBundledRpkiValidation(asn, opts, ctx)` that reads only the bundled `ripestat-rpki-<ASN>` snapshot, parses the prefix from its payload, and returns it with `CACHED_SNAPSHOT` (same idea as `getBundledTraceroute`)
    - _Requirements: 11.1, 11.5, 3.3, 8.5_

  - [ ] 2.4 Export the adapters and review them
    - Add the new adapters, `getOutageSignalPair`, `parseSignals` and the `OutageEvent` and `SignalSeries` types to `src/adapters/index.ts` (skip any that the Floor 2 spec already exported), and keep the boundaries test passing
    - Delegate the new adapter files to `network-accuracy-reviewer` (rejects a payload for another resource, no state decided, no `Math.random()`, badges correct). Fix every FAIL and log real catches in `docs/AGENT_CATCHES.md`
    - _Requirements: 11.3, 11.4_

  - [ ]* 2.5 Write parser tests with the real fixtures
    - Each new parser accepts its fixture, rejects a payload for another resource, and the announced-prefixes parser keeps only prefixes announced now (use a mutated copy, with a title starting "mutated fixture:")
    - **Validates: Requirements 11.1**

- [ ] 3. Config, input plan and sample (pure)
  - [ ] 3.1 Create `config.ts`, `deepLink.ts` and `plan.ts`
    - `src/possessed/config.ts` (`POSSESSED_CONFIG`), `deepLink.ts` (`parsePossessedParam(search)` that never throws and returns null for absent or empty, `shareLink(shareValue, location)`)
    - `plan.ts`: `buildPairs` for the ASN, prefix and domain Targets from adapter-shaped inputs, `takeSample(pairs, cfg)` with the fixed order of `design.md` (family halves, prefix length ascending, `bigint` network ascending, then ASN, the other family fills), no `Math.random()`
    - _Requirements: 2.2 to 2.8, 3.1 to 3.6, 7.3, 7.6_

  - [ ]* 3.2 Write property tests for the sample and the deep link
    - At most 12 pairs, deterministic, no duplicates, the other family fills; `parsePossessedParam` never throws; `shareLink` round-trips through `classifyTarget`
    - **Validates: Requirements 3.5, 7.3, 7.6**

  - [ ] 3.3 Check the barrel and the boundaries test
    - Add `src/possessed/**` and `src/ui/possessed/**` to the boundaries scan (no `fetch(`, no `new WebSocket(`, no `XMLHttpRequest`, no `Math.random`, no `any`)
    - _Requirements: 10.5_

- [ ] 4. Seal summary and Exorcism Scroll (pure)
  - [ ] 4.1 Implement `sealSummary.ts`
    - `summarize(rows)` as in `design.md`: counts, `coveragePercent`, verdict by priority, weakest badge, oldest `capturedAt`. The label is the adapter's `gameLabel`, never recomputed. Cursed rows get a cause text, `unspecified` gives "cause not reported"
    - _Requirements: 4.2, 4.3, 4.5, 4.6, 8.2_

  - [ ] 4.2 Write the seal summary test (required)
    - `src/possessed/__tests__/sealSummary.test.ts` with `fast-check`, at least 100 runs, `node` only
    - Generated rows (checked and unchecked): label equals the 1:1 mapping of the state, `checked` excludes unchecked, `coveragePercent` is exact and null when `checked` is 0, the verdict follows `cursed`, `unprotected`, `clean`, `none`, the badge is the weakest and the time the oldest, a Cursed row always has a cause text, `unspecified` never shows another cause
    - Made-up rows carry "constructed" in the test name
    - **Property 1: The seal summary is exact and follows the 1:1 mapping**
    - **Validates: Requirements 4.2, 4.3, 4.5, 4.6, 8.2, 12.1, 12.4**

  - [ ] 4.3 Implement `scroll.ts`, `rirPortals.ts` and `templates.ts`
    - `buildScroll(rows, registries)` returns null when no row is Cursed or Unprotected, else the ROA_Block (Unprotected items with canonical prefix, `AS<n>` origin and default maxLength equal to the prefix length, the cause-specific alternatives for Cursed rows, at most 5 items and "and N more", the registry and portal) and the ROV_Block
    - `rirPortals.ts`: the five registry names confirmed in 1.1 and the portal names and URLs confirmed in 1.2. An unknown or missing registry has no portal
    - `templates.ts`: the two templates as confirmed in 1.2, each starting with "template, review before applying", placeholders only, unconfirmed lines as comments. No raw input text, no `Math.random()`
    - Wording: a ROA is created by the prefix holder at the RIR portal, ROV is router behaviour, an Invalid is never called a hijack
    - _Requirements: 6.1 to 6.12, 6.14, 6.15_

  - [ ] 4.4 Write the Exorcism Scroll test (required)
    - `src/possessed/__tests__/scroll.test.ts` with `fast-check`, at least 100 runs, `node` only
    - The scroll is null when no row is Cursed or Unprotected; each Unprotected row is listed with canonical prefix, `AS<n>` origin and maxLength equal to the prefix length; at most 5 items with an "and N more" count; the portal is named from the table and unknown names have none; both templates carry "template, review before applying" and the vendor keywords confirmed in 1.2; the raw input text never appears; no generated string says a router creates a ROA or calls an Invalid a hijack
    - Made-up rows carry "constructed" in the test name
    - **Property 2: The scroll states the right things and nothing wrong**
    - **Validates: Requirements 6.1 to 6.12, 6.15, 12.2, 12.4**

- [ ] 5. Doctor lines and chart (pure)
  - [ ] 5.1 Create `strings.ts`
    - Typed constants for the Doctor lines of `design.md` (loading, clean, unprotected, cursed, three causes, bad input, special-use address, nothing announced, failure), `fillLine` (Token_Guard with fallback variants), the `AS<n> and AS<m>` joiner
    - Use the wording approved for the open question on Doctor lines. No sentence-like literal outside this file
    - _Requirements: 9.1 to 9.8, 2.5, 2.7_

  - [ ]* 5.2 Write property test for the token guard
    - **Validates: Requirements 9.6**

  - [ ] 5.3 Implement `chart.ts`
    - `buildChart(series, size)`: segments split at every `null`, y scale 0 to the series maximum, UTC axis ticks, `min`, `max`, `latest`, `points` and a text title; an all-`null` or empty series gives the empty state. No smoothing, no interpolation
    - _Requirements: 5.3 to 5.7_

  - [ ]* 5.4 Write property test for the chart
    - A `null` always splits a segment, no value is invented, points stay inside the panel, the text summary equals the series values
    - **Validates: Requirements 5.4, 5.5**

- [ ] 6. Checkpoint - Ensure all tests pass
  - Run `npx vitest run src/possessed` and `npm run typecheck`. Ask the user if questions arise.

- [ ] 7. Controller
  - [ ] 7.1 Define the ports and implement the controller
    - `src/possessed/deps.ts` (`InspectPort`, `PossessedUiPort`, `PossessedDeps`, `PossessedView`, `SealRow`) and `controller.ts`: `inspect(raw)` classifies with `classifyTarget`, stops on a bad or special-use input, resolves the pairs, takes the sample, validates with `mapWithConcurrency(…, 4, …)` and publishes rows as they arrive, starts the IODA call as soon as the origin ASN is known (independent of the altar), asks the registry for the listed Scroll prefixes, and builds the view
    - A token and one `AbortController` per inspection, late results ignored, every port call wrapped so nothing throws, `retry(part)` repeats only that part, `dispose()` aborts and runs no later callback
    - The saved-check path (`savedCheck`) when `announcedPrefixes` is unavailable
    - _Requirements: 1.5 to 1.7, 2.1 to 2.8, 3.1 to 3.9, 4.1 to 4.9, 5.1, 5.2, 5.9, 8.1 to 8.8_

  - [ ]* 7.2 Write controller example tests with fake ports
    - A rejected port never throws, a stale result is ignored after a new inspection, dispose runs no callback, no `fetch` call, the saved-check path shows one CACHED row with its notice, a failed `validate` becomes an unchecked row and the others continue
    - **Validates: Requirements 1.5, 1.7, 3.9, 8.5, 8.7**

- [ ] 8. Screen state, DOM and wiring
  - [ ] 8.1 Change the screen state and the flow
    - `src/ui/screenState.ts`: rename the id to `possessed`, add `possessedQuery`, `parsePossessedParam` re-export or use, `initialState({ possessedQuery })`, and the reducer changes of `design.md` (`boot-done` with a query, `open-possessed` and `back` clear it)
    - `src/ui/flow.ts`: use `possessed` for `openPossessed` and `openPossessedFromGame`. `src/ui/bootPlan.ts`: `skipBootScreen` is true for `?possessed=` as for `?tour=1`
    - Update the existing tests that name `possessed-placeholder` in the same task, so the suite stays green
    - _Requirements: 1.1, 1.2, 1.4, 7.1, 7.2, 7.5, 7.7_

  - [ ] 8.2 Build the DOM screen and remove the placeholder
    - `src/ui/possessed/possessedScreen.ts` (`UiScreen`: input plate with label and INSPECT, Doctor line, notice, three tabs with the disabled Scroll tab text, aria-live region, BACK), `sealAltar.ts` (rows with prefix, `AS<n>`, label, state name, cause, badge via `createModeMark`, coverage text), `iodaChart.ts` (inline SVG polylines with `role="img"` and a `<details>` table), `scrollPanel.ts` (ROA block, ROV block, templates in `<pre>` with the label) and `copyButton.ts` (Clipboard API, fallback and "Copied" or "Copy failed" announcements, never throws)
    - User text only through `textContent`. Reuse `ClayButton`, `createBackdrop`, the Finale `announcer`. Static loading indicator under reduced motion. No `fetch(`
    - Ask the maintainer, then remove `src/ui/screens/placeholderScreen.ts`, its test and `POSSESSED_PLACEHOLDER` from `src/ui/strings.ts`
    - _Requirements: 1.1, 1.3, 1.6, 1.8, 1.9, 2.1, 2.5, 4.8, 4.9, 5.3, 5.8, 6.13, 7.6, 10.1 to 10.4, 10.6_

  - [ ]* 8.3 Write DOM example tests (jsdom if available, otherwise skip)
    - Tab keyboard path, disabled Scroll tab text, COPY announces "Copied" and "Copy failed", `role="alert"` on a bad input
    - **Validates: Requirements 1.8, 2.5, 6.13**

  - [ ] 8.4 Wire the real ports and the app
    - `src/ui/possessedDeps.ts` (like `floor1Deps.ts`): the `InspectPort` over the adapters, `getOutageSignalPair` with the 7 day window, the clock and the UI port
    - `src/ui/app.ts`: build `PossessedScreen` for `possessed` with `initialQuery` from the state, `parsePossessedParam(win.location.search)` into `initialState`, and dispose the controller with the screen
    - _Requirements: 1.2, 7.1, 7.2, 8.4_

- [ ] 9. Review
  - [ ] 9.1 Accuracy review
    - Delegate `sealSummary.ts`, `scroll.ts`, `templates.ts`, `rirPortals.ts`, `strings.ts` and the Seal Altar and Scroll text to `network-accuracy-reviewer` (RFC 6811 names 1:1, Invalid names its cause or "cause not reported", ROA at the RIR portal by the holder, ROV is router behaviour and never "creating a ROA", templates labelled and unconfirmed lines commented, `AS13335` form, no "hijack" for an Invalid, no IODA verdict). Fix every FAIL and log real catches in `docs/AGENT_CATCHES.md`
    - _Requirements: 4.7, 6.15, 9.4, 5.6_

- [ ] 10. Final checkpoint
  - Run `npm run typecheck`, `npm test` and `npm run build` once. Update `docs/PROGRESS.md` (what was built, the decisions, what was not verified in a browser: the real RIPEstat and IODA runs, the COPY button in a browser, the deep link on a cold load). Report to the user and wait for a go-ahead
