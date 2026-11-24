# Implementation Plan: Floor 2 Gameplay (Seance Ward)

## Overview

Language: TypeScript (existing codebase, `vitest` and `fast-check`). Floor 2 follows the Floor 1 and Finale pattern: `createFloor2()` stays inert, `createFloor2(deps)` activates a pure `Floor2Controller` plus `Floor2Visuals`, and `src/ui/app.ts` registers the deps version. The order is: verify the live path, build the pure layer (config, metrics, rules, selection, Doctor strings), capture the real ghost, build the controller, build the visuals and the DOM Tarot overlay, add the Judge Tour, then wire everything.

Only the two property tests are required: the rules engine (3.3) and the event selection (4.2). All other test tasks are optional (`*`). No task contains a commit step.

Decisions already taken (2026-11-23): rules option A (depth split, `GONE = 0.90` placeholder), the ghost is a real IODA event (Rogers AS812 first, then Optus AS4804, then the best recent clear live event as `CACHED_SNAPSHOT`), Facebook 2021 only as story text, hint wording states only what the signals show. See `design.md`.

Tool rules (workflow steering): read and search files with the built-in file tools, check external APIs with the web fetch tool, and use the terminal only for `npm`, `npx`, `node` and `git status/diff/add/log`. Never run `git push`, `git reset` or any delete command without asking.

Dependencies on the data-layer spec (`.kiro/specs/data-layer/tasks.md`): `src/adapters/ioda.ts` and `netlify/functions/ioda.ts` exist, but P1-8 to P1-10b are still unticked. The Facebook ghost tasks P1-16 to P1-19 are not used by this spec. The ghost of this floor is captured by task 4.3.

## Tasks

- [ ] 1. Verify the live path and settle the data
  - [ ] 1.1 Verify the IODA event and signal-pair query with one live request
    - With the web fetch tool, request `outages/events` (country and asn, last 7 days, `limit=5`) and then `signals/raw/<asn|country>/<code>` for `bgp` and `ping-slash24` over one recent event's Case_Window (12 h before `start`, up to 24 h after, `maxPoints` computed for a 1800 s step)
    - Check: both series come back, the returned `step` is 1800 s (not above 3600 s), `from` is aligned down to the step, `null` gaps appear as `null`, and there are enough baseline points (6 or more)
    - Run `npm run dev` once and confirm that the browser path `/api/ioda/v2/...` returns 200 through the proxy
    - Record the requests, the step values and the result in `docs/AGENT_CATCHES.md`. Change only `FLOOR2_CONFIG.window` if the numbers need tuning
    - _Requirements: 2.1, 2.3, 2.5, 11.5_

  - [x] 1.2 Rule redesign decision (maintainer chose option A)
    - Notes (2026-11-23): `.kiro/steering/network-accuracy.md` (Doctor rules 1 and 3 and a placeholder note for the 90% boundary), the three section 7 hint rows of `docs/STORYBOARD_AND_GAME_SCRIPT.md`, and the known-issue line of `docs/PROGRESS.md` are updated. Not changed, because only the hint lines were authorized: the Tarot definition "The Broken Route: routes vanished, but hosts that are reachable still answer" and the paragraph "Ghost event to keep on hand: Oct 4, 2021 Facebook". They are out of date until the maintainer approves edits (listed in `design.md`)
    - _Requirements: 3.3, 3.5, 7.4_

  - [x] 1.3a IODA retention probe and ghost candidate check
    - Notes (2026-11-23, logged in `docs/AGENT_CATCHES.md`): `signals/raw/asn/13335` is empty for 2021-10-04, 2021-11-15, 2021-12-15 and 2022-01-15, and `asn/812` returns both `bgp` and `ping-slash24` for 2022-07-07 to 2022-07-09. Events endpoint accepts `entityCode`: AS812 has a `ping-slash24` event at 1657269600 (2022-07-08T08:40:00Z), a `merit-nt` event at 1657269840 and a `bgp` event at 1657269900. Hand-checked verdict on the real series: 1800 s step gives BGP drop 0.949 and probing drop 0.989 (Broken Route, `routes-gone`), 3600 s step gives 0.837 and 0.989 (Power Cut). Rogers qualifies, so Optus was not probed
    - _Requirements: 10.2, 2.5_

  - [x] 1.3b The maintainer confirms the ghost manifest
    - Notes (2026-11-23): confirmed as proposed (`id` `rogers-2022-07-08`, `title` "AS812 (ROGERS-COMMUNICATIONS) outage seen by IODA", `occurredAt` `2022-07-08T08:40:00Z`). The capture script re-reads the anchor start from IODA and refuses to write if it differs from the confirmed value
    - Show the proposed manifest of `design.md` section "Ghost and bundled data" (`id` `rogers-2022-07-08`, `title` "AS812 (ROGERS-COMMUNICATIONS) outage seen by IODA", `occurredAt` `2022-07-08T08:40:00Z`) and wait for the answer. Do not write `manifest.json` before the answer
    - _Requirements: 10.2_

