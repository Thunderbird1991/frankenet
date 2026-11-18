# Implementation Plan: Finale Gameplay

## Overview

The plan builds the Finale from the bottom up, so `npm run typecheck` and `npm test` pass after every task. The Calm_Phase is at least 8 s (`calm.minSeconds`) and at most 30 s (the finder deadline). The finder starts at mount. The possession starts at the later of 8 s after mount and the moment the finder settles (a live Invalid, or the 30 s deadline, 5 failures or a stream that is not live within 5 s, with the bundled snapshot). A live Invalid confirmed before 8 s is held until 8 s, and an early give-up waits until 8 s. The Judge Tour, a retry and `restartSearch()` have no minimum. The only calm rule is the pure `calmExit` on the injected clock. Order: config, strings and the Token_Guard; the pure data logic (rate meter, ledger, possession model, the single Candidate_Rules module, finder, calm line scheduler); the bundled real snapshots and the capture script (which imports the same Candidate_Rules module); engine and UI seams; the controller and its pure helpers; the 3D presentation; the DOM components and App wiring; the Judge Tour; source rules, docs and the manual checks.

Language: TypeScript (strict, no `any`) in `src/floors/finale/`, `src/ui/finale/` and small edits in `src/engine/`, `src/adapters/index.ts` and `src/ui/`. The capture script is TypeScript (`scripts/capture-invalid.ts`), run with `npx tsx`. Tests use Vitest and fast-check in the `node` environment. No UI framework. The only new dependency is the devDependency `tsx`, used by the capture script only.

Test marking. Only the network-accuracy and RPKI tests are required: design Properties 1 to 12, which are requirement 18.3 (a) to (l). They have no asterisk. Every other new test is optional and marked `*`. Existing tests that break because the code under them changes are updated inside the implementation task that breaks them. That update is part of the task and is not starred.

## Rules that apply to every task

- Every tuning value lives in `FINALE_CONFIG` (`src/floors/finale/config.ts`), or in the existing `CONFIG` (`src/engine/config.ts`) or `UI_CONFIG` (`src/ui/config.ts`). Tests import these and assert behaviour computed from them. The allowed literals are the requirement values themselves (requirement 18.6): 8 s minimum calm, 30 s finder deadline (which is also the longest calm), 1 call per second, 2 s hold, 4 pulses per second, 3 Mistakes.
- Every Doctor line, fallback, HUD text, prompt and Finale label lives only in `src/floors/finale/strings.ts`. Words that already exist in `src/ui/strings.ts` (such as CLOSE and BACK) are imported, not repeated. New engine prompts go in `PROMPTS` in `src/engine/strings.ts`, as the design says.
- No `Math.random()` in finale code. Visual noise uses `mulberry32` and `hash32` from `src/engine/prng.ts`. No `any`.
- Network calls only through `src/adapters/`. The finder, the stream and the snapshot loader receive their ports through `FinaleDeps`.
- Required tests use only real telemetry as input: the fixtures `src/adapters/__fixtures__/ripestat-rpki-*.json` and `ris-live-rrc00-60s.json`, `data/cache/ris-live/*.json`, and the real captures in `data/cache/finale/*.json`. Fast-check varies structure only (order, duplicates, timing, which results arrive, which badge label is attached). No hand-written telemetry, snapshot or fixture anywhere.
- The Candidate_Rules exist once, in `src/floors/finale/candidateRules.ts`. The finder and `scripts/capture-invalid.ts` both import it. No other file copies the routable check, the dedupe or the queue.
- Pure modules (`config`, `strings`, `format`, `phase`, `possession`, `candidateRules`, `calmLines`, `finder`, `rateMeter`, `ledger`, `snapshot`, `session`, `tourScript`, `rank`, `autopsy`, `ticker`, `dawn`, `trace`, `glow`, `controller`, `streamBadge`) import no DOM global and no Three.js at load. DOM components take `doc` as a parameter. Only `visuals.ts` and `index.ts` import Three.js.
- Nothing timed uses a real timer in the controller, finder, tour or dawn. They read the injected clock through `tick(nowMs)`.
- Reuse, do not copy: `DataModeBadge`, `BadgeState`, `toDataMode`, `SubtitleBar`, `ClaySmear`, `ClayButton`, `SettingsPanel` focus logic, `lightFlashMode`, `chestPulse`, `createClayMaterial`, `BundledLoader`, `getRpkiValidation`, `createRisLiveStream`.
- Each property test uses `numRuns: 200` and carries the comment `// Feature: finale-gameplay, Property N: <title>`.
- Run commands only through `npm` scripts. Each task ends with `npm run typecheck` and `npm test` passing. `npm run build` runs only at checkpoints.
- Never hand-write a capture or fixture. If `npm run invalid:capture` cannot produce the beacon capture, stop and ask the user.
- The bundled Possession is the RIPE NCC RPKI test beacon 93.175.147.0/24 (design F28), captured from RIPEstat only (looking-glass for the observed origin, then rpki-validation for that origin). Only the `invalid_asn` snapshot is bundled; `invalid_length` is optional and comes only from live finds. The Grimoire footer and a Doctor line (`possession.beacon`) say it is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement, whenever the beacon snapshot is used (required test m).

## Tasks

