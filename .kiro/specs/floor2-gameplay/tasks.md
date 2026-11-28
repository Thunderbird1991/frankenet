# Implementation Plan: Floor 2 Gameplay (Seance Ward)

## Overview

TypeScript, `vitest` and `fast-check`. This plan follows the three-signal `requirements.md` and `design.md` (BGP, Active Probing, Telescope `merit-nt`; verdicts Power Cut, Broken Route, Firewall, Inconclusive). All checkboxes are reset: earlier work followed the old two-signal rules and the code must be redone. Only the rules engine tests are required. Every other test is optional (`*`).

## Tasks

- [ ] 1. IODA adapter: `merit-nt`
  - [ ] 1.1 Extend the `IodaSignalDatasource` type in `src/adapters/ioda.ts` with `merit-nt`
    - _Requirements: 1.1_
  - [ ] 1.2 Update `parseSignals` to keep `merit-nt` series with their `null` gaps
    - _Requirements: 1.2_
  - [ ] 1.3 Update `getSignals` to accept `merit-nt` and reject other values with an error listing the three accepted ones. Replace `getOutageSignalPair` with `getOutageSignalTrio` (one shared window, three series) and export it from `src/adapters/index.ts`
    - _Requirements: 1.3, 1.4, 1.5_
  - [ ]* 1.4 Write adapter tests for `merit-nt` parsing, the invalid-input message and the shared window
    - _Requirements: 1.1 to 1.5_

- [ ] 2. Rules engine rewrite
  - [ ] 2.1 Rewrite `config.ts`, `metrics.ts` call sites and `rules.ts`
    - `config.ts`: three-signal thresholds (0.50, 0.25, 0.15), no `goneBgpDrop`, `selection.datasources` with all three
    - `rules.ts`: `decideVerdict(bgp, probing, telescope, cfg)` returning `power-cut`, `broken-route`, `firewall` or `inconclusive` with the rule table of `design.md`. Missing bgp or ping-slash24 gives `inconclusive`. Missing telescope gives `inconclusive` unless Firewall matches. Pure: no clock, no network, no language model
    - Baseline (median, at least 6 points) and Sustained_Low (`k = ceil(3600 / step)` points) stay in `metrics.ts`, which already matches Requirement 2; do not change it
    - _Requirements: 2.1 to 2.6, 3.1 to 3.8_
  - [ ] 2.2 Write the rules engine tests (required)
    - `src/floors/floor2/__tests__/rules.test.ts`, `fast-check`, at least 100 runs
    - One input per verdict: Power Cut, Broken Route, Firewall, Inconclusive. Boundary cases at 0.15, 0.25 and 0.50
    - Missing bgp gives Inconclusive, missing ping-slash24 gives Inconclusive. Missing telescope gives Inconclusive for Power Cut and Broken Route inputs and Firewall for a Firewall input
    - Gap zone: `bgpDrop` and `probeDrop` over 0.50 with `telescopeDrop` between 0.25 (exclusive) and 0.50 (inclusive) gives Inconclusive
    - Property: no verdict other than Inconclusive unless the needed signals are present (all three for Power Cut and Broken Route, bgp and ping-slash24 for Firewall), and the verdict always matches the rule table
    - Made-up inputs carry "constructed" in the test name
    - **Property 1: The rules engine gives exactly the verdict of the three-signal rules**
    - **Validates: Requirements 3.1 to 3.6, 10.1, 10.2, 10.3**

- [ ] 3. Update `.kiro/steering/network-accuracy.md`
  - Rewrite rules 1 to 4 of "The Doctor's signal correlation rules" to the three-signal conditions of Requirement 3, with the baseline and hold time of Requirement 2. Remove the two-signal rules and the 90% placeholder note. Keep the rule that a verdict names a pattern, never a cause
  - _Requirements: 8.1_

