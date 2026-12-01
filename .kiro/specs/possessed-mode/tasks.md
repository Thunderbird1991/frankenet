# Implementation Plan: Possessed Mode

## Overview

Language: TypeScript (`vitest` and `fast-check`, `node` environment). The plan builds the pure controller core first (`src/possessed/`), then the three new adapters after their upstream responses are verified, then the controller, the DOM screen and the app wiring. Four tests are required, one per property in the design: classification and routing, seal mapping, ROA/ROV template content, and the Lantern_Address derivation. The Lantern test is required because `firstUsableHost` is a small pure function, so the test is cheap. Every other test is optional (`*`).

## Working rules

- **Stop and report if a test fails twice.** If the same test fails after a second fix attempt, stop, do not try a third fix, and report the test name, the failing example and what was tried.
- **No commits.** Do not run `git commit`, `git push` or `git reset`. Leave all changes in the working tree.
- Routing correction (2026-12-01): only an ASN input expands into announced prefixes. See tasks 9.1 to 9.5.
- Verify-first: no adapter code is written until task 1 is complete. If no DoH resolver with a CORS header that permits browser calls is found, stop and ask the maintainer (requirement 3.3). Do not route through an unreviewed proxy.
- Test rows and registry answers built by hand carry "constructed" in the test name and are never shown as telemetry. No `Math.random()` for telemetry values.
- Code in `src/possessed/` and `src/ui/possessed/` contains no `fetch(`, no `new WebSocket(`, no `Math.random()` and no `any`.

## Tasks

- [ ] 1. Verify upstream responses first
  - [ ] 1.1 Verify a DoH resolver and its CORS header
    - Call `https://cloudflare-dns.com/dns-query?name=example.com&type=A` with `Accept: application/dns-json` and send an `Origin` header. Read the real response headers and body.
    - Record the endpoint, the date, the `Access-Control-Allow-Origin` value and a trimmed real `Answer[]` sample in `docs/AGENT_CATCHES.md`.
    - If the header is missing or does not permit the app origin, try the next candidate resolver. If none qualifies, stop and ask the maintainer.
    - _Requirements: 3.2, 3.3_

  - [ ] 1.2 Verify the real RIPEstat `announced-prefixes` response
    - Fetch `https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS13335` and a small ASN, read the real body, and confirm `data.prefixes[].prefix`, the order and the resource echo.
    - Record the verified shape, the date and the observed response time in `docs/AGENT_CATCHES.md`.
    - _Requirements: 3.4, 3.5_

  - [ ] 1.3 Verify the real RIPEstat `rir` response
    - Fetch `https://stat.ripe.net/data/rir/data.json?resource=<prefix>` for one prefix from each of at least two registries, and confirm `data.rirs[].rir` and `last_time`.
    - Record the verified shape and the date in `docs/AGENT_CATCHES.md`.
    - _Requirements: 3.4, 7.6, 7.7_