- [x] 1. Foundation: config, strings, Token_Guard, wording scan
  - [x] 1.1 Create the Finale config
    - `src/floors/finale/config.ts`: frozen `FINALE_CONFIG` as in design section 3.1 with every number. There is no `calmSeconds` key (design F23). The calm keys are `calm: { minSeconds: 8, explainAtSeconds: 0, notLiveRateLineAtSeconds: 5 }` (design F26). Then `finder` (deadline 30, call interval 1, `maxInFlight` 4, `queueSize` 64, `maxConsecutiveFailures` 5, `liveWaitSeconds` 5, `callTimeoutMs`), `rate` (window 5, sample every 1), `pulse` (amplitude 0.06, `holdSteps` 3, `idleSeconds` 2), `glow`, `lever.holdSeconds` 2, `exorcism.seconds` 2, `strap`, `badEnding.lightsOutSeconds` 2, `dawn` (letter 0.5, cues 0/6/15/22, sign, ticker capacity), `tour` offsets (grimoire 3, choose 8, close 8.5, hold 9, autopsy by 25, `dawnScale` 0.5), `rank` thresholds, `trace`, `maxMistakesPerAttempt` 3
    - Export the config type pieces (`FinderConfig`, `RankConfig`, `GlowConfig`) used by later modules
    - The requirement literals of 18.6 (`calm.minSeconds` 8, `finder.deadlineSeconds` 30, `finder.callIntervalSeconds` 1, `lever.holdSeconds` 2, `maxMistakesPerAttempt` 3, and no `calmSeconds` key) are asserted in the required tests that use them: 2.12 (30 s, 1 call per second), 6.11 (8 s, 30 s, no `calmSeconds`), 6.10 (4 pulses per second) and 6.9 (2 s hold, 3 Mistakes)
    - _Requirements: 1.4, 1.5, 18.6, 2.3, 2.4, 3.1, 4.5, 4.7, 4.8, 4.9, 4.10, 4.16, 6.6, 9.2, 10.1, 11.3, 12.4, 13.2_

  - [x] 1.2 Create format helpers, Doctor lines and the Token_Guard
    - `src/floors/finale/format.ts`: `DoctorLine` and `TokenKind` types, `formatAsn` (null unless a non-negative integer up to 4 294 967 295), `formatLength`, `formatRunTime(ms)` (`m:ss`, unpadded minutes that may exceed 59, `0:00` for negative or non-finite input), `causeWords(cause)`, and `fillTemplate(line, values)` returning the fallback when any declared token is missing, `undefined`, `null`, `NaN`, not finite, not the right kind or an empty string, or when braces remain
    - `src/floors/finale/strings.ts`: `DOCTOR_LINES` (every line of the design table in section 3.14 with its fallback), `FINALE_TEXT` (HUD alert, `CACHED` tag, `ROUTE REJECTED BY ROV`, hold bar label, Grimoire titles and labels, `ROA not reported`, `and {n} more`, `cause not reported`, `Correct answer`, seals, buttons, unavailable text, Autopsy labels, `SKIP`, the Grimoire footer), `PHASE_ANNOUNCEMENTS`. Fallbacks have no digit and no brace
    - _Requirements: 3.5, 3.6, 6.7, 6.8, 7.6, 7.7, 7.8, 7.9, 7.10, 9.8, 9.9, 9.10, 10.3, 11.2, 11.3, 11.4, 11.7, 12.2, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 17.5_

  - [x] 1.3 Write the Token_Guard test (required, test i)
    - **Property 9: Token guard**
    - File: `src/floors/finale/__tests__/tokenGuard.pbt.test.ts`. Token values come from a real Possession-shaped source (the real fixtures and captures); the generator removes or corrupts tokens (`undefined`, `null`, `NaN`, `Infinity`, empty string, wrong type). Include the check that every fallback has no digit and no brace
    - **Validates: Requirements 14.2, 14.3, 14.5, 6.8, 9.8**

  - [x] 1.4 Write the terminology and wording scan (required, test k)
    - **Property 11: Terminology and wording**
    - File: `src/floors/finale/__tests__/terminology.test.ts`. Scans every string in `src/floors/finale/strings.ts` and the string literals of `src/ui/finale/` when the folder exists. Checks: no `Sealed` or `Valid` next to an Invalid state, the cause phrase next to every Invalid or Cursed statement (except the listed exceptions), nothing says a router, router config or ROV creates a ROA, the footer says the prefix holder creates a ROA at the registry portal and routers perform ROV, no `BGP hijack` or `BGP route leak` in Doctor lines or fallbacks, `ROUTE REJECTED BY ROV` present, `ORIGIN VALIDATED` and `(SEALED)` absent, Doctor line text only in `strings.ts`
    - **Validates: Requirements 7.6, 7.7, 7.8, 7.9, 7.10, 9.9, 9.10, 14.4, 14.8**