- [ ] 2. Adapter export, config and phase machine
  - [ ] 2.1 Export the IODA adapter and the ghost types from the adapters barrel
    - Add `getOutageEvents`, `getOutageSignalPair`, `parseSignals` and the `OutageEvent`, `SignalSeries` types to `src/adapters/index.ts` (skip any already exported by another spec), and keep the boundaries test passing
    - _Requirements: 1.9_

  - [ ] 2.2 Create `config.ts`, `phase.ts` and the layout additions
    - `src/floors/floor2/config.ts`: `FLOOR2_CONFIG` as in `design.md` (window with `stepSeconds` 1800 and `maxStepSeconds` 3600, rules with `sustainSeconds` 3600 and `goneBgpDrop` 0.90, selection with the two datasources, slide steps and spots, tour times)
    - `src/floors/floor2/phase.ts`: `Floor2Phase`, `PhaseRequest`, `nextPhase(phase, request)` returning `null` for a rejected request
    - `layout.ts` (additive): `FLOOR2_ACTIVE_CANDLES` (`candle-bgp`, `candle-probing`) and the Map_Plane spec. Do not change the existing constants or the greybox tests
    - _Requirements: 1.1, 1.2, 3.10, 4.2, 5.1, 5.3_

  - [ ]* 2.3 Write property test for the phase machine
    - Only the listed transitions are accepted, a rejected request leaves the state unchanged
    - **Validates: Requirements 1.1, 1.2**

- [ ] 3. Metrics and rules engine (pure)
  - [x] 3.1 Implement `metrics.ts`
    - `computeSignalMetrics(series, eventStartS, cfg)` as in `design.md` "Metrics definition": baseline median of the non-null points before the event, `k = ceil(sustainSeconds / step)`, `sustainedLow` = the lowest, over all runs of `k` consecutive non-null event points, of the highest value in the run, `pct` and `drop`
    - Returns `'no-baseline'`, `'no-event-data'`, `'no-signal'` or `'bad-step'` (step above `maxStepSeconds`) instead of guessing. No smoothing, no interpolation, `null` breaks a run, no `Math.random()`
    - `caseWindow(event, nowS, cfg)` in `selection.ts` (task 4.1) gives the window and `maxPoints`
    - _Requirements: 2.5, 3.2, Glossary (Baseline, Case_Window, Sustained_Low, Signal_Metrics)_

  - [x] 3.2 Implement `rules.ts`
    - `decideVerdict(bgp, probing, cfg)` returns the `Decision` (verdict, branch, both metrics, reason) with the rule table of `design.md`: `both-down`, `routes-up-hosts-down`, `routes-down-hosts-up`, `routes-gone`, else `inconclusive`
    - Code comment: the RFC 6811 Invalid-origin branch is not evaluated on Floor 2. No clock, no network, no language model
    - _Requirements: 3.1, 3.3 to 3.10_

  - [x] 3.3 Write the rules engine test (required)
    - `src/floors/floor2/__tests__/rules.test.ts` with `fast-check`, at least 100 runs, `node` only
    - Generated metrics give exactly the verdict of the rule table; strict boundaries at 0.15, 0.30, 0.40, 0.50 and 0.90 are asserted with explicit cases (0.90 with probing over 0.50 is `routes-gone`, just under 0.90 is `power-cut`); the branch name matches; a missing signal gives `inconclusive`; scaling a signal's baseline and sustained low by one factor does not change the verdict; the returned metrics equal the inputs
    - Made-up inputs carry "constructed" in the test name
    - **Property 1: The rules engine gives exactly the verdict of the rules**
    - **Validates: Requirements 3.1 to 3.6, 3.8, 12.1, 12.4**

  - [ ]* 3.4 Write property test for the metrics
    - A single-point dip does not set `sustainedLow`, a `null` is never used, `sustainedLow` is within the event min and max, a run has `ceil(sustainSeconds / step)` points
    - **Validates: Requirements 3.2, 2.5**

