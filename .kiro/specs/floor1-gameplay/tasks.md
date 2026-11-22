# Implementation Plan: Floor 1 Gameplay (Routing Labyrinth)

## Overview

Language: TypeScript (existing codebase, `vitest` and `fast-check`). Floor 1 follows the Prologue and Finale pattern: `createFloor1()` stays inert, `createFloor1(deps)` activates a pure `Floor1Controller` plus `Floor1Visuals`, and `src/ui/app.ts` registers the deps version. The order is: verify the Globalping location syntax, build the pure layer (config, phase, corridor model, Doctor strings), capture the real snapshots, build the controller, build the visuals and UI, add the Judge Tour, then wire everything.

Only the RTT-to-lantern mapping test (5.2) and the "no hop dropped" test (5.3) are required. All other test tasks are optional (`*`). No task contains a commit step.

## Tasks

- [x] 1. Verify the Globalping location syntax
  - [x] 1.1 Verify `locations[].magic` and the `SG` value against the official docs
    - Fetch `https://globalping.io/docs/api.globalping.io` (POST `/v1/measurements`) with the web fetch tool and confirm that `locations[].magic` is a string field
    - Confirm how a two-letter value such as `SG` is parsed (country Singapore or another keyword) and that `limit` is global for a single location
    - If the page cannot be read as text, use the `jsdelivr/globalping` repository docs, or run one live request and read `create.body.probesCount` and each result's `probe.country` and `probe.network`
    - Record the finding and the source URL in `docs/AGENT_CATCHES.md`
    - If `SG` is wrong, the only code change is the `magic` constant in `src/floors/floor1/config.ts` (task 2.1), which must be set before task 4.2
    - _Requirements: 1.1, 1.5, 3.3_

- [x] 2. Config, query and phase machine
  - [x] 2.1 Create `config.ts` and `phase.ts`
    - `src/floors/floor1/config.ts`: `TARGETS`, `Target`, `DEFAULT_TARGET`, `TRACEROUTE_QUERY(target)` returning `{ target, locations: [{ magic }], limit: 3 }`, the 50 ms and 150 ms thresholds, `hopCard.showDistance`, `doctor.nearDistance` and `tour.seconds`, `tour.loadingTimeoutSeconds` and all tour pauses
    - Use the `magic` value confirmed in task 1.1
    - `src/floors/floor1/phase.ts`: `Floor1Phase`, `PhaseRequest`, and `nextPhase(phase, request)` returning `null` for a rejected request
    - _Requirements: 1.5, 2.1, 2.2, 3.9_

  - [ ]* 2.2 Write property test for the phase machine
    - **Property 1: Phase machine accepts only listed transitions**
    - **Validates: Requirements 2.1, 2.2, 6.8, 6.9**

- [x] 3. Prologue prefetch
  - [x] 3.1 Add the `floor1Prefetch` dep to the Prologue
    - Add `floor1Prefetch(): void` to `src/floors/prologue/deps.ts` and call it once per mount in `src/floors/prologue/index.ts`
    - `createPrologue()` without deps makes no prefetch call
    - The real wiring (`prefetchTraceroute(TRACEROUTE_QUERY(DEFAULT_TARGET))`) is added in task 11.1
    - _Requirements: 1.1, 1.2, 1.3, 1.6_

  - [ ]* 3.2 Write unit tests for the Prologue prefetch
    - Fake port: one call per mount, one more call after a remount, no call without deps
    - _Requirements: 1.1, 1.2, 1.3_