- [x] 2. Data logic (pure)
  - [x] 2.1 Export the adapter helpers the Finale needs
    - `src/adapters/index.ts`: also export `createRisLiveStream`, `parseRisUpdate`, `PULSE_INTERVAL_MS`, `RIS_LIVE_SOURCE`, `RIS_SAMPLE_SNAPSHOT_NAME`, the types `RisLiveStream`, `RisPulse`, `RisUpdate`, `RisStatus`, `RisLiveStats`, and `parseRpkiValidation`, `isIsoUtc` and the type `BundledLoader`. No behaviour change
    - _Requirements: 17.8_

  - [x] 2.2 Implement the update-rate meter
    - `src/floors/finale/rateMeter.ts`: `RateSample`, `updatesPerMinute(a, b, windowSeconds)` (null unless both ends are `live` with the same reconnect count, `Math.round(delta * 60 / seconds)`, at least 0), `UpdateRateMeter` with `sample` and `value` as in design section 3.4
    - _Requirements: 3.1, 3.2, 3.3, 3.4_

  - [x] 2.3 Write the rate meter test (required, test b)
    - **Property 2: Honest updates per minute**
    - File: `src/floors/finale/__tests__/rateMeter.pbt.test.ts`. `received` counts come from frame offsets of the real RIS fixture; statuses and timing vary
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**

  - [x] 2.4 Implement the data ledger and the stream badge mapping
    - `src/floors/finale/ledger.ts`: `LedgerEntry`, `DataLedger` (`add` rejects an empty source or a `capturedAt` that is not ISO 8601 UTC, one entry per `source`, newest `capturedAt` wins, ties keep the earlier, `entries`, `clear`), `ledgerEntryOf(provenance)`
    - `src/ui/dataMode.ts`: `BadgeState` `no-data` gets `detail?: string`, and `badgeDescription` appends it. Existing callers unchanged
    - `src/ui/finale/streamBadge.ts`: pure `streamBadgeState({ hasPulse, status, provenance, lastError })`: `checking` before a pulse, `no-data` with `detail` for replay with no pulse and a `lastError`, otherwise the mode from `toDataMode` with the provenance
    - _Requirements: 3.7, 3.8, 3.9, 3.10, 12.6, 12.7_

  - [x] 2.5 Write the provenance and ledger test (required, test a)
    - **Property 1: Provenance badges and ledger entries**
    - Files: `src/floors/finale/__tests__/ledger.pbt.test.ts` and `src/ui/__tests__/finaleStreamBadge.pbt.test.ts`. Provenance `source` and `capturedAt` values come from the real fixtures and captures; the badge label and order vary
    - **Validates: Requirements 3.7, 3.8, 3.10, 12.6, 12.7**

  - [x] 2.6 Implement the Possession model, cause judging and Grimoire pages
    - `src/floors/finale/possession.ts`: `Possession`, `CauseChoice`, `buildPossession` (null unless Invalid, ASN equals `originAsn`, and the announced list holds the prefix), `causeOfChoice`, `judgeCause` (`unspecified` accepts both choices, no derivation from lengths or ASNs), the ROA choice rule, `GrimoirePages` and `grimoirePages(p)` that only copies and formats fields
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.16_

  - [x] 2.7 Write the cause judging test (required, test g)
    - **Property 7: Cause judging**
    - File: `src/floors/finale/__tests__/cause.pbt.test.ts`. Uses the real Invalid fixtures and captures; assigns each of the three `InvalidCause` values and both choices. Checks that `causeWords` returns the three phrases
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.6**

  - [x] 2.8 Write the Grimoire page content test (required, test h)
    - **Property 8: Grimoire page content equals the data**
    - File: `src/floors/finale/__tests__/grimoire.pbt.test.ts`. Reorders, truncates or empties the real ROA list (structure only). Checks every displayed value against a formatted datum, the ROA choice rule, `moreCount`, `notReported`, and each page's own provenance
    - **Validates: Requirements 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.16**

  - [x] 2.9 Implement the Candidate_Rules module and the queue
    - `src/floors/finale/candidateRules.ts` (design 3.5, F24): imports `parseCidr` and `isGloballyRoutable` directly from `src/adapters/normalize/` with the repo's normal extensionless relative imports (both Vite and `tsx` resolve them). Exports `CANDIDATE_RULES` (non-empty description string), `CandidateSource`, `CandidateCore`, `extractCandidates(update)` (empty for `originAsn === null`, skips prefixes whose address part `isGloballyRoutable` rejects, ignores withdrawn prefixes, key `${asn}|${prefix}`) and the generic `CandidateQueue<T extends { key: string }>` (capacity argument, duplicate keys refused including keys already taken, oldest dropped when full, `take()` newest first and each entry at most once)
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 5.1_

  - [x] 2.10 Write the candidate extraction test (required, test c)
    - **Property 3: Candidate extraction**
    - File: `src/floors/finale/__tests__/candidateRules.pbt.test.ts`. Imports `extractCandidates` and `CandidateQueue` from `candidateRules.ts`. Real RIS fixture updates (including AS_SET paths and withdrawal-only updates) in any order and repetition. Also an example check that `CANDIDATE_RULES` is non-empty. The scan of `scripts/capture-invalid.ts` is added in task 3.5, after the script exists
    - **Validates: Requirements 4.2, 4.3, 4.4, 4.5, 5.1**

  - [x] 2.11 Implement the Possession_Finder
    - `src/floors/finale/finder.ts`: `PossessionFinder` as in design section 3.5, built on `CandidateQueue<FinderCandidate>` and `extractCandidates` from `candidateRules.ts`: `start`, `offer` (LIVE_STREAM only), `setStreamStatus`, `tick`, `stop`, a generation number so late results are ignored, at most one call started per tick and one per `callIntervalSeconds`, `maxInFlight`, the deadline abort at exactly `start + deadlineSeconds * 1000`, the `no-live` give up after `liveWaitSeconds`, `maxConsecutiveFailures`, acceptance only for `Invalid` with `LIVE_STREAM` and matching ASN and prefix, exactly one `onSettled` report (`accepted` or `gave-up` with reason `deadline`, `failures` or `no-live`), called synchronously from `tick` or from the call completion. RPKI call: `getRpkiValidation({ asn, prefix }, { preferLive: true, initiator: 'floor', timeoutMs, signal })` through an injected `RpkiPort`
    - _Requirements: 4.1, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 4.13, 4.14, 4.15, 4.16, 4.17, 1.5_

  - [x] 2.12 Write the finder rate limit and deadline test (required, test d, finder part)
    - **Property 4: Finder rate limit, deadline and possession start time**
    - File: `src/floors/finale/__tests__/finder.rate.pbt.test.ts`. Fake clock, fake `RpkiPort` that never returns an accepted result. Checks the call spacing, `maxInFlight`, no call at or after the deadline, abort of in-flight calls, and `gave-up` reported exactly once at exactly `start + 30 000 ms` (tolerance 0). Also: 5 consecutive failures report `gave-up` (`failures`) at the moment of the fifth failure, a stream that is not `live` within 5 s reports `gave-up` (`no-live`) at 5 s with no call started, and an accepted result is reported at the moment it is confirmed, never later. Asserts the literals 1 call per second and 30 seconds. The controller part of this property is task 6.11
    - **Validates: Requirements 4.7, 4.8, 4.9, 4.10, 4.16, 4.17, 1.5**

  - [x] 2.13 Write the finder acceptance test (required, test e)
    - **Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM**
    - File: `src/floors/finale/__tests__/finder.accept.pbt.test.ts`. The fake port returns the real Valid, NotFound, invalid_asn and invalid_length fixtures for the fixture's own query pair, with any badge attached, plus rejected calls and thrown errors
    - **Validates: Requirements 4.1, 4.9, 4.11, 4.12, 4.14**

  - [ ]* 2.14 Implement the CalmLineScheduler
    - `src/floors/finale/calmLines.ts` (design 3.4, F25): `CalmLineId` (`calm.explain`, `calm.rate`, `calm.rate.recorded`), `CalmLineScheduler` with `start`, `tick(nowMs, rate, streamStatus)` (at most one line per call, each at most once, `calm.explain` at calm 0 s, `calm.rate` on the first tick where the meter has a number, `calm.rate.recorded` at or after `notLiveRateLineAtSeconds` while the stream is not `live` and the meter has no number, never both rate lines), `cancel()` (called when the possession starts, not when the finder settles; every later `tick` returns an empty list) and `cancelled`. Pure, reads `FINALE_CONFIG.calm`. Because the calm lasts at least 8 s, `calm.explain` (the BGP explanation) always plays in full before the possession and a held early result does not cut it
    - _Requirements: 3.5, 3.6, 1.4, 14.6, 14.10_

  - [ ]* 2.15 Write the calm line scheduler test
    - **Property 25: Calm lines are cancelled when the possession starts**
    - File: `src/floors/finale/__tests__/calmLines.pbt.test.ts`. Rate values come from the real RIS fixture counts or `null`; timing, confirmation moment and stream status vary. Checks: `calm.explain` once at calm 0 s and before any possession start at or after 8 s; `calm.rate` only when the meter has a number; `calm.rate.recorded` only at or after 5 s with a non-live stream and no number; never both rate lines; no line twice; after `cancel()` every `tick` returns `[]`
    - **Validates: Requirements 3.5, 3.6, 1.4, 14.6, 14.10**