- [ ] 2. Build the pure controller core in `src/possessed/`
  - [ ] 2.1 Create config and shared types
    - Create `src/possessed/config.ts` (`POSSESSED_CONFIG`: cap 20, concurrency 4, chart 7 days, default region `SG`).
    - Create `src/possessed/deps.ts` with `OriginPair`, `AnnouncedSet`, `SealRow`, `InspectPort`, `PossessedView`, `PossessedUiPort` and `PossessedDeps` as in the design. No `any`.
    - _Requirements: 3.5, 3.10, 6.1, 10.6_

  - [ ] 2.2 Implement `route.ts`
    - `buildRoute(target)` returns `asn-direct`, `prefix-origin` or `domain-resolve`, and no path for an unrecognized or non-globally-routable input. Use `classifyTarget` and `isGloballyRoutable`, no other parser.
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

  - [ ] 2.3 Write the required test for classification and routing
    - File: `src/possessed/__tests__/route.test.ts`.
    - **Property 1: Classification and routing pick the right path**
    - **Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 12.1**
    - Cover `13335`, `as13335`, `AS13335`, `As13335` (same ASN, displayed `AS13335`), an IPv4 prefix, an IPv6 prefix in canonical form, a bare IP, a domain, an unrecognized input and a non-routable address. Use `fast-check` with at least 100 iterations, tagged `Feature: possessed-mode, Property 1`.

  - [ ] 2.4 Implement `announced.ts` and `sealSummary.ts`
    - `capAnnounced(prefixes, cap)` keeps order and returns `totalAnnounced`. `summarize(rows)` returns counts, `coveragePercent` (`round(100 * sealed / checked)`, `null` when `checked` is 0), the verdict by priority `cursed`, `unprotected`, `clean`, `none`, the weakest badge and the oldest `capturedAt`. Unchecked rows are excluded from the denominator.
    - Map Valid to Sealed, Invalid to Cursed, NotFound to Unprotected, copying state, label and cause from the adapter result without deriving them.
    - _Requirements: 3.5, 3.6, 3.7, 3.11, 4.2, 4.4, 4.6, 10.2_

  - [ ] 2.5 Write the required test for the seal mapping
    - File: `src/possessed/__tests__/sealSummary.test.ts`.
    - **Property 2: Seal mapping, Coverage and Seal_Verdict are exact**
    - **Validates: Requirements 4.2, 4.4, 4.6, 10.2, 12.2**
    - Generate constructed rows (states, causes, badges, unchecked rows). Assert the 1:1 label mapping, the `checked` count, the percent, the verdict priority, the weakest badge and the oldest `capturedAt`. At least 100 iterations, tagged `Feature: possessed-mode, Property 2`.

  - [ ] 2.6 Implement `lantern.ts`
    - `firstUsableHost(cidr)`: network address + 1, except IPv4 `/31` and `/32` and IPv6 `/128` use the network address. Build on `ParsedCidr.network` (bigint) and `formatCidr`; the result is a single host address with the family's maximum prefix length.
    - `pickLanternPrefix(cappedPrefixes)` returns a `LanternPick`: `{kind:'target'}` from the first prefix regardless of Seal_State, `{kind:'no-announced-prefixes'}` for an empty list, `{kind:'address-not-routable', prefix}` when the first usable host is not globally routable. Each reason has its own message in `strings.ts`.
    - _Requirements: 6.4, 6.5, 6.7_

  - [ ] 2.7 Write the required test for the Lantern_Address
    - File: `src/possessed/__tests__/lantern.test.ts`.
    - **Property 3: The Lantern_Address is the correct first usable host**
    - **Validates: Requirements 6.4, 6.5, 6.7, 12.4**
    - Example cases: IPv4 `/24`, `/30`, `/31`, `/32` and IPv6 `/48`, `/127`, `/128` give the expected address; a non-routable first address (e.g. `192.0.2.0/24`) gives `address-not-routable` with that prefix, an empty list gives `no-announced-prefixes`, and the two messages differ. Add a property over generated prefixes (host length, +1 rule) and over ordered lists (`pickLanternPrefix` uses the first prefix). Tagged `Feature: possessed-mode, Property 3`.

  - [ ] 2.8 Implement `rirPortals.ts` and `templates.ts`
    - `rirPortals.ts`: portal names for APNIC, RIPE NCC, ARIN, LACNIC and AFRINIC only. Use the verified `rir` names from task 1.3 to match the strings the lookup returns.
    - `templates.ts`: the Cisco IOS XR and MikroTik RouterOS v7 ROV_Templates with the approved texts (documentation-only values AS64500, 192.0.2.10, 203.0.113.1; MikroTik from the official MikroTik RPKI manual), each labelled "template, review before applying". The Cisco text is one `router bgp` block (route-policy first) with the comment that enabling origin validation under the address family depends on the IOS XR release, and a remote-as reminder. The MikroTik text comments on PEER-NAME and the `refresh-interval=20` example. `rirPortals.ts` also exports `portalNoteFor` (APNIC national-registry note). No text may say a router creates a ROA. Portal names: MyAPNIC, "RPKI Dashboard in the RIPE NCC LIR Portal", ARIN Online, MiLACNIC, MyAFRINIC.
    - _Requirements: 7.6, 7.7, 7.8, 7.9, 7.10_

  - [ ] 2.9 Implement `scroll.ts`
    - `buildScroll(rows, registries)`: empty unless at least one row is Cursed or Unprotected. ROA_Block states a ROA is created at the RIR portal by the prefix holder. Each Unprotected prefix lists the canonical prefix, `AS<number>` and a `maxLength` equal to the prefix length. Each Cursed prefix states what its own cause allows and leaves the decision to the user, and never invents a cause when it is `unspecified`: it shows exactly "cause not reported, check the ROA at your RIR". ROV_Block states ROV is a router behaviour and includes both templates.
    - Interpolate only canonical prefixes, integer ASNs and registry names from the port, never raw input text.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.11_

  - [ ] 2.10 Write the required test for ROA and ROV template content
    - File: `src/possessed/__tests__/scroll.test.ts`.
    - **Property 4: The scroll states only confirmed facts, scoped to the shown rows**
    - **Validates: Requirements 7.3, 7.4, 7.5, 7.6, 7.7, 7.9, 7.10, 7.11, 12.3**
    - Assert: a ROA entry carries the prefix, `AS<number>` and a default `maxLength` equal to the prefix length; each ROV_Template carries "template, review before applying" and its vendor keywords; the portal shows only for the five RIRs; a Cursed row with cause `unspecified` yields exactly "cause not reported, check the ROA at your RIR"; no generated string says a router creates a ROA or contains raw input text. Tagged `Feature: possessed-mode, Property 4`.

  - [ ] 2.11 Implement `strings.ts` and `deepLink.ts`
    - `strings.ts`: the Doctor lines from requirement 9 as typed constants (clean, unprotected and three cause-aware Cursed lines), `fillLine`, which returns no line when a token is missing, and `cursedLine(row)`, which takes `{maxLength}` from the row's own ROAs and returns no line when it is unavailable. `{pct}` is the whole percent of checked rows that are Unprotected, `{prefix}` the first Cursed prefix, `{asn}` an `AS<number>`. Also `coveringOriginText` (requirement 3.12). No language-model text.
    - `deepLink.ts`: `parsePossessedParam(search)` using `URLSearchParams`, never throws, `null` when absent or empty; `shareLink(target, loc)` builds `<origin><path>?possessed=<canonical value>`.
    - _Requirements: 7.13, 8.3, 9.1, 9.2, 9.3, 9.4, 9.6, 9.7_

  - [ ] 2.12 Delegate scroll template review to `network-accuracy-reviewer`
    - Invoke the `network-accuracy-reviewer` sub-agent on `src/possessed/scroll.ts`, `src/possessed/templates.ts`, `src/possessed/rirPortals.ts` and `src/possessed/strings.ts`.
    - Ask it to check: RFC 6811 state names and the 1:1 Sealed/Cursed/Unprotected mapping, ROA versus ROV wording (a ROA is created at the RIR portal by the prefix holder, routers do ROV), the cause wording for Invalid, ASN display as `AS13335`, the "template, review before applying" label, Cisco IOS XR and MikroTik RouterOS v7 syntax (unconfirmed lines carry a comment), and the Doctor line wording.
    - Fix every blocking finding it reports, re-run `src/possessed/__tests__/scroll.test.ts`, and record any finding left open in the final report.
    - _Requirements: 7.3, 7.5, 7.8, 7.9, 7.10, 9.1, 9.2, 9.3_

  - [ ]* 2.13 Write optional tests for the cap notice and the token guard
    - Capping at 20 keeps RIPEstat order and the "showing 20 of N" notice appears exactly when `totalAnnounced > 20`. No rendered Doctor line contains an unfilled `{token}`.
    - _Requirements: 3.5, 3.6, 3.7, 9.5, 9.7_