- [x] 4. Real traceroute snapshots
  - [x] 4.1 Add the capture script
    - Create `scripts/capture-traceroute-snapshots.ts` in the style of `scripts/capture-invalid.ts`
    - For each Target: build the body from `TRACEROUTE_QUERY`, call the adapter's `fetchTracerouteLive`, validate with `parseTraceroute` (target equals the requested Target, status `finished`, at least 1 finished probe with 1 hop)
    - Write `data/cache/globalping/<stamp>__globalping-traceroute-<target-dashed>.json` with `name`, `source`, `capturedAt` (ISO 8601 UTC), `provenance: 'CACHED_SNAPSHOT'` and the untouched `raw`
    - Write nothing for a Target that fails a check, print the reason and exit 1
    - Add `traceroute:capture` to `package.json` (`npx tsx scripts/capture-traceroute-snapshots.ts`)
    - _Requirements: 7.7, 7.10_

  - [x] 4.2 Capture the three snapshots by running the script
    - Run `npm run traceroute:capture` once, after tasks 1.1 and 2.1, so the query is final
    - Produces real files for `1.1.1.1`, `8.8.8.8` and `9.9.9.9` under `data/cache/globalping/`
    - Do not hand-write or edit the files. If a capture fails, record the gap in `docs/PROGRESS.md` (the fallback rule in task 8.3 applies)
    - _Requirements: 7.5, 7.6, 7.7_

  - [ ]* 4.3 Write the data test for the captured snapshot files
    - `src/floors/floor1/__tests__/snapshots.test.ts`: every bundled traceroute file passes `parseSnapshotFile`, has `provenance` `CACHED_SNAPSHOT`, an ISO 8601 UTC `capturedAt`, a non-empty `source`, `parseTraceroute(raw)` succeeds, and `raw.target` equals the Target in its name
    - **Property 11: Snapshot files are well formed and match their Target**
    - **Validates: Requirements 7.7**

- [x] 5. Corridor model (pure)
  - [x] 5.1 Implement `corridorModel.ts`
    - `buildCorridorModels(measurement)`: one model per `finished` probe with at least 1 hop, in `results` order, at most 3, letters a, b, c
    - `lanternState(hop)`, `asnText(hop)` (`AS13335`, `AS1/AS2`, `private`, `unresolved`), `hopCard(hop)` (hop index, address or "no reply", RTT with one decimal and "ms" or "SILENT", state text), `archwayLabel(probe, hopCount)` (city, or country when city is empty), `finalRttMs`, `rankCorridors`, `score(models, chosen)`
    - The probe ASN appears only in the archway label, never on a hop card
    - No `Math.random()`, no invented hop data
    - _Requirements: 4.1, 4.2, 4.5, 4.6, 4.8, 5.3, 5.4, 5.5, 5.6, 5.7, 5.15, 5.16, 6.4, 6.5, 6.6, 7.10_

  - [x] 5.2 Write the RTT-to-lantern mapping test (required)
    - `src/floors/floor1/__tests__/lanternState.test.ts` with `fast-check`, at least 100 runs
    - `steady` for any RTT under 50 ms; `flicker` for 50, 100 and 150 ms and for any RTT in 50 to 150; `strobe` for any RTT over 150 ms; `dark` for any hop with `timedOut` true
    - **Property 2: Lantern state mapping**
    - **Validates: Requirements 5.7, 11.1**

  - [x] 5.3 Write the "no hop dropped" test (required)
    - `src/floors/floor1/__tests__/corridorHops.test.ts`, runs in `node` with no DOM and no WebGL
    - Build the models from `src/adapters/__fixtures__/globalping-traceroute-3probes.json` and assert, for every model, that the number of Hop_Cards and the number of lantern positions equals the number of hops of its probe result, in hop order
    - Add a `fast-check` generated measurement (0 to 20 hops, 0 to 3 probes) including a probe with more hops than the greybox 8 lanterns per corridor
    - Assert at most 3 models, in `results` order, only finished probes with at least 1 hop
    - **Property 3: One corridor per finished probe and one lantern and card per hop**
    - **Validates: Requirements 4.1, 4.2, 5.1, 5.2, 5.3, 11.2, 11.3**

  - [ ]* 5.4 Write property test for hop card content
    - **Property 4: Hop card shows only real hop data**
    - **Validates: Requirements 4.8, 5.4, 5.5, 5.6, 5.16**

  - [ ]* 5.5 Write property test for the archway label
    - **Property 5: Archway label**
    - **Validates: Requirements 4.5, 4.6**

  - [ ]* 5.6 Write property test for scoring
    - **Property 6: Score depends only on Final_RTT**
    - **Validates: Requirements 6.4, 6.5, 6.6, 6.10**