- [ ] 4. Selection and the real ghost
  - [ ] 4.1 Define the ports and implement `selection.ts`
    - `src/floors/floor2/deps.ts`: `OutageCase`, `SignalsPort`, `GhostPort`, `Floor2HudView`, `Floor2UiPort`, `Floor2VisualsPort`, `Floor2Deps`
    - `selection.ts`: `pickCandidates(events)` (only `bgp` and `ping-slash24` events, order by `score` desc, `start` desc, `entityCode` asc, one per entity, at most 3), `caseWindow(event, nowS, cfg)` (`fromS = start - 12 h`, `untilS = min(start + max(duration, 1 h), start + 24 h, now)`, `maxPoints` for a 1800 s step), and `chooseCase(ports, signal)`: first Clear_Verdict wins, a failed or empty candidate or a bad step is `inconclusive`, weaker badge and older `capturedAt` of the two signals, then the ghost, then the unavailable result. A timeout aborts the loop and goes to the ghost
    - Never build a case from invented or smoothed data. The ghost anchor event is chosen by `pickCandidates` on the captured events file
    - _Requirements: 2.1 to 2.11, 8.4_

  - [ ] 4.2 Write the event selection test (required)
    - `src/floors/floor2/__tests__/selection.test.ts` with fake ports and `fast-check`, at least 100 runs, `node` only
    - Only `bgp` and `ping-slash24` events are candidates (a `merit-nt` event is ignored); the first Clear_Verdict candidate is used; an `inconclusive` candidate is skipped; with no clear live candidate the ghost is used with the badge `HISTORICAL_GHOST` and its manifest; with no usable ghost the result is `unavailable` and no case exists; a live case never has the badge `HISTORICAL_GHOST`; a stale result after dispose is ignored
    - **Property 2: Only a clear verdict is used, otherwise the ghost**
    - **Validates: Requirements 2.2 to 2.9, 2.11, 12.2**

  - [x] 4.3 Capture the ghost by script (after 1.3b)
    - Notes (2026-11-23): done for Rogers AS812 with `npm run outage:capture -- --ghost rogers-2022-07-08`. The script is `scripts/capture-outage-case.mjs` (plain `node`, not `tsx`), because `metrics.ts`, `rules.ts` and `selection.ts` do not exist yet, so it repeats the anchor rule in a few lines and checks structure only (both series present, step 1800 s, 25 baseline and 48 event non-null points each, anchor start equal to the confirmed `occurredAt`). It does not decide a verdict, task 4.5 does. Files in `data/cache/ghosts/rogers-2022-07-08/` (stamp `2026-11-23T16-25-32-940Z`): the events file, the `bgp` file, the `ping-slash24` file, `manifest.json`. Real IODA values seen: `bgp` min 290, max 21,398, 0 nulls; `ping-slash24` min 87.7, max 8,525, 0 nulls; 73 points each. The recent-live mode and the Optus fallback are not needed unless 4.5 shows an `inconclusive` verdict. If it does, ask the maintainer before the ghost files are replaced (deleting needs permission)
    - Add `scripts/capture-outage-case.ts` (run with `npx tsx`, style of `scripts/capture-invalid.ts`, with the Node `setDefaultAutoSelectFamilyAttemptTimeout(1000)` line) and an `npm` script. Ghost mode, for example `--ghost rogers-2022-07-08`: look up the events of `asn/812` around 2022-07-08 from the IODA events endpoint (do not assume the start time), pick the anchor with `pickCandidates`, request both signals over `caseWindow` with the real IODA URL (Node, no proxy), run `computeSignalMetrics` and `decideVerdict`, and write files only if both signals are present, the step is at most 3600 s and the verdict is not `inconclusive`
    - Files go to `data/cache/ghosts/rogers-2022-07-08/` as `<stamp>__ghost-rogers-2022-07-08-ioda-events-asn-812.json`, `...-ioda-signals-asn-812-bgp.json`, `...-ioda-signals-asn-812-ping-slash24.json`, each with `name`, `source` (the request URL), `capturedAt` (real capture time), `provenance: "HISTORICAL_GHOST"` and the untouched `raw`, plus `manifest.json` with the `title` and `occurredAt` the maintainer confirmed in 1.3b
    - If Rogers fails a check, run the same mode for Optus AS4804 around 2023-11-08 (events looked up, start not assumed). If neither works, run the script without `--ghost` to bundle the best recent clear live event as `CACHED_SNAPSHOT` in `data/cache/ioda/`, and if no event qualifies record the gap in `docs/PROGRESS.md`. Do not hand-write, edit or smooth any file
    - Run the script once and read the files with the file tool
    - _Requirements: 10.1 to 10.5_

  - [ ]* 4.4 Write the data test for the captured files
    - Every bundled outage file passes `parseSnapshotFile`, has the right `provenance`, an ISO 8601 UTC `capturedAt`, a non-empty `source`, both signals parse with a step at most 3600 s, the manifest lists exactly the committed files, and the Rules_Engine gives the Clear_Verdict recorded in 4.5
    - **Validates: Requirements 10.1, 2.7**

  - [x] 4.5 Check the real verdict and the 0.90 boundary
    - Run `computeSignalMetrics` and `decideVerdict` on the captured files (a small `npx tsx` run or the data test). Compare the verdict, the two baselines, the two sustained lows and the two drops with the hand-computed check in `docs/AGENT_CATCHES.md` (2026-11-23: BGP drop 0.949, probing drop 0.989, `routes-gone`)
    - Log the result in `docs/AGENT_CATCHES.md`: whether the numbers match, the distance of the BGP drop from 0.90, and whether the boundary holds. If the real verdict differs from the hand check, say so and stop and ask the maintainer
    - _Requirements: 10.6_

  - [ ]* 4.6 Capture Optus AS4804 as test data and check the 0.90 boundary
    - Optional. Test data only, not a second ghost: the Judge Tour and the floor never load it
    - Add an `optus-2023-11-08` entry to `scripts/capture-outage-case.mjs` (`asn` 4804, search window around 2023-11-08, start time read from the IODA events endpoint, not assumed) and write the files to a test data folder (for example `src/floors/floor2/__fixtures__/`) with `provenance: "HISTORICAL_GHOST"`, `source`, `capturedAt` and the untouched `raw`, without a manifest. The maintainer confirms the `occurredAt` used by the script before it is run
    - If IODA returns no series for either signal, or the step is above 3600 s, record that in `docs/AGENT_CATCHES.md` and capture nothing
    - After task 3.2, run `computeSignalMetrics` and `decideVerdict` on it at the 1800 s step and log in `docs/AGENT_CATCHES.md`: the baselines, the sustained lows, the two drops, the verdict and branch, and the distance of the BGP drop from 0.90. Say whether it gives a second real data point for the boundary (a drop clearly below or clearly above 0.90) or not
    - _Requirements: 10.6_