- [ ] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. If any test fails twice, stop and report.

- [ ] 4. Implement the new adapters
  - [ ] 4.1 Implement `src/adapters/dohResolve.ts`
    - Use the endpoint verified in task 1.1, A and AAAA queries, filter `Answer[]` to type 1 and 28, reject a payload answering a different name. Go through `resolveTelemetry`, store `source`, `capturedAt` and the raw response in snapshots captured from the real API.
    - _Requirements: 3.1, 3.2, 10.4_

  - [ ] 4.2 Implement `src/adapters/ripestatAnnouncedPrefixes.ts`
    - Parse the shape verified in task 1.2, keep the response order, report `totalAnnounced` before any cap, reject a payload for a different resource (pattern in `ripestatRpki.ts`).
    - _Requirements: 3.4, 3.5, 10.4_

  - [ ] 4.3 Implement `src/adapters/ripestatRir.ts`
    - Parse the shape verified in task 1.3, use the entry with the latest `last_time` when several are present, reject a payload for a different resource.
    - _Requirements: 3.4, 7.6, 7.7, 10.4_

  - [ ] 4.4 Export the new adapters
    - Add the three adapters to `src/adapters/index.ts`.
    - _Requirements: 10.4_

  - [ ]* 4.5 Write optional fixture tests for the three parsers
    - Use trimmed real responses saved in task 1. Each parser rejects a payload that answers a different resource.
    - _Requirements: 3.2, 3.4_