- [ ] 4. Update section 7 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`
  - Name the four verdicts, the three candles, the Rogers `merit-nt` ghost and the Facebook fallback. Keep the Judge Tour line at 12 seconds
  - _Requirements: 8.2, 8.3_

- [ ] 5. Rogers `merit-nt` recapture and verdict check
  - [ ] 5.1 Add the `merit-nt` capture to `scripts/capture-outage-case.mjs`
    - Download `merit-nt` for AS812 over the same window as the existing `bgp` and `ping-slash24` files. Store `source`, `capturedAt` (ISO 8601 UTC) and the untouched raw response in `data/cache/ghosts/rogers-2022-07-08/`, and add it to `manifest.json`. Run `npm run outage:capture -- --ghost rogers-2022-07-08`. Never hand-write or edit the files
    - If IODA returns no `merit-nt` series, record the empty response in `docs/AGENT_CATCHES.md`; the ghost is then scored from bgp and ping-slash24 only (Firewall or Inconclusive)
    - _Requirements: 6.1, 6.2, 6.3_
  - [ ] 5.2 Compute the Rogers verdict and record it in `docs/AGENT_CATCHES.md`
    - Run `computeSignalMetrics` and `decideVerdict` on the three stored series. Log the verdict and the three Drop values. If the verdict is Inconclusive, the Facebook fallback carries the floor
    - _Requirements: 6.4, 6.5_

- [ ] 6. Event selection
  - [ ] 6.1 Implement `deps.ts` ports and `selection.ts`
    - `OutageCase` with three series and `unscoredLesson`. `pickCandidates`, `caseWindow` and `chooseCase`: first live Clear_Verdict (`LIVE_STREAM` or `CACHED_SNAPSHOT`), else the Rogers ghost if clear, else the Facebook lesson (unscored, no card choice), else `unavailable`. Every ghost case gets `HISTORICAL_GHOST`
    - _Requirements: 4.1 to 4.8_
  - [ ]* 6.2 Write the event selection test with fake ports and `fast-check`
    - **Property 2: Event selection picks the first clear live verdict, else Rogers, else Facebook, else unavailable**
    - **Validates: Requirements 4.1 to 4.8**

- [ ] 7. Floor2 controller
  - [ ] 7.1 Implement `controller.ts`, `phase.ts`, `strings.ts` and `doctor.ts`
    - Phases, selection with abort and request token, card choice, Mistakes, burned cards, correct-card sequence with door unlock, `unavailable` state, Facebook lesson without card choice
    - Doctor lines of `design.md`: real values only, `AS812` form, no cause claimed, a Provenance_Badge on every percent. `contradiction` names the first differing signal with its percent
    - _Requirements: 4.7, 4.8, 5.3 to 5.8, 7.1 to 7.6_
  - [ ] 7.2 Wire `src/ui/floor2Deps.ts`, `src/ui/floor2/floor2Ui.ts` (HUD badge, card overlay with focus trap) and register `createFloor2(deps)` in `src/ui/app.ts`
    - _Requirements: 5.3 to 5.7_
  - [ ]* 7.3 Write controller example tests with fake ports
    - **Validates: Requirements 5.4 to 5.6**

- [ ] 8. Visuals
  - [ ] 8.1 Implement `visuals.ts` and `createFloor2(deps)` in `index.ts`
    - Three flames (flame height = Sustained_Low share of own Baseline), Map_Plane label with entity and start time, planchette slide, region glow, relight and door unlock. Reuse geometry and materials, dispose through the floor scope, no `Math.random()` for telemetry. `createFloor2()` without deps stays the greybox
    - _Requirements: 5.1, 5.2, 5.4, 5.7_

- [ ] 9. Judge Tour
  - [ ] 9.1 Implement `tourScript.ts` and the controller tick
    - Slide, place the correct card and unlock the door in about 12 seconds, with the badge on the label and candles. No network: Rogers ghost if clear, else the Facebook lesson in the same 12 seconds
    - _Requirements: 9.1 to 9.3_
  - [ ]* 9.2 Write the tour test with a fake clock
    - **Validates: Requirements 9.1 to 9.3**

- [ ] 10. Final checkpoint
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked `*` are optional. Only task 2.2 is a required test
- Delegate `rules.ts` and the Doctor text to `network-accuracy-reviewer`, and `visuals.ts` to `threejs-perf-auditor`, before the final checkpoint

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "3", "4"] },
    { "id": 1, "tasks": ["1.2", "2.1"] },
    { "id": 2, "tasks": ["1.3", "2.2"] },
    { "id": 3, "tasks": ["1.4", "5.1"] },
    { "id": 4, "tasks": ["5.2"] },
    { "id": 5, "tasks": ["6.1"] },
    { "id": 6, "tasks": ["6.2", "7.1"] },
    { "id": 7, "tasks": ["7.2", "8.1"] },
    { "id": 8, "tasks": ["7.3", "9.1"] },
    { "id": 9, "tasks": ["9.2"] },
    { "id": 10, "tasks": ["10"] }
  ]
}
```