- [x] 6. Doctor lines
  - [x] 6.1 Create `strings.ts` with the Doctor lines and the Token_Guard
    - Typed constants for the 6 Doctor_Lines of requirement 8 (arrival, strobe, dark, lower-than-before, full score, pass score) plus the "destination stayed silent, no road can be judged" line of requirement 6.5 with the fallback variant for `{asnPath}`
    - `fillLine(line, tokens)`: returns the fallback variant when a token is missing and a fallback exists, `null` when no fallback exists, never an empty or literal `{token}`
    - Helper for `{asnPath}`: resolved hop ASNs in hop order, consecutive repeats removed, `AS13335` form, joined by " then "
    - Silent hop wording: a router that does not answer the probe, never "broken" or "blackout"
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.12_

  - [ ]* 6.2 Write property test for the token guard
    - **Property 10: Doctor line token guard**
    - **Validates: Requirements 8.5, 8.7, 8.8**

- [x] 7. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Floor1 controller
  - [x] 8.1 Define the ports and snapshot names
    - `src/floors/floor1/deps.ts`: `TraceroutePort`, `Floor1HudView`, `Floor1UiPort`, `Floor1VisualsPort`, `Floor1Deps`, `Floor1Result`
    - `src/floors/floor1/snapshotNames.ts`: Target to snapshot name, reusing the adapter naming rule
    - _Requirements: 2.4, 2.6, 7.6_

  - [x] 8.2 Implement the controller core: mount, target pick, request tokens, dispose
    - `src/floors/floor1/controller.ts`: `mount` starts the default Target request with `TRACEROUTE_QUERY` and phase `loading`
    - `pickTarget` returns `started`, `same` or `rejected`, rejects Targets outside the list, aborts the previous request, and each request has its own token and `AbortController`, so a late result is ignored
    - `resultReady` builds the models and moves to `hall`; a result with no model is treated as a failure
    - `enterCorridor` and `leaveCorridor` through `nextPhase`, accepting no entry while `loading` or `done`
    - `dispose` aborts, bumps the token, clears the subtitles and runs no later callback; remount starts with the default Target, no model and no score
    - _Requirements: 2.1, 2.2, 2.6, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.9, 4.7, 6.1, 6.2, 6.8, 6.9_

  - [x] 8.3 Implement provenance badge, HUD view and the fallback rule
    - Map the adapter provenance to the badge: `LIVE_STREAM` to LIVE, `CACHED_SNAPSHOT` to CACHED, `HISTORICAL_GHOST` unchanged; no badge while `loading`; keep LIVE with fewer than 3 corridors
    - Show `capturedAt` for snapshot data and the data Target next to the badge
    - Fallback rule: when `getTraceroute` for a non-default Target returns `ok: false`, request the default Target, build from it with `substituted = true`, badge CACHED, notice "No saved road to {T}. Showing 1.1.1.1.", selection returns to 1.1.1.1; the Doctor line and the door text use the data Target
    - When the Target is the default or the substitute also fails, call `ui.showUnavailable` with Try again and Back to title; never build corridors from invented data
    - When the adapter returns no result at all, build from the Bundled_Snapshot of the Target with the badge CACHED
    - _Requirements: 4.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8, 7.9, 7.10_

  - [x] 8.4 Implement the Doctor line triggers
    - Arrival line on `hall` after the first result with the corridor count in words and seconds since capture
    - First-time-per-run lines for a `strobe` lantern, a `dark` lantern, and a Hop_RTT lower than the nearest earlier hop with an RTT, using `setNearest` and `doctor.nearDistance`
    - Show every line through `App.subtitles` and `ui.announce`; a line that the Token_Guard drops is neither shown nor announced
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.8, 8.10, 8.11_

  - [x] 8.5 Implement the door, grading and mistake count
    - `reachDoor(letter)` in phase `corridor`: set `done`, compute `full` or `pass`, show the full-score line or the pass line (only when a Fastest_Corridor exists), and end the floor through the SceneManager
    - If no corridor has a Final_RTT, every corridor scores `pass` and the Doctor shows the "destination stayed silent" line instead of the pass line
    - Expose `mistakes` as 0 for every score
    - _Requirements: 6.3, 6.4, 6.5, 6.5, 6.9, 6.10, 8.5, 8.6, 8.7_

  - [ ]* 8.6 Write property test for the latest pick
    - **Property 7: Latest pick wins**
    - **Validates: Requirements 3.3, 3.4, 3.7, 3.9**

  - [ ]* 8.7 Write property test for snapshot substitution
    - **Property 8: Snapshot substitution never relabels**
    - **Validates: Requirements 7.5, 7.6, 7.9, 7.10**

  - [ ]* 8.8 Write property test for the badge mapping
    - **Property 9: Badge mapping is total and exact**
    - **Validates: Requirements 4.4, 7.1, 7.2, 7.3, 7.4**

  - [ ]* 8.9 Write unit tests for the Doctor lines and scoring flow
    - Fake ports in `node`: arrival line wording, once-per-run lines, full and pass lines, fallback line without `{asnPath}`, unavailable state
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.11, 6.3, 6.4_