- [ ] 5. Doctor lines
  - [ ] 5.1 Create `strings.ts` and `doctor.ts`
    - Typed constants for the Doctor lines of `design.md` (planchette stops, reading candles, one hint per branch, wrong card in two variants, correct with `{verdictText}`, the Facebook story line for `routes-gone` only), the Token_Guard `fillLine(line, tokens)`, `contradiction(chosen, decision)`, `verdictText(decision)`, `timeAgo`, `formatEntity` (`AS812` form, country name and code)
    - Hint wording states only what the signals show and claims no cause. No sentence-like literal outside `strings.ts`. The story line carries no value and no badge
    - _Requirements: 7.1 to 7.9_

  - [ ]* 5.2 Write property test for the token guard
    - **Validates: Requirements 7.6**

  - [ ]* 5.3 Write property test for the contradiction
    - The named signal and percent equal the Signal_Metrics values, and the direction matches the state the chosen card needs
    - **Validates: Requirements 7.3**

- [ ] 6. Checkpoint - Ensure all tests pass
  - Run `npx vitest run src/floors/floor2` and `npm run typecheck`. Ask the user if questions arise.

- [ ] 7. Floor2 controller
  - [ ] 7.1 Implement the controller core: mount, selection, tokens, dispose
    - `src/floors/floor2/controller.ts`: `mount` sets `loading`, starts `chooseCase` with one `AbortController` and a request token, then goes to `reading` or `unavailable`. In the Judge Tour it uses the ghost and the bundled case only
    - A late result is ignored. `dispose` aborts, bumps the token, closes the overlay, clears subtitles and runs no later callback. A remount starts clean
    - `reading` shows the planchette-stops line and the reading-candles line, then moves to `choosing`
    - _Requirements: 1.1 to 1.9, 2.1 to 2.10, 7.1, 7.2_

  - [ ] 7.2 Implement card choice, mistakes and the correct sequence
    - `chooseCard(card)`: compare with the verdict only; wrong gives Mistake +1, the Burned_Card, the wrong-card line with `contradiction`, and stays in `choosing`; right moves to `done`, relights the candles, glows the region, plays the correct line (and the story line for `routes-gone`) and unlocks the finale door; burned or out-of-phase choices are rejected
    - Expose `mistakes` and `dataUsed` for the later Autopsy spec
    - _Requirements: 6.3 to 6.9, 8.5 to 8.8_

  - [ ] 7.3 Provenance, HUD view and the unavailable state
    - Map the adapter provenance to the badge (`LIVE_STREAM` to LIVE, `CACHED_SNAPSHOT` to CACHED, `HISTORICAL_GHOST` unchanged), none while `loading`, `capturedAt` and source for cached and ghost data, the ghost notice with `title` and `occurredAt`
    - Unavailable state: `ui.showUnavailable` with Try again and Back to title, and a continue path in the Judge Tour
    - _Requirements: 8.1 to 8.4, 2.8, 9.5_

  - [ ]* 7.4 Write controller example tests with fake ports
    - Burned card is rejected, Mistakes count, unmount cleanup (no callback after dispose), ghost notice, unavailable state, no network port call in the Judge Tour
    - **Validates: Requirements 1.7, 1.8, 6.5, 6.6, 8.3, 9.1**