- [x] 3. Bundled real snapshots and the capture script
  - [x] 3.1 Implement snapshot validation and loading
    - `src/floors/finale/snapshot.ts`: `PossessionSnapshot`, `POSSESSION_SNAPSHOT_NAMES`, `validatePossessionSnapshot(file)` (provenance, ISO `capturedAt`, `source`, `raw.rpki` parsed by `parseRpkiValidation` with state `Invalid`, `raw.routing.response` read by `observedOrigin` (one single origin ASN equal to the ASN, status ok), the listed beacon cause check, and `beacon` set for a listed test beacon; `POSSESSION_SNAPSHOT_NAMES` is only `finale-possession-beacon-invalid-asn`; the Possession announcement data is an `ObservedAnnouncement`), `loadPossessionSnapshots(bundled)` (skips invalid files, a rejecting loader gives an empty list), deterministic `chooseSnapshot(valid, lastCause)`. Provenance keeps each file's own `capturedAt`
    - _Requirements: 5.6, 5.7, 5.8, 5.9, 5.10_

  - [x] 3.2 Write the capture script
    - Step 1, add tsx and make `npx tsx scripts/capture-invalid.ts` start (design F27). Run `npm install -D tsx` (the only command that touches dependencies; the workflow rule limits the terminal to npm, npx, node and a few git commands). Create a minimal `scripts/capture-invalid.ts` that only prints a line, run `npx tsx scripts/capture-invalid.ts`, and check that it starts. If `tsx` cannot be installed or cannot run, STOP and ask the user. There is no fallback (no loader, no Vite server, no `.mjs` copy of the rules)
    - `package.json`: `tsx` as a devDependency, and the script `"invalid:capture": "npx tsx scripts/capture-invalid.ts"`. `tsconfig.json`: add `scripts/capture-invalid.ts` to `include` so `npm run typecheck` checks it. The script must compile under strict mode
    - `scripts/capture-invalid.ts` (rewritten for design F28, RIPEstat only, no RIS Live): calls `net.setDefaultAutoSelectFamilyAttemptTimeout(1000)` at the top with a comment (Node's 250 ms happy-eyeballs default failed on the path to stat.ripe.net; the same line is in `capture-fixtures.mjs` and `capture-ghosts.mjs`). Step 1 calls the `looking-glass` data call for `93.175.147.0/24` and reads the observed origin with `observedOrigin` from `snapshot.ts`. Step 2 calls `rpki-validation` for that origin and prefix; it must be `Invalid` with cause `unauthorized-origin-asn`. It saves `data/cache/finale/<stamp>__finale-possession-beacon-invalid-asn.json` in the `SnapshotFile` shape with `raw: { rpki, routing: { source, capturedAt, response } }` from untouched responses. It does not assume the origin ASN. No peer, disagreeing origins, a validation that is not `invalid_asn`, or a failed call: write nothing, exit 1 with the reason
    - Finish with `npm run typecheck` and `npm test` passing
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [x] 3.3 Run the capture and stage the produced files
    - Run `npm run invalid:capture` (needs the network, takes seconds). Check that `data/cache/finale/` holds the beacon file with a real `capturedAt`, `source` and untouched `raw`. Done on 2026-11-18: observed origin AS12654 from 48 collector peers, ROA AS196615, `invalid_asn`
    - If the routing data shows no announcement, or the validation is not `invalid_asn`, or Node fetch times out, STOP and report. Never hand-write or edit a capture
    - Stage the file with `git add data/cache/finale/<file>`. Leave the commit to the user
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.12_

  - [x] 3.4 Write the snapshot validation test over real captures (required, test f)
    - **Property 6: Snapshot validation and the bundled captures**
    - File: `src/floors/finale/__tests__/snapshot.pbt.test.ts`. Mutations use real parts only (the Valid or NotFound RIPEstat fixture as `rpki`, the real looking-glass response with the peers removed or their origin replaced by another real ASN of the capture, removed fields, a changed provenance). Every file in `data/cache/finale/` must pass, keep its own `capturedAt`, have `beacon === true`, and have an observed origin equal to the validation ASN. `invalid_length` is not required to exist
    - **Validates: Requirements 5.2, 5.3, 5.6, 5.7, 5.8, 5.9, 5.12**

  - [x] 3.5 Add the single-source scan to the Candidate_Rules test (required, test c)
    - **Property 3: Candidate extraction**
    - File: `src/floors/finale/__tests__/candidateRules.pbt.test.ts` (extends task 2.10). Reads `scripts/capture-invalid.ts` as text (no execution, so no network and no `tsx` in the test) and checks: it contains no copy of the dedupe key or the routable check (no `isGloballyRoutable` function body, no `BlockList`, no `${asn}|${prefix}` key construction, no `new Set` of seen keys, no queue class of its own); it contains no RIS Live code (no `WebSocket`, no `ris_subscribe`); it calls `setDefaultAutoSelectFamilyAttemptTimeout`
    - **Validates: Requirements 5.1, 5.5, 4.5**

  - [x] 3.6 Write the beacon label test (required, test m, pure part)
    - **Property 26: The beacon label is shown whenever the beacon snapshot is used**
    - File: `src/floors/finale/__tests__/beacon.pbt.test.ts`. Uses the real bundled capture through `loadPossessionSnapshots` and the real Valid/Invalid fixtures for a live-style Possession (`beacon: false`). Checks `grimoirePages(p).beaconNote` and `beaconDoctorLine(p)` as in the design, the Token_Guard fallback of the beacon Doctor line, and that both are null for a non-beacon Possession
    - **Validates: Requirements 5.13, 8.20, 14.11**

- [x] 4. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

- [x] 5. Engine and UI seams
  - [x] 5.1 Add the hold tracker and the hold events
    - `src/engine/hold.ts`: `HoldTracker` (`step(HoldInput)`, `heldSeconds`, `progress`, `active`, `reset`, delta clamped to `CONFIG.player.maxDelta`, resets on release, look away or lock loss, one `complete` per press), `validHoldSeconds` (finite, above 0, at most 10)
    - `src/engine/registry.ts`: `Interactable.holdSeconds?`. `src/floors/types.ts`: `PropSpec.holdSeconds?`, copied by `BlockBuilder.block`
    - `src/engine/events.ts`: events `hold-start`, `hold-progress`, `hold-cancel`, `hold-complete`, with the listener table built from a key list
    - `src/engine/interaction.ts`: `update(dt = 0)`, an Interactable with valid `holdSeconds` arms the tracker and never emits `interact`; others behave as before. `src/engine/engine.ts`: `interactionUpdate` receives the clamped `dt`. Update the existing engine tests that call these seams so they pass unchanged in behaviour
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [ ]* 5.2 Write the hold tracker tests
    - **Property 14: Hold tracker**
    - File: `src/engine/__tests__/hold.pbt.test.ts`, plus example tests for the interaction events (`hold-start` once, `hold-cancel` once, `hold-complete` once, no `interact` for a hold Interactable)
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.6, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6**

  - [x] 5.3 Extend the LightingRig with moods
    - `src/engine/lightingRig.ts`: `Mood`, `setMood(mood, transitionSeconds = 0)` (colour tint only, no intensity change, `setMood(m, 0)` applies in the same call, linear blend that finishes exactly after `transitionSeconds`), `fadeLights(level, seconds)` applied after the flicker factor, `setFlashMode('strobe' | 'pulse')`, `moodBlend`, and the pure exported `moodThrob(tick, mode)`. Update `lightingRig.test.ts` where the rig shape changed
    - _Requirements: 6.1, 6.4, 6.6, 10.1, 15.3, 15.4, 16.7, 16.8_

  - [ ]* 5.4 Write the mood and flash tests
    - **Property 23: Flash budget** (the `moodThrob` part)
    - File: `src/engine/__tests__/lightingRig.mood.test.ts`. Also the blend reaching its target exactly at the transition time
    - **Validates: Requirements 6.6, 10.7, 15.3, 15.4, 16.8**

  - [x] 5.5 Add pause, resume, unmount and input control
    - `src/engine/engine.ts`: `pause()`, `resume()` (no jump in elapsed time), `unmountFloor()`. `src/engine/sceneManager.ts`: `unmountCurrent()`. `src/engine/controller.ts`: `unlock()`. `src/engine/hudView.ts`: `setHidden(hidden)`. Check that `setEnabled(false)` already ignores movement, look and interaction input, and fix it if not
    - _Requirements: 8.3, 8.7, 16.9, 16.10, 16.11_

  - [x] 5.6 Add the navigation actions to the screen state, flow and game host
    - `src/ui/screenState.ts`: action `return-to-title` (from `game` to `title`), `open-possessed` also accepted from `game`, same object returned from any other state, both ignored while busy or `settingsOpen`
    - `src/ui/flow.ts`: `Ports.game.returnToTitle()`, `AppFlow.returnToTitle()` and `openPossessedFromGame()` (smear cover, port, show screen, smear reveal, `busy` cleared in `finally`)
    - `src/ui/gameHost.ts`: `returnToTitle()` (`pause`, `unmountFloor`, `setEnabled(true)`, `unlock`, parked), and `start()` resumes and re-enters the Prologue when parked. `src/ui/app.ts`: pass the new port with a minimal implementation that calls the host
    - Update the existing `screenState.pbt.test.ts`, `ui.examples.test.ts`, `flow.test.ts` and `gameHost.test.ts` for the new action, port and method
    - _Requirements: 12.8, 12.9, 12.10, 16.10, 16.12_

  - [ ]* 5.7 Write the screen state and flow tests for the new actions
    - **Property 22: Screen state actions**
    - File: `src/ui/__tests__/screenState.finale.pbt.test.ts`, plus example tests for the `returnToTitle` and `openPossessedFromGame` port order
    - **Validates: Requirements 12.8, 12.9, 12.10, 16.12**

- [x] 6. Controller logic
  - [x] 6.1 Implement the phase machine
    - `src/floors/finale/phase.ts`: `FinalePhase`, `canTransition` with the table of requirement 1.1, `PhaseMachine` (`request` returns false and changes nothing for an unlisted transition, never throws; `subscribe`), the `FinderSettled` type (`possession` with a Possession, or `fallback-unavailable`) and the pure `calmExit(phase, settled, elapsedMs, minMs)` of design 3.3: `null` when the phase is not `calm` or `settled` is null, `null` while `elapsedMs < minMs` (a settled result is held), otherwise `possession` or `unavailable` from `settled.kind`. No timer, no `calmSeconds` and no `max(...)` appear in this file; the minimum is passed in (`calm.minSeconds * 1000`, or 0 for `restartSearch`)
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 4.11, 4.17, 17.6_

  - [ ]* 6.2 Write the phase machine test
    - **Property 13: Phase transitions**
    - File: `src/floors/finale/__tests__/phase.pbt.test.ts`. Also covers `calmExit` for every phase: nothing before `minMs` for any settled result, the right exit at or after `minMs`, and no exit when `settled` is null or the phase is not `calm`
    - **Validates: Requirements 1.1, 1.2, 1.4, 1.5, 17.6**

  - [x] 6.3 Implement the session, rank and Autopsy report
    - `src/floors/finale/session.ts`: `FinaleSession`, `createFinaleSession` (`reset()` keeps `lastBundledCause`)
    - `src/floors/finale/rank.ts`: `Rank`, `rankFor` (null for the Judge Tour, highest matching rank, `Intern` otherwise)
    - `src/floors/finale/autopsy.ts`: `AutopsyReport`, `buildAutopsyReport({ session, nowMs, judgeTour })` with `rows` equal to `ledger.entries()` mapped with `toDataMode`, the Finale mistakes row, `null` rows for the other floors, the bundled possession note
    - _Requirements: 1.7, 1.8, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 13.5_

  - [ ]* 6.4 Write the rank and run time tests
    - **Property 20: Rank and time format**
    - File: `src/floors/finale/__tests__/rank.pbt.test.ts`
    - **Validates: Requirements 12.2, 12.4, 12.5**

  - [x] 6.5 Write the Autopsy list test (required, test j)
    - **Property 10: The Autopsy list equals the ledger**
    - File: `src/floors/finale/__tests__/autopsy.ledger.pbt.test.ts`. Ledger additions come from real provenance records; includes rejected entries and the empty ledger
    - **Validates: Requirements 12.3, 12.6, 12.7**

  - [x] 6.6 Implement the ticker, the dawn timeline and the tour script data
    - `src/floors/finale/ticker.ts`: `TickerBuffer` (capacity from config, items only from real pulses, first announced prefix or first withdrawn prefix, nothing for a pulse with neither)
    - `src/floors/finale/dawn.ts`: `DAWN_CUES`, `DawnView`, `dawnState(elapsed, scale, reducedMotion)` (letters one per `letterSeconds * scale`, all lit at the second cue and no camera rise under reduced motion, ticker shown only with items)
    - `src/floors/finale/tourScript.ts`: `TOUR_SCRIPT` and `TourRunner` (calls the same controller methods as a player, steps a `HoldTracker`, `cancel()` stops every pending event)
    - _Requirements: 11.3, 11.4, 11.5, 11.6, 11.10, 11.11, 13.2, 13.3, 13.4, 13.8_

  - [ ]* 6.7 Write the dawn and tour tests
    - **Property 24: Dawn timeline**
    - **Property 23: Flash budget** (the `dawnState` part)
    - Files: `src/floors/finale/__tests__/dawn.pbt.test.ts` and `src/floors/finale/__tests__/tourRunner.test.ts` (fake clock, event times within 100 ms, `cancel` stops everything)
    - **Validates: Requirements 11.3, 11.4, 11.6, 11.10, 11.11, 13.2, 13.8**

  - [x] 6.8 Implement the ports and the FinaleController
    - `src/floors/finale/deps.ts`: `FinaleDeps`, `RpkiPort`, `FinaleVisualsPort`, `FinaleUiPort`, `FinaleHudView`, `GrimoireView`, `DawnHandle`, `BadEndingHandle`, `FlashMode`
    - `src/floors/finale/controller.ts`: `FinaleController` as in design section 3.12: tick-driven (`tick(nowMs)`), one `readPulse` per tick and never after `autopsy`, rate sampling at 1 Hz, finder offer and tick, ledger updates. `mount()` creates and starts the stream and starts the finder immediately, loads the bundled snapshots in parallel, and starts the `CalmLineScheduler` (task 2.14), whose due lines are shown from `tick` while the phase is `calm`. There is no calm timer other than the `calmExit` rule on the injected clock (design 3.3, F26). The finder's `onSettled` only records `settled`: `accepted` builds the Possession and keeps it as `heldPossession` with nothing visible (no HUD, no ledger entry, no subtitle, no mood change); `gave-up` sets `settled` from `chooseSnapshot` (a snapshot Possession, or `fallback-unavailable` when none is valid), and a give-up while the snapshot load is pending is kept as `pendingGiveUp` and completed on the frame the load resolves. `advanceTimeline` evaluates `calmExit(phase, settled, now - mountMs, calm.minSeconds * 1000)` once per tick after `finder.tick`, so the possession starts (or `unavailable` is entered) on the first tick where settled and elapsed is at least 8 s: exactly 8 s for a result that settled earlier, the settle frame for a result at or after 8 s, the 30 s deadline tick when nothing is confirmed. An accepted result for which `buildPossession` returns null is treated as not accepted. `startPossession` cancels the calm lines, clears a calm line still on screen, adds the ledger entries and shows the possession line. For a bundled Possession it also shows the recorded-capture line, and, when `possession.beacon` is true, the `beaconDoctorLine` (design F28, requirement 5.13); the Grimoire view receives `beaconNote` from `grimoirePages`. The `buildPossession` call for a snapshot passes `beacon: snapshot.beacon`. A retry (kept Possession) skips the calm and the minimum and starts the possession on the first tick after the remount. `restartSearch()` starts a new finder window and a new snapshot load from `unavailable`, starts no `CalmLineScheduler` and passes `minMs = 0` to `calmExit`. Then `startPossession`, `openGrimoire`, `closeGrimoire`, `chooseCause`, `onHold` and `completeTry` (correct, wrong with strap and hint, bad ending after the third Mistake recorded once), the exorcism drain to `ending`, the dawn, `skipEnding`, `reachAutopsy` (`completeGame` exactly once), `retry` (only from `bad-ending`, keeps Possession, Mistakes and run time), `restartSearch`, `dispose`. The Judge Tour hooks are added in task 9.1. Every async continuation checks `disposed`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 2.1, 2.2, 2.5, 2.10, 2.11, 3.5, 3.6, 3.8, 3.9, 4.11, 4.13, 4.15, 4.16, 4.17, 14.10, 5.9, 5.10, 5.11, 6.1, 6.2, 6.3, 6.7, 6.9, 7.2, 7.3, 8.1, 8.2, 8.3, 8.7, 8.17, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 10.1, 10.3, 10.4, 10.5, 10.6, 10.8, 11.1, 11.2, 11.3, 11.4, 11.7, 11.8, 12.1, 14.1, 14.6, 14.7, 15.8, 15.9, 17.3, 17.4, 17.5, 17.6, 17.7_

  - [ ]* 6.9 Write the controller flow tests
    - **Property 18: Wrong tries and straps**
    - **Property 19: Retry keeps the Possession and accumulates**
    - File: `src/floors/finale/__tests__/controller.tries.test.ts`. Fake visuals, fake UI, fake clock, fake stream; real captures as the Possession. Include: the finder is started at mount while the phase is `calm`; a Possession confirmed before 8 s is held and leaves no HUD, ledger entry, subtitle or mood change until 8 s; the possession starts at the later of 8 s and the settle; calm lines are dropped when the possession starts; `unavailable` and TRY AGAIN (no minimum); a retry starts the possession on the first frame with no search and no calm lines; disposal during a search; `retry` ignored outside `bad-ending`
    - **Validates: Requirements 1.3, 1.4, 1.5, 1.6, 1.8, 1.10, 4.11, 4.16, 4.17, 5.10, 5.11, 9.7, 9.9, 9.11, 10.5, 10.8, 14.10**

  - [ ]* 6.10 Write the pulse pipeline test
    - **Property 15: One pulse reader, at most four pulses per second**
    - File: `src/floors/finale/__tests__/pulse.test.ts`. A fake stream that obeys `PULSE_INTERVAL_MS`; includes a `null` pulse and a closed stream. Also asserts the literal 4 pulses per second
    - **Validates: Requirements 2.1, 2.2, 2.5, 2.10**

  - [x] 6.11 Write the possession start time test (required, test d, controller part)
    - **Property 4: Finder rate limit, deadline and possession start time**
    - File: `src/floors/finale/__tests__/finder.start.pbt.test.ts`. Drives the `FinaleController` with an injected clock, fake `RpkiPort`, fake stream and fake visuals and UI, with real fixture and capture data. Proves the possession start time `s` from mount (tolerance 0 ms) in four injected-clock cases: (1) a live Invalid confirmed at any `t < 8 s` is held and `s` is exactly 8 s (nothing visible before `s`); (2) confirmed at any `t >= 8 s` and before the deadline: `s` is the confirmation frame; (3) never confirmed: `s` is exactly 30 s (`start + 30 000 ms`) with the bundled snapshot; (4) early give-up before 8 s (5 consecutive failures, or a stream not `live` within 5 s): `s` is exactly 8 s with the bundled snapshot. In every case `s` is the later of 8 s and the settle moment, no timer other than the injected clock is used, `FINALE_CONFIG.calm.minSeconds` is the literal 8, the finder deadline is the literal 30, `FINALE_CONFIG` has no `calmSeconds` key, and the Calm_Phase is never shorter than 8 s or longer than 30 s. Separate examples: a retry and the Judge Tour start without the minimum, and `restartSearch()` starts on the settle frame
    - **Validates: Requirements 1.3, 1.4, 1.5, 1.8, 4.11, 4.16, 4.17, 13.1, 18.6**

  - [x] 6.12 Write the beacon label controller test (required, test m, controller part)
    - **Property 26: The beacon label is shown whenever the beacon snapshot is used**
    - File: `src/floors/finale/__tests__/beacon.controller.test.ts`. Drives the `FinaleController` with fake ports and the real bundled capture. When the possession starts from the snapshot (finder gave up, a retry, and the Judge Tour), the fake UI receives the `possession.beacon` Doctor line (`beaconDoctorLine`) after the possession line and the recorded-capture line, and the Grimoire view carries `beaconNote`. With a live Possession it receives neither. The controller must call `beaconDoctorLine` and pass `grimoirePages(...).beaconNote` on (task 6.8)
    - **Validates: Requirements 5.13, 8.20, 14.11**

- [x] 7. Floor presentation
  - [x] 7.1 Update the layout and the prompts
    - `src/engine/strings.ts`: `PROMPTS.grimoireLocked` ("The book will not open yet") and `PROMPTS.leverLocked` ("Choose why the route is cursed first")
    - `src/floors/finale/layout.ts`: new props `strap-1`, `strap-2`, `strap-3`, `monster-eye-l`, `monster-eye-r`, `crt-screen`; `grimoire` and `exorcism-lever` get `locked: true`, their locked prompts, and the lever gets `holdSeconds: FINALE_CONFIG.lever.holdSeconds`
    - Update `finale.layout.test.ts` and `layouts.test.ts` for the new props and prompts (existing tests, not new ones)
    - _Requirements: 8.1, 9.1, 16.1, 16.14, 16.15_

  - [x] 7.2 Implement the glow math and the CRT trace
    - `src/floors/finale/glow.ts`: `GlowState`, `targetGlow`, `glowStep` (rise or fall at least `ceil(minTransitionSeconds * fps)` ticks, direction change only after `minDwellTicks`), `chestScale` (within `1 ± amplitude`, 1 under reduced motion, resting `chestPulse` after `idleSeconds`)
    - `src/floors/finale/trace.ts`: `renderTrace(out, w, h, tick, mode, pulseTicks, pulseCount)` with seeded noise from `hash32`, no allocation, bytes inside the buffer
    - _Requirements: 2.3, 2.4, 2.6, 2.7, 2.8, 2.9, 6.5, 17.2_

  - [ ]* 7.3 Write the glow and trace tests
    - **Property 16: Glow limiter**
    - **Property 17: Trace determinism and bounds**
    - Files: `src/floors/finale/__tests__/glow.pbt.test.ts` and `src/floors/finale/__tests__/trace.pbt.test.ts`
    - **Validates: Requirements 2.3, 2.4, 2.7, 2.8, 6.5, 15.4**

  - [x] 7.4 Implement the Three.js presentation
    - `src/floors/finale/visuals.ts`: `FinaleVisuals` implements `FinaleVisualsPort`. Shared `rack-cables` material with the emissive glow (no new material per pulse), straps with shared geometry and the stepped break (hidden at once under reduced motion), eyes, `crt-screen` with one 128 by 64 `DataTexture` (`NearestFilter`, redrawn only when the stop-motion tick changes), chest scale, `setPossessed`, `drainToCalm`, `lightsOut`, `setGlowTint`, `setBreathing`. All materials through `createClayMaterial()`, all resources through the floor scope
    - _Requirements: 2.3, 2.4, 2.6, 2.8, 2.9, 6.1, 6.4, 6.5, 6.6, 9.7, 10.1, 11.2, 16.14, 16.16, 16.17, 17.1_

  - [x] 7.5 Integrate `createFinale(deps)` and replace the lever stub
    - `src/floors/finale/index.ts`: `createFinale(deps?)`. Without deps: no controller, no stream, no timer, and the greybox lever stub stays. With deps: create `FinaleVisuals` and `FinaleController`, register `interact` for `grimoire`, `hold-*` for `exorcism-lever`, and an Escape listener through the scope; `update()` calls `controller.tick(deps.now())`; `dispose()` calls `controller.dispose()` first. Pass `ctx.completeGame` into the controller
    - Rewrite `finale.lever.test.ts` for the new lever (the inert mount still works, plus a `hold-complete` case), and update `floors.budget.test.ts` for the CRT texture (at most 3 textures in total)
    - _Requirements: 1.3, 1.6, 8.2, 9.2, 9.12, 12.1, 16.13, 16.14, 16.15_

- [x] 8. UI components and App wiring
  - [x] 8.1 Implement the focus trap, the announcer and the HUD
    - `src/ui/finale/focusTrap.ts`: `trapTab(e, container, doc)`. `src/ui/finale/announcer.ts`: hidden `aria-live="polite"` region, no second announcement for the same phase. `src/ui/finale/finaleHud.ts`: Stream_Badge (`DataModeBadge` fed by `streamBadgeState`), the RPKI STATE alert with icon and text, the result text, strap icons, the hold bar with `Math.floor` percent written only when the integer changes, and the SKIP button. Diffed writes
    - _Requirements: 3.7, 3.8, 3.9, 3.10, 3.11, 6.2, 6.3, 6.9, 9.5, 15.1, 15.5, 15.6, 15.8, 15.9_

  - [x] 8.2 Implement the Grimoire overlay
    - `src/ui/finale/grimoire.ts`: `role="dialog"`, `aria-modal="true"`, focus in on open and returned on close, `trapTab`, Escape and CLOSE, ROA page and announcement page with provenance badges and tooltips, `ROA not reported`, `and N more`, `cause not reported`, the footer, the beacon note (`beaconNote`, only when set), two seal `<button>`s with `aria-pressed`, the correct-answer highlight (outline, label and icon) when the view asks for it, display font for titles and body font for numbers
    - _Requirements: 8.1, 8.3, 8.4, 8.5, 8.6, 8.8, 8.9, 8.11, 8.12, 8.13, 8.15, 8.16, 8.17, 8.18, 8.19, 13.2, 14.7, 15.5, 15.6_

  - [x] 8.3 Implement the dawn ending, the bad ending and the unavailable panel
    - `src/ui/finale/dawnEnding.ts`: title-mansion backdrop, green cable strip, nine sign letters, stepped camera rise (at most 12 writes per second), ticker with badge label, SKIP shown until the Autopsy starts. `src/ui/finale/badEnding.ts`: dark layer, CSS world-map stand-in `fn-finale-map` with no strobe, TRY THE FINALE AGAIN and TITLE Plate_Buttons after `showButtons()`. `src/ui/finale/unavailablePanel.ts`: the unavailable text, TRY AGAIN and TITLE, focus trap, no Escape close
    - _Requirements: 5.10, 10.1, 10.2, 10.3, 10.4, 10.7, 11.3, 11.4, 11.5, 11.6, 11.8, 11.9, 11.10, 11.11, 15.5, 15.6_

  - [x] 8.4 Implement the Autopsy screen
    - `src/ui/finale/autopsyScreen.ts`: clay clipboard layout with Time, the four Mistakes rows (three show `not recorded yet`), Rank or `Judge Tour, not ranked`, the possession note, "Tonight's real data" table (source, icon with LIVE, CACHED or GHOST text, `capturedAt` in UTC), the empty-ledger line, exactly two Plate_Buttons (CHECK YOUR OWN NETWORK, TITLE), no SHARE, focus on CHECK YOUR OWN NETWORK within 100 ms
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.11, 12.12, 13.5, 15.5, 15.6_

  - [x] 8.5 Implement the FinaleUi port
    - `src/ui/finale/finaleUi.ts`: `FinaleUi` implements `FinaleUiPort` over the components above. Resolves the overlay element lazily so a floor mounted without an overlay simply has no HUD. `dispose()` removes every node and listener it added
    - _Requirements: 1.6, 8.3, 8.7, 15.8, 17.7_

  - [x] 8.6 Add the Finale CSS
    - `src/ui/style.css`: `fn-finale-*` classes for the HUD, Grimoire, dawn, bad ending, unavailable panel and Autopsy; contrast of at least 7:1 for text on its plate; focus rings; reduced-motion rules; no animation that changes brightness more than 3 times per second
    - _Requirements: 8.19, 10.2, 10.7, 11.10, 15.1, 15.4, 15.5, 15.7_

  - [x] 8.7 Wire the Finale into the App
    - `src/ui/finaleDeps.ts`: `buildFinaleDeps` as in design section 3.16 (`now`, `createStream`, `rpki`, `bundled`, subtitles through `App.subtitles`, `flashMode`, `judgeTour`, `ui`, engine input control and `remountFinale`, navigation)
    - `src/ui/app.ts`: one `FinaleSession`, override `floors.finale` with `createFinale(deps)` unless the options already give one, reset the session in the `returnToTitle` port, wire `flow.returnToTitle` and `flow.openPossessedFromGame` from the Autopsy buttons
    - _Requirements: 1.8, 12.8, 12.9, 14.1, 16.13_

  - [ ]* 8.8 Write the UI example tests
    - Files: `src/ui/__tests__/finaleHud.contrast.test.ts` (`contrastRatio >= 7` for HUD and Grimoire plates), `src/ui/__tests__/finaleExamples.test.ts` (the `streamBadgeState` examples, exact button labels, no SHARE label, `FinaleUi` modules import in `node` without a DOM global)
    - _Requirements: 3.8, 3.9, 12.8, 12.11, 15.7_

- [x] 9. Judge Tour integration
  - [x] 9.1 Wire the Judge Tour into the controller
    - `src/floors/finale/controller.ts`: with the tour on, there is no calm phase, no 8 s minimum, no finder and no calm lines (no `CalmLineScheduler`): start the possession from the bundled snapshot at 0 s, make no RIPEstat call, keep the RIS stream running, start the `TourRunner` at the possession start, add `beginScriptedHold` and `stepScriptedHold` using the same `HoldTracker` and the same `onHold` entry as a player, select the snapshot's cause, use `dawnScale` for the compressed dawn, `skipTour()` (cancel the runner and walk the allowed transitions to the Autopsy within one tick with the same content), `unavailable` and no script when the snapshot is missing
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

  - [x] 9.2 Add the Judge Tour parts to the UI
    - `src/ui/finale/finaleHud.ts`: SKIP visible during the tour. `src/ui/finale/grimoire.ts`: the highlight of the correct seal (outline, `Correct answer` text, icon) from `GrimoireView.highlight`. `src/ui/finale/autopsyScreen.ts`: the cached-possession statement and the "Judge Tour, not ranked" text
    - _Requirements: 13.2, 13.5, 13.7, 12.5_

  - [ ]* 9.3 Write the Judge Tour test
    - **Property 21: Judge Tour timeline**
    - File: `src/floors/finale/__tests__/tour.test.ts`. Fake clock, fake ports, the real bundled capture. Events within 100 ms of 0, 3, 8, 9 and 11 s, 0 Mistakes, no RIPEstat call, Autopsy open by 25 s, `skipTour` reaches the Autopsy within 500 ms with the same ledger rows
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.7, 13.8**

- [x] 10. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

- [x] 11. Source rules and docs
  - [x] 11.1 Extend the source rule tests (required, test l)
    - **Property 12: No Math.random**
    - File: `src/engine/__tests__/sourceRules.test.ts`. Also scan `src/floors/finale/` and `src/ui/finale/` (comments removed): no `Math.random`, no `any`, no user-visible string outside the strings modules. Fix any file that fails
    - **Validates: Requirements 17.9, 2.9**

  - [x] 11.2 Record the notes in the docs
    - `docs/PROGRESS.md`: a finale-gameplay section with what was built, the open items of the design, and the manual checks of requirement 18.7 with steps and expected results (live run with a found Possession if one appears within 30 s, run with the bundled capture, three wrong tries to the bad ending, a correct try to the exorcism, the dawn, the Autopsy, TITLE then a fresh START, the Judge Tour finishing in 25 s plus or minus 5, reduce flashing, keyboard-only Grimoire). Leave measured results blank
    - `public/assets/ASSETS.md`: add the missing clay world-map asset to "Still needed" and say that the bad ending uses the CSS stand-in `fn-finale-map` until it exists
    - _Requirements: 10.2, 18.7_

- [x] 12. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

## Notes

- The required tests are the network-accuracy and RPKI ones: Properties 1 to 12, which are requirement 18.3 (a) to (l). They have no asterisk. Every other new test is optional and carries `*`. Updates to existing tests that the code changes break are part of the implementation task and are not starred.
- The required tests are now Properties 1 to 12 and Property 26 (requirement 18.3 (a) to (m)); the beacon label test is split into 3.6 (pure) and 6.12 (controller).
- If a required test fails, the spec is not complete (requirement 18.8). An optional test failure does not block completion.
- Task 3.3 needs the network and can take minutes. If it does not find both causes, stop and ask the user. A capture is never hand-written. Staging uses `git add` on named files and the commit is left to the user.
- Required tests read only real fixtures and real captures. Property 6 needs the files from task 3.3, so that task comes first.
- Task 3.2 adds `tsx` as a devDependency (`npm install -D tsx`) and runs the capture script with `npx tsx`. If `tsx` cannot be installed or run, the implementer stops and asks the user. There is no fallback.
- Open items to review (from the design):
  - The marking step of the storyboard (tap the fake ASN or prefix) is out of scope. The seal choice is the only answer input.
  - The Judge Tour uses the bundled capture, makes no RIPEstat call and still runs the RIS stream. It has no calm phase, 8 s minimum, finder or calm lines.
  - The tour compresses the dawn by half. The full Doctor lines show only in a normal run.
  - A retry keeps the Possession, the Mistakes and the run time, and skips the search, the calm lines and the 8 s minimum. `restartSearch()` also has no minimum.
  - The success HUD says `ROUTE REJECTED BY ROV` and states the announcement is still Invalid (Cursed), instead of the storyboard text.
  - The calm line says the rate is what the RIPE rrc00 collector sees. The explanation comes first (calm 0 s). The rate line comes when the meter first has a number (about 5 s at the earliest), or the recorded-sample variant at 5 s when the stream is not live. Both calm lines fall inside the 8 s minimum, so an early result does not cut them.
  - A live Possession is rare. About 15 to 20 RIPEstat checks fit in 30 s, so the bundled capture is the expected path.
  - The capture script runs for minutes and needs the network. If it cannot find both causes, the implementer asks the user and never hand-writes a capture.
  - The bad ending uses a CSS world-map stand-in (`fn-finale-map`) until a clay map asset exists.
  - Minimum calm: the possession starts at the later of 8 s after mount (`calm.minSeconds`) and the finder settling, at most 30 s. A live Invalid confirmed before 8 s is held (nothing visible) until 8 s, and an early give-up waits until 8 s, so the BGP explanation line always plays in full.
  - Requirement 7.8 is met by the Grimoire footer and the sentence after the exorcism line, because the verbatim lines do not say it (please confirm).
  - When no ROA has the wanted verdict, the Grimoire shows the first real ROA of the list.
  - `BundledLoader.find` returns only the newest file per name, so an invalid newest file is skipped without trying older ones.
  - New seams beyond the requirement list: `LightingRig.fadeLights` and `setFlashMode`, `HudView.setHidden`, `SceneManager.unmountCurrent`, `Interaction.update(dt)`, the `BadgeState` `detail` field, barrel exports, and the `PROMPTS` additions.
  - No sound and no SHARE button. Rank thresholds are placeholders for a play test.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "5.1", "5.3"] },
    { "id": 2, "tasks": ["1.3", "1.4", "2.2", "2.4", "2.6", "2.9", "3.1", "5.2", "5.4", "5.5", "6.1"] },
    { "id": 3, "tasks": ["2.3", "2.5", "2.7", "2.8", "2.10", "2.11", "2.14", "3.2", "5.6", "6.2", "6.3", "6.6"] },
    { "id": 4, "tasks": ["2.12", "2.13", "2.15", "3.3", "3.5", "5.7", "6.4", "6.5", "6.7"] },
    { "id": 5, "tasks": ["3.4", "6.8", "7.1", "7.2"] },
    { "id": 6, "tasks": ["6.9", "6.10", "6.11", "7.3", "7.4", "8.1"] },
    { "id": 7, "tasks": ["7.5", "8.2", "8.3", "8.4"] },
    { "id": 8, "tasks": ["8.5", "9.1", "9.2"] },
    { "id": 9, "tasks": ["8.6", "8.7", "8.8", "9.3"] },
    { "id": 10, "tasks": ["11.1", "11.2"] }
  ]
}
```