- [x] 9. Visuals, lanterns, hop cards, archways and doorway
  - [x] 9.1 Add `corridorLayout` to `layout.ts`
    - `corridorLayout(hopCount, letter)` returns lantern positions with spacing `corridorLength / (hopCount + 1)`, so no hop is dropped
    - Greybox constants stay for the inert factory
    - _Requirements: 5.1, 5.2_

  - [x] 9.2 Build the lanterns in `visuals.ts`
    - `Floor1Visuals` with one lantern `InstancedMesh` sized to the total hop count, rebuilt when the Target changes, sharing geometry and materials
    - Lantern states: steady warm glow, slow flicker, red strobe with crackle, dark and cold
    - `flashMode` `pulse` replaces the strobe with a red pulse of at most 1 change per second; reduced motion shows `flicker` and `strobe` without motion
    - Animate with the Stop_Motion_Clock, use seeded `mulberry32` for visual noise only, light only the nearest lanterns
    - Read the probe results once when building; the render loop reads only the models
    - _Requirements: 5.1, 5.2, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 10.1, 10.2, 10.3, 10.4, 10.5_

  - [x] 9.3 Build the UI port: hop card, target choice, badge, loading and notices
    - `src/floors/floor1/uiPort.ts` implementing `Floor1UiPort` with the UI kit body font
    - Hop card shown within `hopCard.showDistance`, with the state as icon and text (never colour alone), readable through the Interactable prompt and the aria-live region
    - Target choice with the 3 options, `1.1.1.1` selected, keyboard operable, visible focus outline, accessible name with the Target
    - HUD badge (LIVE, CACHED, `HISTORICAL_GHOST`) with capture time and notice, loading text "Measuring the roads to {target}", unavailable state with Try again and Back to title
    - _Requirements: 3.1, 3.5, 3.8, 5.13, 5.14, 5.15, 7.1, 7.8, 7.9, 10.6_

  - [x] 9.4 Build the archways in `visuals.ts`
    - Archway_Label above each built archway (network and ASN, city or country, hop count)
    - Close each unused archway with a wall and build no lantern, sign or door for it; keep archways closed while `loading` through `openArchways`
    - Put labels and door text in one shared canvas-texture atlas, keep the added draw calls at 4 or fewer, release all textures on unmount
    - _Requirements: 3.5, 4.2, 4.3, 4.5, 4.6, 10.1, 10.4_

  - [x] 9.5 Wire the doorway end and grading
    - Confirm how the exit door and `target-zone-{letter}` end the floor in the SceneManager and keep the door locked until the phase is `corridor` for that letter
    - Show the Target as text on each built Target_Door and register no zone for unused corridors
    - Route `target-zone-{letter}` entry to `controller.reachDoor`, and the hall entry to `leaveCorridor`
    - _Requirements: 4.2, 6.1, 6.2, 6.3, 6.7, 6.8, 6.9_