- [ ] 5. Implement the controller
  - [ ] 5.1 Implement `src/possessed/controller.ts`
    - `inspect`, `retry(station)`, `setProbeRegion`, `view`, `dispose`. Classify, route, resolve the Origin_ASN (lowest ASN when several, all listed), fetch and cap the Announced_Set, validate with `mapWithConcurrency` at 4, run the IODA station as soon as the Origin_ASN is known, run the Lantern station (direct target, or first-prefix Lantern_Address, with the "probe of {address}, the first usable address of {prefix}" label), fetch registries and build the scroll.
    - Use a token per inspection and a linked `AbortController` per station. Wrap every port call in `try/catch` so a failure becomes that station's `failed` state. Ignore stale results and render nothing after `dispose`.
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 2.8, 3.1, 3.5, 3.8, 3.9, 3.10, 3.11, 5.1, 6.2, 6.3, 6.4, 6.6, 6.7_

  - [ ]* 5.2 Write optional controller tests with fake ports
    - A rejected port call never throws, a stale result is ignored, a region change restarts only the Lantern station, `dispose` issues no later render.
    - _Requirements: 1.5, 1.7, 6.3_

- [ ] 6. Build the DOM screen in `src/ui/possessed/`
  - [ ] 6.1 Implement `copyButton.ts`
    - Clipboard API, announces "Copied" or a failure message and keeps the text selectable. Uses `ClayButton`.
    - _Requirements: 7.12_

  - [ ] 6.2 Implement the four station renderers
    - `sealAltar.ts` (rows, Coverage text, icon plus text plus colour, badges, cause text), `iodaChart.ts` (inline SVG, line breaks at `null`, min/max/latest/count as text, no threshold, "IODA unavailable" per signal), `lanternPath.ts` (region picker default `SG`, hop list with `*`, badge, region, `capturedAt`, one-address statement), `scrollPanel.ts` (ROA_Block and ROV_Block as separate blocks, COPY per template, share link COPY). User text only through `textContent`.
    - _Requirements: 3.6, 3.7, 4.1, 4.3, 4.4, 4.5, 4.7, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 6.1, 6.8, 6.9, 6.10, 7.1, 7.2, 7.13, 10.1, 10.3, 10.5_

  - [ ] 6.3 Implement `possessedScreen.ts`
    - `UiScreen` with the input plate, INSPECT with Enter-to-submit, the Doctor line, notice, four keyboard-operable tabs with focus outline and accessible names, per-station Try again, BACK, and one `aria-live="polite"` region. Bad-input message uses `role="alert"` and keeps the typed text. The screen only renders `PossessedView` and calls controller methods.
    - _Requirements: 1.3, 1.4, 1.6, 1.8, 1.9, 2.1, 2.6, 9.5_

  - [ ] 6.4 Implement `src/ui/possessedDeps.ts`
    - Wire the real `InspectPort` to the adapters (DoH, network-info origin lookup, announced-prefixes, rpki-validation, rir, IODA signals, Globalping traceroute).
    - _Requirements: 10.4_