- [ ] 8. Visuals and DOM overlay
  - [ ] 8.1 Implement `Floor2Visuals` and `createFloor2(deps)`
    - `visuals.ts` and `index.ts`: with deps, build two flames and their lights (no telescope candle, 6 point lights), the Map_Plane with one label canvas texture (redrawn only when the case changes), the stepped Planchette_Slide to the deterministic landing spot (replacing the idle sway), `setFlames`, `glowRegion`, `unlockDoor`
    - `createFloor2()` without deps stays the unchanged greybox (all three candles, idle sway)
    - Reuse geometries and materials, dispose everything through the floor scope, at most 3 added draw calls, no `Math.random()`
    - _Requirements: 1.3, 1.4, 1.7, 4.1 to 4.6, 5.1 to 5.7, 11.3, 11.4_

  - [ ] 8.2 Implement the DOM overlay `Floor2Ui`
    - `src/ui/floor2/floor2Ui.ts`: HUD badge and entity text, candle text twins ("BGP routes 3% of normal"), the Card_Overlay (three buttons, descriptions in plain words, focus trap, Escape, `aria-disabled` and "burned" text for burned cards, no flashing under `pulse` or reduced motion), the aria-live announcer, the unavailable panel. Pointer lock is released on open and restored on close
    - Reuse the Finale's `focusTrap`, `announcer` and `modeMark`. No `fetch(` and no `Math.random()`
    - _Requirements: 4.3, 6.1, 6.2, 6.7, 7.8, 8.1, 11.1, 11.2_

  - [ ]* 8.3 Write UI example tests (jsdom if available, else skip)
    - Overlay keyboard path, burned card text, focus trap
    - **Validates: Requirements 6.2, 6.7**

- [ ] 9. Judge Tour
  - [ ] 9.1 Implement `tourScript.ts` and the controller tick
    - Pure function of elapsed seconds: slide 0 to 4, read 4 to 6, card 6 to 9 (the card is the verdict of the Rules_Engine), correct 9 to 12 with the door unlock. Ends at 12 s with 0 Mistakes. No network, ghost then bundled case, unavailable state with a continue path when neither exists
    - _Requirements: 9.1 to 9.6_

  - [ ]* 9.2 Write the tour test with a fake clock
    - **Validates: Requirements 9.2, 9.3, 9.4**

- [ ] 10. Wiring and reviews
  - [ ] 10.1 Wire the real deps and the door
    - `src/ui/floor2Deps.ts` (like `floor1Deps.ts`): the Signals_Port over `getOutageEvents` and `getOutageSignalPair`, the Ghost_Port over `findGhost` and `listGhostEvents`, the settings, subtitles and engine ports. Register `createFloor2(deps)` in `src/ui/app.ts`
    - Confirm how the locked `finale-door` unlocks and how `finale-door-zone` ends the floor through the SceneManager, and wire the lock state to the controller phase
    - _Requirements: 1.5, 8.5, 8.6_

  - [ ] 10.2 Accuracy and performance review
    - Delegate `rules.ts`, `metrics.ts`, `strings.ts`, `doctor.ts` and the HUD text to `network-accuracy-reviewer` (rules match the steering table, baseline-relative only, no cause claimed, the Facebook line is marked as story, `AS812` form, badges correct, no LLM changes the verdict). Delegate `visuals.ts` to `threejs-perf-auditor` (draw calls, disposal, lights). Fix every FAIL and log real catches in `docs/AGENT_CATCHES.md`
    - _Requirements: 3.9, 7.4, 11.3, 11.4_

- [ ] 11. Final checkpoint
  - Run `npm run typecheck`, `npm test` and `npm run build` once. Update `docs/PROGRESS.md` (what was built, decisions, what was not verified in a browser). Report to the user and wait for a go-ahead