- [x] 10. Judge Tour
  - [x] 10.1 Implement `tourScript.ts`
    - Timed sequence on the injected clock only: camera flight down the first Fastest_Corridor in `results` order, lighting each lantern as the camera passes, `tour.seconds` (15) from flight start to floor end, all pauses from `config.ts`
    - Ends the floor when the camera reaches the Target_Door; records no Mistake
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.7, 9.8_

  - [x] 10.2 Integrate the tour into the controller
    - `tick(nowMs)` drives the script when `judgeTour()` is on, starting when the phase becomes `hall`
    - After `tour.loadingTimeoutSeconds` in `loading`, continue with the Bundled_Snapshot and badge CACHED; if none exists, use the unavailable state and the Finale's continue path
    - Show the badge and the hop card of the lantern nearest to the camera
    - _Requirements: 9.1, 9.4, 9.6, 9.7_

  - [ ]* 10.3 Write unit tests for the Judge Tour script with a fake clock
    - Timing with 0 ms tolerance, first Fastest_Corridor on a tie, loading timeout path, no Mistake
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.7, 9.8_

- [x] 11. Wiring
  - [x] 11.1 Wire `createFloor1(deps)` and register it in the app
    - `src/floors/floor1/index.ts`: `createFloor1()` stays inert; `createFloor1(deps)` creates the controller and visuals, cancels the request and releases geometry, material, texture, listeners and timers on unmount
    - `src/ui/app.ts`: register `createFloor1(deps)` with the real Floor1_Deps when the caller supplies no `floor1` override, with the traceroute port wrapping `getTraceroute`
    - `src/ui/app.ts`: wire `floor1Prefetch` to `prefetchTraceroute(TRACEROUTE_QUERY(DEFAULT_TARGET))`
    - _Requirements: 1.1, 1.4, 1.6, 2.3, 2.4, 2.5, 2.7, 10.4_

  - [ ]* 11.2 Write tests for the inert factory and unmount
    - `createFloor1()` makes no traceroute call and builds no hop card; unmount aborts the request and no callback runs afterwards; remount starts clean
    - _Requirements: 2.3, 2.7, 2.8_

- [ ] 12. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Required tests: 5.2 (RTT-to-lantern mapping) and 5.3 ("no hop dropped"). Every other test task is optional and marked with `*`
- Task 1.1 comes first because the `magic` value feeds `config.ts`, the Prologue prefetch and the captured snapshots. Re-run task 4.2 if the value changes later
- Task 4.2 runs the capture script against the real Globalping API. Snapshot files are never hand-written
- Each task references granular requirement clauses for traceability
- No task contains a commit step

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1", "4.1", "5.1", "6.1", "9.1", "10.1"] },
    { "id": 3, "tasks": ["3.2", "4.2", "5.2", "5.3", "5.4", "5.5", "5.6", "6.2", "8.1"] },
    { "id": 4, "tasks": ["4.3", "8.2", "9.2", "9.3"] },
    { "id": 5, "tasks": ["8.3", "8.6", "9.4"] },
    { "id": 6, "tasks": ["8.4", "8.7", "8.8", "9.5"] },
    { "id": 7, "tasks": ["8.5", "8.9"] },
    { "id": 8, "tasks": ["10.2"] },
    { "id": 9, "tasks": ["10.3", "11.1"] },
    { "id": 10, "tasks": ["11.2"] }
  ]
}
```