- [ ] 7. Wire the screen into the app
  - [ ] 7.1 Update screen state, flow and boot plan
    - `screenState.ts`: screen id `possessed`, `possessedQuery`, `parsePossessedParam`, `initialState` option; `boot-done` goes to `possessed` when a query exists; `open-possessed` clears the query; `back` goes to the title. `?tour=1` and `?possessed=` together keep the Judge Tour flag. `bootPlan.ts`: `skipBootScreen` also for `?possessed=`. Update `flow.ts` accordingly.
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.6, 11.1_

  - [ ] 7.2 Update `app.ts` and remove the placeholder
    - Show `PossessedScreen` for `possessed`, pass `initialQuery` and inspect once when it is non-null (including an unrecognized value, which shows the bad-input message in the screen). Open it through the clay smear from the title, the game and the Autopsy Report's CHECK YOUR OWN NETWORK. `src/ui/screens/placeholderScreen.ts` and `POSSESSED_PLACEHOLDER` are already removed (decision approved), with their references in `ui.examples.test.ts` and `sourceRules.test.ts`.
    - _Requirements: 1.1, 1.2, 1.4, 8.1, 8.4, 11.1_

  - [ ]* 7.3 Write optional deep-link tests
    - `parsePossessedParam` never throws and returns `null` for absent or empty values; `shareLink` round-trips through `classifyTarget`; `?tour=1` with `?possessed=` keeps both.
    - _Requirements: 8.2, 8.3, 8.6_

- [ ] 8. Final checkpoint - Ensure all tests pass
  - Run the four required tests and the full `vitest --run`. Check that `src/possessed/` and `src/ui/possessed/` contain no `fetch(`, `new WebSocket(`, `Math.random()` or `any`. Do not commit. If any test fails twice, stop and report.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Routing correction: only an ASN expands into announced prefixes (2026-12-01)
  - [x] 9.1 Verify the origin endpoint on real answers
    - Compared RIPEstat `prefix-overview`, `looking-glass`, `network-info` for 93.175.147.0/24; chose `prefix-overview`. Recorded in `docs/AGENT_CATCHES.md`.
    - _Requirements: 3.13_
  - [x] 9.2 Add `src/adapters/ripestatPrefixOrigins.ts`, its real fixtures and test
    - Fixtures `ripestat-prefix-overview-beacon` and `-less-specific` are captured by `scripts/capture-fixtures.mjs`, not hand written. Test: `src/adapters/__tests__/ripestatPrefixOrigins.test.ts`.
    - _Requirements: 3.13, 10.4_
  - [x] 9.3 Correct `route.ts`, the `InspectPort` (new `prefixOrigins`) and the controller
    - Paths `prefix-validate`, `ip-covering`, `domain-resolve`: validate pairs of (origin ASN, prefix) and never call `announcedPrefixes`. `asn-direct` keeps the capped Announced_Set and "showing 20 of N". Unchecked rows keep the adapter error text and render as "check failed: ...".
    - _Requirements: 3.1, 3.5, 3.6, 3.8, 3.9, 3.11, 3.12, 3.13, 6.4_
  - [x] 9.4 Required test: the beacon case with constructed ports
    - `src/possessed/__tests__/controller.routing.test.ts` (ports labelled "constructed") and `route.test.ts`: 93.175.147.0/24 routes to `prefix-validate`, calls `prefixOrigins` once, never `announcedPrefixes`; an ASN calls it; a bare IP and a domain use the covering-prefix path.
    - _Requirements: 3.5, 3.13, 12.1_
  - [x] 9.5 Update requirements and design
    - Done in this change.

## Notes

- Tasks marked with `*` are optional and can be skipped. The four required tests are 2.3, 2.5, 2.7 and 2.10.
- Stop and report if a test fails twice. Make no commits.
- Task 1 gates tasks 4 and later. The pure core (task 2) does not call the network.
- Each task references specific requirements for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2", "2.4", "2.6", "2.8", "2.11"] },
    { "id": 5, "tasks": ["2.3", "2.5", "2.7", "2.9", "2.13"] },
    { "id": 6, "tasks": ["2.10"] },
    { "id": 7, "tasks": ["2.12"] },
    { "id": 8, "tasks": ["3"] },
    { "id": 9, "tasks": ["4.1", "4.2", "4.3"] },
    { "id": 10, "tasks": ["4.4"] },
    { "id": 11, "tasks": ["4.5", "5.1", "6.1", "6.2", "7.1"] },
    { "id": 12, "tasks": ["5.2", "6.3", "6.4"] },
    { "id": 13, "tasks": ["7.2"] },
    { "id": 14, "tasks": ["7.3"] },
    { "id": 15, "tasks": ["8"] }
  ]
}
```
