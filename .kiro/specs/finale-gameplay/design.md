# Finale Gameplay: Design

## Overview

This spec turns the greybox Finale into the playable climax. It adds pure logic in `src/floors/finale/`, 3D presentation in `src/floors/finale/index.ts`, DOM components in `src/ui/finale/`, a few small engine seams in `src/engine/`, and a few UI seams in `src/ui/`. Network access stays in `src/adapters/`. The only new script is `scripts/capture-invalid.ts`, run with `npx tsx` (decision F27).

Design rules, in priority order (from `product.md` and `network-accuracy.md`):

1. **It always runs.** Every failure path ends in a playable state: a live possession, a bundled real capture, or the `unavailable` panel. No path fabricates a possession.
2. **Network facts are correct.** The rules engine (a pure function) decides what is shown. Strings are templates filled only from real data. A missing value selects a fallback line, never a guess.
3. **Logic is separate from the DOM and from Three.js.** The `FinaleController`, the finder, the rate meter, the ledger, the snapshot validator, the tour script, the rank function, the hold tracker, the glow limiter and the CRT trace function run in `node` with fake ports. Vitest stays in the `node` environment.
4. **Nothing timed uses a real timer.** The controller is driven by `tick(nowMs)` from the floor's `update()`. The finder, the calm phase, the exorcism drain, the dawn timeline and the Judge Tour all read the injected clock. This is what makes requirements 1.9 and 13.8 testable.
5. **Live data never touches the render loop directly.** The floor reads at most one pulse per frame from `RisLiveStream.readPulse`, which itself returns at most 4 per second. Everything else (the rate meter, `stats()`, RIPEstat calls) runs at 1 Hz or on completion.
6. **No invented numbers.** Randomness is limited to visual noise through the seeded `mulberry32` and `hash32`. Telemetry values come from adapters or from validated bundled captures.

### 1.1 Decisions

| # | Decision | Why |
|---|---|---|
| F1 | One `FinaleController` per floor mount. State that must survive a retry or a floor remount lives in a `FinaleSession` object that the App owns and passes in through `FinaleDeps`. | `SceneManager.goTo('finale')` disposes the floor and creates a new module. Requirement 1.8 keeps the Possession, Mistakes and run time across that. |
| F2 | The controller is tick-driven. `floor.update()` calls `controller.tick(deps.now())` once per frame. No `setTimeout`, no `setInterval`. | Requirement 1.9 and 13.8. A test advances a fake clock and calls `tick`. |
| F3 | `createFinale(deps?)` builds all meshes in both modes. With no deps it creates no controller, no stream and no timer, and keeps the greybox lever stub (it unlocks the grimoire and lever and listens for `interact` and `hold-complete` on `exorcism-lever`). | Requirement 16.13. `FLOORS.finale` stays `createFinale`, so the existing floor tests still mount it. The App overrides the entry. |
| F4 | The RIS stream comes from `deps.createStream()`. The controller creates it in `mount()` and closes it in `dispose()`. | Requirement 1.3, 1.6 and the steering rule that the stream is closed when the Finale unmounts. |
| F5 | The Possession_Finder is a tick-driven class with injected rpki function and clock. It starts calls, never waits. A generation number makes results from before `stop()` harmless. | Requirement 4.14. |
| F6 | The bundled snapshot is loaded in the background at mount, in parallel with the live search. | The possession must start no later than 30 s (1.5). When the finder settles without a live hit, the snapshot is already there, so the possession can start on the same frame (at the later of the settle moment and 8 s, F26). |
| F7 | A queued Candidate carries the RIS update and provenance that produced it. The shared `candidateRules.ts` only knows `{ asn, prefix, key }`; the finder adds `update` and `provenance` around it (see F24). | The Possession needs the RIS update (Grimoire right page, ledger entry) without a second lookup, and the shared module stays free of finder and provenance concerns. |
| F8 | The rate meter samples `stats()` and `status()` at 1 Hz from `tick`, not per frame. | `stats()` allocates a new object on every call (requirement 2.11, 17.2). |
| F9 | Cable glow is one shared clay material (`emissive` colour on the `rack-cables` material). A pure `glowStep` limits the change rate and the direction changes. It applies in every flash mode. | Requirement 2.6, 2.7 and 15.4. Requirement 15.4 says "in any setting", so one behaviour is simpler than two. |
| F10 | Chest scale per pulse is `1 + amplitude` for an update with announcements and `1 - amplitude` for a withdrawal-only update. | Stays inside `1 ± 0.06` (2.3), and the direction is real data. No invented intensity. |
| F11 | The CRT is a 128 by 64 `DataTexture` written by a pure `renderTrace` into one reused buffer. It is redrawn only when the stop-motion tick changes (12 Hz). | Requirement 6.5. Texture budget: shared bump map plus the CRT texture is 2 of 3. |
| F12 | `LightingRig.setMood(mood, transitionSeconds = 0)` tints the existing lights. A separate `fadeLights(level, seconds)` handles lights-out. `setFlashMode` selects the throb shape. | The mood type is fixed by 16.7. Lights-out (10.1) needs a dimmer that the candle flicker does not overwrite, so a new method is needed. |
| F13 | The red room throbs only in the `possessed` mood. `strobe` is a square wave at 1.5 Hz (3 brightness changes per second). `pulse` is a stepped sine at 1 Hz. | Both stay within 3 changes per second (15.4). `pulse` is at most 1 cycle per second (16.8). |
| F14 | The Hold_Tracker is a small class in `src/engine/hold.ts` used by the `InteractionSystem` and by the Judge Tour script. | Requirement 13.2 says the tour uses the same tracker. |
| F15 | Interactables with `holdSeconds` emit `hold-*` events and never `interact`. The Finale listens to the events through `ctx.events`. | Requirement 16.2. |
| F16 | Every Doctor line is a data record `{ id, template, tokens, fallback }`. One function `fillTemplate` fills it and returns the fallback when any token is missing or not finite. | Requirement 14.4 and 14.5. |
| F17 | The Grimoire is built from a view model `grimoirePages(possession)` that only copies and formats fields. | Property 8 can then check that every displayed value comes from the data. |
| F18 | The Data_Ledger keys entries by exact `source` string. The capture script writes the RIS source as the adapter constant `RIS_LIVE_SOURCE`, so live pulses and a bundled capture merge into one RIS line. | Requirement 12.7 (at most one entry per source). |
| F19 | The App builds `FinaleDeps` lazily, overrides `floors.finale`, and resets the session in the `returnToTitle` port. The `GameHost` keeps its `Engine` instance when the player returns to the title and re-enters the Prologue on the next START. | One WebGL context for the whole page. |
| F20 | Retry reuses the Possession. The new controller enters `calm` and moves to `possession` on the first tick, with no search, no calm lines and no minimum calm (F26). | Searching again after a bad ending would punish the player for a mistake they already paid for. |
| F21 | The Judge Tour compresses the dawn by `FINALE_CONFIG.tour.dawnScale` (0.5). The dawn starts at the moment of the exorcism, overlapping the 2 s red drain. | Requirement 13.2: dawn from 11 s to 22 s, Autopsy by 25 s. |
| F22 | `BadgeState` gets an optional `detail` on the `no-data` kind. | Requirement 3.9 needs the `lastError()` text in the tooltip. Existing callers are unchanged. |
| F23 | **Possession start rule (replaces the old "possession at max(20 s, finder settled)" rule, which is removed; refined by F26).** There is no `calmSeconds` config value. The finder starts at mount. It settles when (a) it confirms a live Invalid with `LIVE_STREAM` provenance, or (b) it settles without one (30 s deadline, 5 consecutive failures, or stream not live within 5 s), and the bundled snapshot is used, or `unavailable` when none is valid. The first rule "possession on the same frame the finder settles" is refined by F26: the possession starts on the same frame at the LATER of the settle moment and `FINALE_CONFIG.calm.minSeconds` (8 s) after mount. The Calm_Phase is at least 8 s and at most `FINALE_CONFIG.finder.deadlineSeconds` (30 s). The single event `finder-settled` is stored in the controller as `settled` and read by the pure `calmExit` rule (section 3.3). | Requirements 1.3 to 1.5, 4.16, 4.17. One rule, no second timer that could delay or advance the possession beyond the two bounds. |
| F24 | **Candidate_Rules live in one module, `src/floors/finale/candidateRules.ts`**, used by the finder and by `scripts/capture-invalid.ts`. The module imports `parseCidr` and `isGloballyRoutable` directly from `src/adapters/normalize/` with the repo's normal extensionless relative imports. The script runs under `tsx` (F27), which resolves those imports, so no helper parameter, no second file and no fallback format exists. | Requirement 5.1 and the glossary entry for Candidate_Rules: one rule set, one implementation. |
| F25 | Calm Doctor lines are scheduled by a pure `CalmLineScheduler` driven by calm elapsed time and by the rate meter. It is cancelled when the possession starts. | Requirement 14.10 and 3.5, 3.6. A rate needs a live window of at least 5 s, so the rate line cannot come first. It is cancelled when the possession starts (not when the finder settles, because a settled finder can be waiting for 8 s, F26). |
| F26 | **Minimum calm 8 s, hold early confirmation.** `FINALE_CONFIG.calm.minSeconds = 8`. The finder settles as in F23, but the controller records the result as `settled` (with its payload) and starts the possession on the first tick where `settled && elapsed >= minSeconds`, or on the settle frame when that is already past 8 s. A live Invalid confirmed before 8 s is HELD: the finder stops and aborts other calls, reports the Possession once, and the controller keeps it in `heldPossession` and shows nothing for it (no HUD, no ledger entry, no Doctor line). An early give-up before 8 s (stream not live within 5 s, 5 consecutive failures) also waits until 8 s and then uses the bundled snapshot or `unavailable`. The Judge Tour and a retry skip the Calm_Phase and the minimum (retry reuses the Possession and starts the possession on the first frame after remount). A new search after the first possession start (`restartSearch()`) has no minimum, because the calm already played. | Requirements 1.4, 1.5, 1.8, 4.11, 4.17, 14.6, 14.10. The BGP explanation line (about 8 s long at subtitle pace) must play in full before the scare. The held Possession is still real and still `LIVE_STREAM`. |
| F28 | **The bundled Possession is the RIPE NCC RPKI test beacon 93.175.147.0/24, captured from RIPEstat only.** The first capture run searched RIS Live for 900 s and found no Invalid (Valid 637, NotFound 179, Invalid 0 of 872 calls), because most networks drop Invalid routes. The beacon is a permanent, deliberately Invalid announcement (https://ris.ripe.net/docs/routing-beacons, no schedule). The script reads the origin from a looking-glass call and validates that origin with rpki-validation (observed AS12654, ROA AS196615, `invalid_asn`). Only the `invalid_asn` snapshot is bundled; `invalid_length` comes only from live finds. `Possession.beacon` and `PossessionSnapshot.beacon` mark it, `grimoirePages(...).beaconNote` and `beaconDoctorLine` carry the label (Property 26). The finder and the stream adapter are unchanged and do not subscribe to the beacons. The Possession's announcement data is an `ObservedAnnouncement` (`{ originAsn, announced }`), which a live `RisUpdate` also satisfies. The script sets `setDefaultAutoSelectFamilyAttemptTimeout(1000)` because Node's 250 ms default failed on the path to stat.ripe.net. | Requirements 5.1 to 5.6, 5.13, 8.20, 14.11. The user's decision after the first run. |
| F27 | **Capture script runs under `tsx`.** `scripts/capture-invalid.ts` is run by the npm script `invalid:capture` as `npx tsx scripts/capture-invalid.ts`. `tsx` is added as a devDependency (`npm install -D tsx`) and is used by this one script only, never by the app bundle. The script imports `candidateRules.ts`, `parseCidr`, `isGloballyRoutable` and `parseRisUpdate` directly. `tsconfig.json` `include` gets `scripts/capture-invalid.ts` so `npm run typecheck` checks it. | Requirement 5.1. One implementation of the rules and no loader tricks. The workflow rule limits terminal use to npm, npx, node and a few git commands, and `npx tsx` fits it. |

### 1.2 Honest expectations

RPKI Invalid announcements are rare in the global table. The finder takes pulses at most 4 times per second, checks Candidates newest first, and starts at most one RIPEstat call per second. An uncached RIPEstat query took about 6.5 s in the fixture captures (`TIMEOUTS.RIPESTAT` is 10 s), so with at most 4 calls in flight the finder completes about 4 checks per 6.5 s, roughly 15 to 20 checks inside the 30 s window. A live hit is therefore possible but not the normal case. The bundled capture is the expected path, and the HUD, the Doctor and the Autopsy label it `CACHED_SNAPSHOT` with its own `capturedAt`. The search starts at mount and the possession starts the moment the finder settles (F23), so a lucky early hit is held until 8 s and then starts the possession (F26), and a run with no hit reaches the possession at the 30 s deadline at the latest (or at 8 s after 5 consecutive failures or when the stream is not live within 5 s, since an early give-up also waits for the minimum calm).

## Architecture

```mermaid
flowchart TB
  subgraph UI[src/ui]
    App[app.ts<br/>builds FinaleDeps, session] --> Flow[flow.ts<br/>returnToTitle, openPossessedFromGame]
    App --> Host[gameHost.ts<br/>returnToTitle]
    FUi[finale/finaleUi.ts<br/>FinaleUiPort] --> Hud[finaleHud.ts]
    FUi --> Grim[grimoire.ts]
    FUi --> Dawn[dawnEnding.ts]
    FUi --> Bad[badEnding.ts]
    FUi --> Unav[unavailablePanel.ts]
    FUi --> Aut[autopsyScreen.ts]
    FUi --> Ann[announcer.ts]
    Sub[subtitleBar.ts] 
  end
  subgraph FIN[src/floors/finale]
    Floor[index.ts<br/>createFinale deps] --> Vis[visuals.ts<br/>Three.js presentation]
    Floor --> Ctl[controller.ts<br/>FinaleController]
    Ctl --> Phase[phase.ts]
    Ctl --> Finder[finder.ts]
    Finder --> CRules[candidateRules.ts<br/>CANDIDATE_RULES, single source]
    Ctl --> CalmSch[calmLines.ts<br/>CalmLineScheduler]
    Ctl --> Meter[rateMeter.ts]
    Ctl --> Ledger[ledger.ts]
    Ctl --> Snap[snapshot.ts]
    Ctl --> Poss[possession.ts]
    Ctl --> Tour[tourScript.ts]
    Ctl --> Strings[strings.ts + format.ts]
    Vis --> Trace[trace.ts]
    Vis --> Glow[glow.ts]
  end
  subgraph ENG[src/engine]
    Hold[hold.ts]
    Inter[interaction.ts] --> Hold
    Rig[lightingRig.ts<br/>setMood, fadeLights]
    Eng[engine.ts<br/>pause, resume, unmountFloor]
    Ctrl[controller.ts<br/>unlock]
  end
  subgraph AD[src/adapters]
    Ris[risLive.ts<br/>createRisLiveStream]
    Rpki[ripestatRpki.ts<br/>getRpkiValidation]
    Bundled[cache/bundled.ts<br/>BundledLoader]
  end
  App -->|FinaleDeps| Floor
  Ctl -->|ports| FUi
  Ctl -->|ports| Sub
  Ctl --> Ris
  Finder --> Rpki
  Snap --> Bundled
  Floor --> Inter
  Vis --> Rig
  Host --> Eng
```

Phases (requirement 1.1). `bad-ending` to `calm` is in the table and used only by `retry({ keepPossession: false })`, which the App never calls today.

```mermaid
stateDiagram-v2
  [*] --> calm: mount
  calm --> possession: settled with a Possession (live hit, or bundled snapshot) and elapsed at least 8 s
  calm --> unavailable: settled with no live hit and no valid snapshot, and elapsed at least 8 s
  unavailable --> calm: TRY AGAIN
  possession --> exorcised: correct try
  possession --> bad_ending: third wrong try
  exorcised --> ending: drain done 2 s
  ending --> autopsy: 0:22 or SKIP
  bad_ending --> possession: TRY THE FINALE AGAIN
  bad_ending --> calm: retry without possession
  autopsy --> [*]: TITLE or CHECK YOUR OWN NETWORK
```

One frame of the pulse pipeline:

```mermaid
sequenceDiagram
  participant F as floor.update
  participant C as FinaleController.tick
  participant S as RisLiveStream
  participant V as Visuals
  participant M as RateMeter
  participant P as Finder
  F->>C: tick(now)
  C->>S: readPulse(now) once
  S-->>C: pulse or null
  C->>V: chest, glow, CRT spike
  C->>P: offer(update) if LIVE_STREAM
  C->>C: ticker.push, remember provenance
  Note over C,M: once per second
  C->>S: status() and stats()
  C->>M: sample(now, received, status, reconnects)
  C->>P: tick(now) starts at most one RIPEstat call
```

Calm timeline (F23, F26). The calm lasts at least 8 s (the floor) and at most 30 s (the finder deadline). The possession starts at the later of the settle moment and 8 s after mount.

```mermaid
sequenceDiagram
  participant C as FinaleController
  participant P as PossessionFinder
  participant L as CalmLineScheduler
  participant B as Snapshot loader
  C->>P: start(now) at mount
  C->>B: load snapshots in the background
  C->>L: start(now): BGP explanation at calm 0 s, plays in full before 8 s
  Note over L: rate line when the meter first has a number (about 5 s, live stream), or the recorded-sample line at 5 s when the stream is not live
  alt live Invalid confirmed at t before 8 s (held)
    P-->>C: accepted (finder stops, other calls aborted)
    C->>C: settled = possession, heldPossession kept, nothing visible
    Note over C: calm elapsed reaches 8 s
    C->>L: cancel()
    C->>C: possession starts at exactly 8 s
  else live Invalid confirmed at t at or after 8 s
    P-->>C: accepted
    C->>L: cancel()
    C->>C: possession starts on the confirmation frame
  else early give-up before 8 s (not live within 5 s, 5 failures)
    P-->>C: gave-up
    C->>C: settled = fallback, wait
    Note over C: calm elapsed reaches 8 s
    C->>L: cancel()
    C->>C: possession starts at 8 s with the bundled snapshot, or unavailable
  else deadline 30 s
    P-->>C: gave-up
    C->>L: cancel()
    C->>C: possession starts on that frame with the bundled snapshot, or unavailable
  end
```

### 2.1 Module layout

```
src/floors/finale/
  config.ts          FINALE_CONFIG (frozen): every tuning value
  strings.ts         DOCTOR_LINES, FINALE_TEXT, PHASE_ANNOUNCEMENTS (every sentence, with fallbacks)
  format.ts          formatAsn, formatLength, formatRunTime, causeWords, fillTemplate
  phase.ts           FinalePhase, canTransition, PhaseMachine
  possession.ts      Possession, buildPossession, causeOfChoice, judgeCause, grimoirePages
  candidateRules.ts  CANDIDATE_RULES, extractCandidates, CandidateQueue (imports parseCidr and isGloballyRoutable from the adapters normalizers; single source of the Candidate_Rules, also imported by the capture script)
  calmLines.ts       CalmLineScheduler
  finder.ts          PossessionFinder
  rateMeter.ts       updatesPerMinute, UpdateRateMeter
  ledger.ts          LedgerEntry, DataLedger
  snapshot.ts        PossessionSnapshot, validatePossessionSnapshot, loadPossessionSnapshots, chooseSnapshot
  session.ts         FinaleSession, createFinaleSession
  tourScript.ts      TOUR_SCRIPT, TourRunner
  rank.ts            Rank, rankFor
  autopsy.ts         AutopsyReport, buildAutopsyReport
  ticker.ts          TickerBuffer
  dawn.ts            DAWN_CUES, dawnState
  trace.ts           renderTrace
  glow.ts            glowStep, chestScale, targetGlow
  deps.ts            FinaleDeps and every port interface
  controller.ts      FinaleController
  visuals.ts         FinaleVisuals (Three.js), implements FinaleVisualsPort
  layout.ts          (updated) new props, new prompts
  index.ts           createFinale(deps?)
  __tests__/
src/ui/finale/
  streamBadge.ts     streamBadgeState (pure)
  finaleUi.ts        FinaleUi implements FinaleUiPort
  finaleHud.ts  grimoire.ts  dawnEnding.ts  badEnding.ts  unavailablePanel.ts  autopsyScreen.ts  announcer.ts
  focusTrap.ts       trapTab(e, container, doc) shared by the overlays
src/engine/
  hold.ts            HoldTracker (pure class, no DOM)
src/ui/finaleDeps.ts buildFinaleDeps(app parts) used by App
scripts/
  capture-invalid.ts   run with `npx tsx` (F27), listed in tsconfig `include`
  (RIPEstat only: looking-glass then rpki-validation of the RIPE NCC RPKI test beacon, F28; no RIS Live, no Candidate_Rules)
data/cache/finale/<stamp>__finale-possession-beacon-invalid-asn.json
```

### 2.2 New seams in existing files

Each is backward compatible. Where a requirement list names the seam, the number is given.

| File | Change | Req |
|---|---|---|
| `src/adapters/index.ts` | Also export `createRisLiveStream`, `parseRisUpdate`, `PULSE_INTERVAL_MS`, `RIS_LIVE_SOURCE`, `RIS_SAMPLE_SNAPSHOT_NAME`, types `RisLiveStream`, `RisPulse`, `RisUpdate`, `RisStatus`, `RisLiveStats`; also `parseRpkiValidation`, `isIsoUtc` and type `BundledLoader`. The barrel does not export them today. | 17.8 |
| `src/engine/registry.ts` | `Interactable.holdSeconds?: number` | 16.1 |
| `src/floors/types.ts` | `PropSpec.holdSeconds?: number`. `BlockBuilder.block` copies it to the Interactable. | 16.1 |
| `src/engine/hold.ts` (new) | `HoldTracker`, `validHoldSeconds(v)` (finite, greater than 0, at most 10, else `null`). | 9.2 to 9.6, 16.1 |
| `src/engine/events.ts` | New events `hold-start {name}`, `hold-progress {name, progress}`, `hold-cancel {name}`, `hold-complete {name}`. The listener table is built from a key list so a new event cannot be forgotten. | 16.2 to 16.5 |
| `src/engine/interaction.ts` | `update(dt = 0)`. A press on an Interactable with valid `holdSeconds` arms the tracker instead of emitting `interact`. | 16.2 to 16.6 |
| `src/engine/engine.ts` | `interactionUpdate: (dt: number) => void`. New `pause()`, `resume()`, `unmountFloor()`. The frame passes the clamped `dt`. | 16.9 |
| `src/engine/sceneManager.ts` | `unmountCurrent()`: `disposeCurrent()` plus `currentId = null` and `onFloorChange(null)`. | 16.9 |
| `src/engine/hudView.ts` | `setHidden(hidden)`. | 16.9 |
| `src/engine/controller.ts` | `unlock()` calls `controls.unlock()`. | 16.11 |
| `src/engine/lightingRig.ts` | `Mood = 'calm' | 'possessed'`. `setMood(mood, transitionSeconds = 0)`, `fadeLights(level, seconds)`, `setFlashMode(mode)`, getter `moodBlend`. | 16.7, 16.8, 10.1 |
| `src/engine/strings.ts` | `PROMPTS.grimoireLocked`, `PROMPTS.leverLocked`. | 8.1, 9.1 |
| `src/ui/dataMode.ts` | `BadgeState` `no-data` gets `detail?: string`, and `badgeDescription` appends it. | 3.9 |
| `src/ui/screenState.ts` | New action `return-to-title`. `open-possessed` also accepted from `game`. `return-to-title` joins `USER_ACTIONS`. | 12.10, 16.12 |
| `src/ui/flow.ts` | `Ports.game.returnToTitle(): void`. New `AppFlow.returnToTitle()` and `openPossessedFromGame()`. | 12.8, 12.9 |
| `src/ui/gameHost.ts` | `GameHost.returnToTitle()`. A parked host resumes and re-enters the Prologue in `start`. | 12.9, 16.10 |
| `src/ui/app.ts` | Builds `FinaleDeps`, overrides `floors.finale`, wires the new flow ports. | 16.13 |
| `src/ui/style.css` | `fn-finale-*` classes. | |
| `package.json` | New script `invalid:capture` (`npx tsx scripts/capture-invalid.ts`), devDependency `tsx` (`npm install -D tsx`). | 5.1 |
| `tsconfig.json` | `include` gets `scripts/capture-invalid.ts`. | 5.1 |

## Components and Interfaces

### 3.1 Config (`src/floors/finale/config.ts`)

One frozen object. The numbers are the requirement values. Rank thresholds are starting values to tune after a play test.

```ts
export const FINALE_CONFIG = Object.freeze({
  // No calmSeconds. The possession starts at the later of calm.minSeconds and the finder settling (F23, F26).
  // Calm is at least calm.minSeconds and at most finder.deadlineSeconds.
  calm: { minSeconds: 8, explainAtSeconds: 0, notLiveRateLineAtSeconds: 5 },
  finder: {
    deadlineSeconds: 30, callIntervalSeconds: 1, maxInFlight: 4, queueSize: 64,
    maxConsecutiveFailures: 5, liveWaitSeconds: 5, callTimeoutMs: 10_000,
  },
  rate: { windowSeconds: 5, sampleEverySeconds: 1 },
  pulse: { amplitude: 0.06, holdSteps: 3, idleSeconds: 2 },
  glow: { rest: 0.3, peak: 1, minTransitionSeconds: 0.333, holdTicks: 6, minDwellTicks: 4 },
  lever: { holdSeconds: 2 },
  exorcism: { seconds: 2 },
  strap: { breakSeconds: 0.5 },
  badEnding: { lightsOutSeconds: 2 },
  dawn: { letterSeconds: 0.5, cuesSeconds: [0, 6, 15, 22], sign: 'FRANKENET', tickerCapacity: 12 },
  tour: { dawnScale: 0.5, grimoireAt: 3, chooseAt: 8, closeAt: 8.5, holdAt: 9, autopsyBy: 25 },
  rank: {
    exorcist: { maxMistakes: 0, maxSeconds: 360 },
    surgeon: { maxMistakes: 1, maxSeconds: 480 },
    resident: { maxMistakes: 2, maxSeconds: 600 },
  },
  trace: { width: 128, height: 64, seed: 0xf1a1, recentPulses: 8 },
  maxMistakesPerAttempt: 3,
} as const);
```

### 3.2 Ports (`deps.ts`)

```ts
export type FlashMode = 'strobe' | 'pulse';

export interface FinaleDeps {
  /** Monotonic milliseconds. performance.now in the app, a fake clock in tests. */
  now(): number;
  createStream(): RisLiveStream;                       // default: () => createRisLiveStream()
  rpki: RpkiPort;                                      // default: getRpkiValidation
  bundled: Pick<BundledLoader, 'find'>;                // default: createDefaultContext().bundled
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): FlashMode;                              // lightFlashMode(settings.get())
  judgeTour(): boolean;                                // host.judgeTour
  ui: FinaleUiPort;
  engine: {
    suspendInput(): void;                              // controller.unlock(); setEnabled(false)
    resumeInput(): void;                               // setEnabled(true)
    remountFinale(): void;                             // void engine.goTo('finale')
  };
  navigation: { returnToTitle(): void; openPossessed(): void };   // flow.returnToTitle, flow.openPossessedFromGame
  session: FinaleSession;
}

export type RpkiPort = (
  input: { asn: string | number; prefix: string },
  opts: CommonOptions,
) => Promise<TelemetryResult<RpkiValidation>>;
```

The 3D side implements this port, so the controller never imports Three.js:

```ts
export interface FinaleVisualsPort {
  pulse(update: RisUpdate, tick: number): void;        // chest, glow target, CRT spike
  setPossessed(on: boolean): void;                     // mood possessed, eyes open, wild trace
  flashChest(): void;
  drainToCalm(seconds: number): void;                  // setMood('calm', seconds)
  setEyes(open: boolean): void;
  setGlowTint(tint: 'rest' | 'cursed' | 'green'): void;
  setBreathing(speed: 'normal' | 'slow'): void;
  breakStrap(index: 1 | 2 | 3): void;
  resetStraps(): void;
  lockGrimoire(locked: boolean): void;
  lockLever(locked: boolean): void;
  lightsOut(seconds: number): void;
  setFlashMode(mode: FlashMode): void;
  setCrt(mode: 'calm' | 'wild' | 'spread'): void;
}
```

The DOM side implements this port. Every method is cheap and idempotent, and the controller calls it only when a value changed.

```ts
export interface FinaleUiPort {
  setHud(view: FinaleHudView): void;
  announce(text: string): void;                        // aria-live region, no repeat of the same phase
  openGrimoire(view: GrimoireView, h: { onChoose(c: CauseChoice): void; onClose(): void }): void;
  closeGrimoire(): void;
  showDawn(h: { onSkip(): void }): DawnHandle;         // handle.update(DawnView)
  showBadEnding(h: { onRetry(): void; onTitle(): void }): BadEndingHandle;   // handle.showButtons()
  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void;
  showAutopsy(report: AutopsyReport, h: { onCheckNetwork(): void; onTitle(): void }): void;
  dispose(): void;                                     // removes everything the Finale added
}
```

### 3.3 Phase machine (`phase.ts`)

```ts
export type FinalePhase = 'calm' | 'possession' | 'exorcised' | 'ending' | 'bad-ending' | 'unavailable' | 'autopsy';

const NEXT: Readonly<Record<FinalePhase, readonly FinalePhase[]>> = {
  calm: ['possession', 'unavailable'],
  unavailable: ['calm'],
  possession: ['exorcised', 'bad-ending'],
  exorcised: ['ending'],
  ending: ['autopsy'],
  'bad-ending': ['calm', 'possession'],
  autopsy: [],
};
export function canTransition(from: FinalePhase, to: FinalePhase): boolean;

export class PhaseMachine {
  get phase(): FinalePhase;
  /** False and no change at all when the transition is not listed. Never throws. */
  request(to: FinalePhase): boolean;
  subscribe(fn: (to: FinalePhase, from: FinalePhase) => void): () => void;
}
```

The `calm` to `possession` and `calm` to `unavailable` transitions have exactly one trigger, the `finder-settled` event (F23), and fire no earlier than `calm.minSeconds` after mount (F26). The controller stores the event in its state as `settled` (the payload included, `null` until the finder settles). A pure function decides whether the transition is due:

```ts
export type FinderSettled =
  | { kind: 'possession'; possession: Possession }      // live hit (held), or the chosen bundled snapshot
  | { kind: 'fallback-unavailable' };                    // no live hit and no valid snapshot

/**
 * Pure. The transition out of calm. `elapsedMs` is nowMs minus the mount time on the injected clock.
 * - phase is not 'calm', or settled is null: null (nothing due)
 * - elapsedMs < minMs: null (settled results are held, nothing visible)
 * - otherwise settled.kind 'possession' gives 'possession', 'fallback-unavailable' gives 'unavailable'
 */
export function calmExit(
  phase: FinalePhase, settled: FinderSettled | null, elapsedMs: number, minMs: number,
): 'possession' | 'unavailable' | null;
```

Tick rule. `FinaleController.tick` evaluates `calmExit(phase, settled, now - mountMs, calm.minSeconds * 1000)` once per tick, after `finder.tick` and after any settle callback in the same tick. The first non-null value is applied (`request(...)`, then `startPossession` or the unavailable panel) in that same tick. So the possession starts on the first tick where `settled && elapsed >= minSeconds`: exactly at the 8 s tick for a result that settled earlier, and on the settle frame for a result that settles at or after 8 s. The function has no timer, no `calmSeconds` and no `max(...)`. Because the check runs on ticks, a result held before 8 s starts the possession on the first tick at or after 8 s; the fake-clock tests step the clock to exactly 8 000 ms (tolerance 0). When the finder gives up and the snapshot is still loading, the controller sets `settled` as soon as the load resolves (same frame as the load result, never later), and the minimum applies as above.

Scope. The minimum applies to the first search of a fresh run only. `restartSearch()` (TRY AGAIN from `unavailable`) runs a new search with no minimum, because the calm already played (`unavailable` is entered only after at least 8 s, and no Possession was shown) (F26): the controller passes `minMs = 0` for it. The Judge Tour and a retry never enter this path (section 3.12).

The machine owns the phase and nothing else. Mistakes, attempts and time live in the session, so a rejected request cannot touch them (1.2). The App never reaches `autopsy` from `ending` without `showAutopsy` and `completeGame`, because the controller performs the transition and both effects in one method.

### 3.4 Pulse pipeline and rate meter

The pipeline is a private section of `FinaleController.tick`. It is the only place that calls `stream.readPulse`.

```ts
tick(nowMs: number): void {
  if (this.disposed) return;
  if (this.phase !== 'autopsy') this.readPulseOnce(nowMs);   // 2.1, 2.10
  this.sampleRate(nowMs);                                    // 1 Hz
  this.finder?.tick(nowMs);                                  // may settle: records `settled`, shows nothing (F26)
  this.showCalmLines(nowMs);                                 // CalmLineScheduler.tick, only while phase is calm
  this.advanceTimeline(nowMs);                               // calmExit rule (possession starts here), possession, ending, tour
  this.visuals.setFlashMode(this.deps.flashMode());
}

private readPulseOnce(nowMs: number): void {
  const pulse = this.stream.readPulse(nowMs);
  if (pulse === null) return;
  this.lastPulse = pulse;                                    // keeps update and provenance
  this.visuals.pulse(pulse.update, this.tickIndex);          // (a) chest, glow, CRT
  this.ticker.push(pulse.update, pulse.provenance);          // (d)
  if (pulse.provenance.badge === 'LIVE_STREAM') this.finder?.offer(pulse.update, pulse.provenance);   // (c)
}
```

The ledger (e) is updated by `sampleRate` at 1 Hz with `lastPulse.provenance`, so it does not allocate per pulse. The first pulse also adds its entry at once, so a run that ends within a second still lists the RIS source.

Update rate (3.1 to 3.4):

```ts
export interface RateSample { readonly atMs: number; readonly received: number; readonly status: RisStatus; readonly reconnects: number }

/** Null unless both samples are 'live' with the same reconnect count. Otherwise Math.round(delta * 60 / seconds), at least 0. */
export function updatesPerMinute(a: RateSample, b: RateSample, windowSeconds: number): number | null;

export class UpdateRateMeter {
  constructor(windowSeconds: number);
  /** Called at 1 Hz. Starts a window at the first live sample, closes it once windowSeconds have passed. */
  sample(s: RateSample): void;
  /** The last closed window's number, or null when the status is not live now or no window has closed. */
  value(): number | null;
}
```

Rules in code: a sample whose `status` is not `live` clears the open window and the reported value. A `live` sample with a different `reconnects` value than the window start restarts the window (the gap would undercount). A window closes at the first sample at least `windowSeconds` after its start; the next window starts at that sample and the number stays until a non-live sample. `Math.round` rounds halves up for non-negative input, which matches 3.1. The `reconnects` check is stricter than the requirement text and only discards windows, so it cannot report a wrong number.

The calm Doctor line chooses between two variants at the moment it is shown: `calm.rate` when `value()` is not null, otherwise the recorded-sample variant (3.5 and 3.6). Neither variant is shown with a number the meter did not report.

Calm line scheduling (`calmLines.ts`, F25, requirements 14.10, 3.5, 3.6). A small pure class, driven by the controller's `tick` while the phase is `calm`:

```ts
export type CalmLineId = 'calm.explain' | 'calm.rate' | 'calm.rate.recorded';

export class CalmLineScheduler {
  constructor(cfg: { explainAtSeconds: number; notLiveRateLineAtSeconds: number });
  start(nowMs: number): void;
  /** Lines due now, at most one per call, each at most once. Empty after cancel(). */
  tick(nowMs: number, rate: number | null, streamStatus: RisStatus): readonly CalmLineId[];
  /** Called when the possession starts (not when the finder settles, F26). Drops every line not yet shown; nothing is shown afterwards. */
  cancel(): void;
  readonly cancelled: boolean;
}
```

Behaviour: `calm.explain` is due at calm elapsed 0 s and always plays in full before the possession, because the calm lasts at least 8 s (F26, 14.6). `calm.rate` is due on the first tick where `rate !== null` (the meter needs a live window of at least `rate.windowSeconds`, so with a live stream it appears at about 5 s after mount, inside the 8 s minimum). If the stream is not `live` when calm elapsed reaches `notLiveRateLineAtSeconds` (5 s) and the meter has no number, `calm.rate.recorded` (the recorded-sample variant) is due instead. At most one of the two rate lines is ever shown. Once `cancel()` has run (the possession started), every pending line is dropped and `tick` returns `[]`; the controller also calls `subtitles.clear()` for a calm line still on screen when the possession line is shown (14.10). A confirmation before 8 s is held and does not cancel anything, so both calm lines can play. The rate line can still be missing when the meter has no number and the stream is live but the window has not closed by the time the possession starts (possible only if the possession starts before the 5 s window closes, which the 8 s minimum prevents for a live stream); then the line is simply never shown. No number is invented to fill the gap.

### 3.5 Candidates and the finder

**Candidate_Rules, stated once (F24, requirements 4.2 to 4.5, 5.1).** The whole rule set lives in `src/floors/finale/candidateRules.ts`. The Possession_Finder and `scripts/capture-invalid.ts` both import this one file. No other file contains the rules. The module imports `parseCidr` and `isGloballyRoutable` from `src/adapters/normalize/` with the repo's normal extensionless relative imports; both the app (Vite) and the script (`tsx`) resolve them.

```ts
// src/floors/finale/candidateRules.ts
import { parseCidr } from '../../adapters/normalize/cidr';
import { isGloballyRoutable } from '../../adapters/normalize/ip';

/** Short description, printed by the capture script and shown in tests. */
export const CANDIDATE_RULES: string =
  'Skip updates with originAsn null (AS_SET). Canonical prefix via parseCidr. Skip when the address part ' +
  'is not globally routable. Dedupe on `${asn}|${prefix}`. Queue of at most queueSize, newest first, deterministic, no randomness.';

/** Structural subset of RisUpdate that the rules read. */
export interface CandidateSource { readonly originAsn: number | null; readonly announced: readonly string[] }

export interface CandidateCore { readonly asn: number; readonly prefix: string; readonly key: string }

/** Rules 4.2 to 4.4 for one update. Empty when originAsn is null. Withdrawn prefixes are never read. */
export function extractCandidates(update: CandidateSource): CandidateCore[];

/** Rule 4.5. Generic so the finder can queue its own wrapper (candidate core plus update and provenance). */
export class CandidateQueue<T extends { readonly key: string }> {
  constructor(capacity: number);
  /** False for a duplicate of a queued or already taken key. Drops the oldest entry when full. */
  add(c: T): boolean;
  /** Newest first, each entry at most once. */
  take(): T | null;
  get size(): number;
}
```

Rule details: `originAsn === null` gives `[]` and is not a failure (4.2). Each `announced` prefix goes through `parseCidr` (canonical text is `value.canonical` on an `ok` result); a failed parse, or a false `isGloballyRoutable(canonical.split('/')[0])`, skips it (4.3). The key is `${asn}|${prefix}`. The queue remembers every key it has handed out, so a prefix announced again later is not checked twice (4.4). The `seen` set is bounded by the 30 s deadline (at most about 120 pulses; the capture script is bounded by its own deadline and 1 call per second). Order is a pure function of the input order, with no `Math.random()` (4.5).

The finder wraps the core: `FinderCandidate = CandidateCore & { update: RisUpdate; provenance: Provenance }`, queued in `CandidateQueue<FinderCandidate>`.

**How the script uses the rules (F24, F27).** `scripts/capture-invalid.ts` imports `CANDIDATE_RULES`, `extractCandidates` and `CandidateQueue` from `../src/floors/finale/candidateRules` and `parseRisUpdate` from the adapters, with the repo's normal extensionless imports. `tsx` resolves them, so the script needs no loader code. Details are in section 3.7.

```ts
export type FinderOutcome =
  | { kind: 'accepted'; candidate: FinderCandidate; validation: RpkiValidation; provenance: Provenance }
  | { kind: 'gave-up'; reason: 'deadline' | 'failures' | 'no-live' };

export class PossessionFinder {
  constructor(opts: {
    config: FinderConfig; rpki: RpkiPort; onSettled(o: FinderOutcome): void;
  });
  start(nowMs: number): void;
  offer(update: RisUpdate, provenance: Provenance): void;          // LIVE_STREAM only, others ignored (4.1)
  setStreamStatus(status: RisStatus): void;
  tick(nowMs: number): void;
  stop(): void;                                                    // aborts every call, bumps the generation
  readonly state: 'idle' | 'searching' | 'accepted' | 'gave-up' | 'stopped';
  readonly callsStarted: number;
}
```

`tick(now)` in order:

1. Not `searching`: return.
2. `now - startMs >= deadlineSeconds * 1000`: abort, give up (`deadline`).
3. Stream status is not `live` and `now - startMs >= liveWaitSeconds * 1000` and no call has ever been started: give up (`no-live`). Until the stream is live, no call starts (4.10).
4. If `now - lastCallStartMs >= callIntervalSeconds * 1000`, `inFlight < maxInFlight` and the queue has a Candidate: take it and start `rpki({ asn, prefix }, { preferLive: true, initiator: 'floor', timeoutMs, signal })` with this call's `AbortController`. Record `lastCallStartMs = now` (4.6, 4.7). At most one call starts per tick, so the gap is never below one interval.

A call result is handled as `settle(generation, call, result)`:

- Generation differs from the current one, or the finder is not `searching`: ignore (4.14). Nothing reaches the ledger.
- `ok: false`, or a thrown error that was not caused by `stop()`: `consecutiveFailures++`. At `maxConsecutiveFailures`: abort the rest and give up (`failures`) (4.9).
- `ok: true`: reset `consecutiveFailures` to 0. If `validation.state === 'Invalid'` and `provenance.badge === 'LIVE_STREAM'` and `validation.asn === candidate.asn` and `validation.prefix === candidate.prefix`: accept, abort the others, stop starting calls, report exactly once (4.11). Any other result is dropped (4.12).

The `asn` and `prefix` equality check is a guard. The adapter already refuses payloads for another query, so it never fails in practice. `preferLive: true` still allows a fall back to cache or a bundled file inside the adapter, and those results carry `CACHED_SNAPSHOT`, so they are dropped by the badge test.

On `accepted`, the controller builds the Possession and keeps it as `heldPossession` until the possession starts. The two ledger entries (RIPEstat `provenance`, and the Candidate's RIS `provenance`, 4.15) are added in `startPossession`, so a held Possession leaves no visible trace before 8 s.

Settling and possession start (F23, F26, 1.3 to 1.5, 4.16, 4.17). `onSettled` is called exactly once, from inside `tick` or from a call completion. The controller does not start the possession inside the callback. It records the result as `settled` and the next check (in the same call when already past 8 s) applies the tick rule of section 3.3:

- `accepted`: build the Possession and store `settled = { kind: 'possession', possession }` and `heldPossession`. Nothing visible happens before the possession starts. The finder has already stopped and aborted the other calls, so nothing else is in flight.
- `gave-up` (`deadline`, `failures` or `no-live`): store `settled = { kind: 'fallback' }`. When the possession is due, `chooseSnapshot` on the already loaded list gives either `startPossession(bundled)` or the `unavailable` phase. If the snapshot load has not finished, the controller keeps `pendingGiveUp` and completes it on the frame the load resolves, or on the frame the minimum calm ends, whichever is later.

The two bounds are the only timing rules. The Calm_Phase is at least `calm.minSeconds` (8 s) and at most `finder.deadlineSeconds` (30 s). With fake ports and the injected clock: a confirmation at `t < 8 s` starts the possession at exactly 8 s; a confirmation at `t >= 8 s` starts it on the confirmation frame; a never-confirming finder gives up at exactly `start + 30 000 ms` (tolerance 0) and the possession starts on that tick with the snapshot; an early give-up before 8 s starts it at 8 s with the snapshot.

### 3.6 Possession model (`possession.ts`)

```ts
export type PossessionOrigin = 'live' | 'bundled';
export type CauseChoice = 'wrong-origin' | 'too-specific';

export interface Possession {
  readonly origin: PossessionOrigin;
  readonly asn: number;                         // the announcing origin, equals validation.asn
  readonly prefix: string;                      // canonical, equals validation.prefix
  readonly announcedLength: number;             // parseCidr(prefix).length
  readonly cause: InvalidCause;                 // validation.invalidCause, never derived
  readonly validation: RpkiValidation;
  readonly roa: RoaRecord | null;               // chosen by the cause rule below
  readonly extraRoas: number;                   // validation.roas.length - 1, at least 0
  readonly rpkiProvenance: Provenance;
  readonly ris: { readonly update: RisUpdate; readonly provenance: Provenance };
}

/** Null unless state is Invalid, asn matches originAsn and the announced list contains the prefix. */
export function buildPossession(i: {
  origin: PossessionOrigin; validation: RpkiValidation; rpkiProvenance: Provenance;
  update: RisUpdate; risProvenance: Provenance;
}): Possession | null;

export function causeOfChoice(c: CauseChoice): 'unauthorized-origin-asn' | 'max-length-violation';
export function judgeCause(p: Pick<Possession, 'cause'>, choice: CauseChoice): boolean;
```

`judgeCause`: when `cause === 'unspecified'` it returns `true` for both choices and never looks at lengths or ASNs (7.3, 7.5). Otherwise `true` iff `causeOfChoice(choice) === cause`.

ROA choice (8.10): for `unauthorized-origin-asn` the first ROA with `verdict === 'invalid_asn'`; for `max-length-violation` the first with `invalid_length`; for `unspecified` the first ROA. If no ROA has the wanted verdict, the first ROA in the list is used (a real record, never a default). No ROA at all gives `null`.

```ts
export function causeWords(c: InvalidCause): string;   // 'unauthorized origin ASN' | 'maxLength violation' | 'cause not reported'

export interface GrimoirePages {
  readonly roa: {
    readonly notReported: boolean;                      // roa === null
    readonly prefix: string | null;                     // roa.prefix as reported
    readonly authorizedAsn: string | null;              // 'AS13335'
    readonly maxLength: string | null;                  // '/24'
    readonly moreCount: number | null;                  // extraRoas when above 0 ('and N more')
    readonly provenance: Provenance;                    // rpkiProvenance
  };
  readonly announcement: {
    readonly prefix: string; readonly asn: string; readonly length: string;   // '1.1.1.0/25', 'AS13335', '/25'
    readonly provenance: Provenance;                    // ris.provenance
  };
  readonly causeNote: string | null;                    // 'cause not reported' for unspecified
}
export function grimoirePages(p: Possession): GrimoirePages;
```

`grimoirePages` copies fields and applies `formatAsn` and `formatLength`. It does no arithmetic other than `extraRoas`, which is `roas.length - 1`. Property 8 checks that every value in the result equals a formatted field of the Possession.

### 3.7 Snapshot and capture script

File shape (the existing `SnapshotFile` with a structured `raw`):

```json
{
  "name": "finale-possession-beacon-invalid-asn",
  "source": "https://stat.ripe.net/data/rpki-validation/data.json?resource=AS12654&prefix=93.175.147.0%2F24&sourceapp=frankenet",
  "capturedAt": "2026-11-18T13:25:32.113Z",
  "provenance": "CACHED_SNAPSHOT",
  "raw": {
    "rpki": { "...untouched RIPEstat rpki-validation body..." },
    "routing": { "source": "https://stat.ripe.net/data/looking-glass/data.json?resource=93.175.147.0%2F24&sourceapp=frankenet", "capturedAt": "2026-11-18T13:25:29.311Z", "response": { "...untouched RIPEstat looking-glass body..." } }
  }
}
```

(F28) The bundled Possession is the RIPE NCC RPKI test beacon 93.175.147.0/24, a permanent and deliberately Invalid announcement (https://ris.ripe.net/docs/routing-beacons, section "Resource Certification (RPKI) Routing Beacons"; it has no announce or withdraw schedule). The values above are the real capture: observed origin AS12654 (48 collector peers), ROA for AS196615, `invalid_asn`. `capturedAt` of the file is the `rpki-validation` response time. `routing.capturedAt` is the `looking-glass` response time. Only the `invalid_asn` snapshot is bundled; an `invalid_length` Possession can only come from a live find. The file is named `<stamp>__<name>.json` where `<stamp>` is `capturedAt` with `:` and `.` replaced by `-`, which is what `nameFromFileName` and the Vite glob (`data/cache/**/*.json`) already expect. A Node run reads the same files through `bundled.node.ts`.

```ts
export interface PossessionSnapshot {
  readonly name: string;
  readonly validation: RpkiValidation;
  readonly update: ObservedAnnouncement;     // { originAsn, announced: [prefix] } from the looking-glass response
  readonly rpkiProvenance: Provenance;        // { badge: 'CACHED_SNAPSHOT', source: file.source, capturedAt: file.capturedAt }
  readonly risProvenance: Provenance;         // { badge: 'CACHED_SNAPSHOT', source: routing.source, capturedAt: routing.capturedAt }
  readonly beacon: boolean;                   // the prefix is a listed RIPE NCC RPKI test beacon
}
export type SnapshotProblem = { code: string; message: string };

export const POSSESSION_SNAPSHOT_NAMES = ['finale-possession-beacon-invalid-asn'] as const;
export const RPKI_TEST_BEACONS: readonly { prefix: string; cause: InvalidCause }[];   // 93.175.147.0/24, unauthorized-origin-asn
export function observedOrigin(body: unknown, prefix: string): Result<{ originAsn: number; peers: number }, SnapshotProblem>;

export function validatePossessionSnapshot(file: SnapshotFile): Result<PossessionSnapshot, SnapshotProblem>;
export function loadPossessionSnapshots(b: Pick<BundledLoader, 'find'>): Promise<PossessionSnapshot[]>;
export function chooseSnapshot(valid: readonly PossessionSnapshot[], lastCause: InvalidCause | null): PossessionSnapshot | null;
```

`validatePossessionSnapshot` (5.6, 5.7), all must hold, otherwise an error and no value is used:

1. `provenance === 'CACHED_SNAPSHOT'`, `isIsoUtc(capturedAt)`, non-empty `source`.
2. `raw` is an object with `rpki` (object) and `routing` (`source` non-empty string, `capturedAt` ISO UTC, `response` the looking-glass body).
3. `rpki.data.resource` goes through `normalizeAsn` and `rpki.data.prefix` through `parseCidr`. These two values are the "requested" pair for `parseRpkiValidation(rpki, { asn, prefix })`. It must succeed and `state === 'Invalid'`.
4. `observedOrigin(routing.response, prefix)` succeeds (status `ok`; at least one collector peer carries the canonical prefix; every such peer has the same single origin ASN, parsed with `normalizeAsn`), and the origin equals `asn`.
5. If the prefix is in `RPKI_TEST_BEACONS`, the validation's `invalidCause` equals the listed cause, otherwise the snapshot is rejected. `beacon` is true exactly when the prefix is listed.

`loadPossessionSnapshots` asks `find` for each name (the loader returns the newest file per name), validates each, and returns the valid ones in the order of `POSSESSION_SNAPSHOT_NAMES`. A name whose newest file is invalid is skipped; older files of the same name are not tried because `find` returns only the newest. A loader that rejects gives an empty list. `chooseSnapshot` is deterministic: with two valid snapshots, it takes the first whose `validation.invalidCause` differs from `lastCause`; otherwise the first valid one; `null` when the list is empty. `lastCause` comes from `session.lastBundledCause`, which survives `session.reset()`, so a second run in the same page alternates between Wrong Origin and Too Specific.

Capture script `scripts/capture-invalid.ts` (output style of `capture-fixtures.mjs`: `SAVED` and `FAILED` lines, `process.exit` code). It uses Node's global `fetch` against RIPEstat only (no RIS Live, no WebSocket), and it must compile under strict mode with the repo's `types: ["vite/client", "node"]`. `tsx` is used by this one script only and is not part of the app bundle. Terminal use stays inside the workflow rule (npm, npx, node, and a few git commands): `npx tsx` fits it.

- Usage: `npm run invalid:capture` (no arguments). New `package.json` script `"invalid:capture": "npx tsx scripts/capture-invalid.ts"`, and `tsx` added as a devDependency with `npm install -D tsx` (F27). `tsconfig.json` `include` gets `scripts/capture-invalid.ts`, so `npm run typecheck` checks the script.
- Imports: `parseRpkiValidation` from the adapters, and `POSSESSION_SNAPSHOT_NAMES`, `RPKI_TEST_BEACONS` and `observedOrigin` from `../src/floors/finale/snapshot`, with the repo's normal extensionless relative imports (`tsx` resolves them). It calls `setDefaultAutoSelectFamilyAttemptTimeout(1000)` from `node:net` at the top (F28, and the entry in `docs/AGENT_CATCHES.md`). It contains no Candidate_Rules copy and no RIS Live code.
- Step 1, routing: GET `https://stat.ripe.net/data/looking-glass/data.json?resource=<beacon prefix>&sourceapp=frankenet`. `observedOrigin` reads the origin from the `rrcs[].peers[].asn_origin` of the peers whose `prefix` is the beacon. No peer, an unreadable origin or disagreeing origins: stop with the reason, write nothing.
- Takes the newest frame at most once per 250 ms (the same cap as the game), parses it with the adapter `parseRisUpdate`, and applies the Candidate_Rules (4.2 to 4.5, requirement 5.1) by calling `extractCandidates` and a `CandidateQueue` with capacity `FINALE_CONFIG.finder.queueSize` from the shared module. The script imports `FINALE_CONFIG` from `src/floors/finale/config` for `queueSize`.
- Step 2, validation: GET `https://stat.ripe.net/data/rpki-validation/data.json?resource=AS<observed origin>&prefix=<prefix>&sourceapp=frankenet` (60 s timeout). The origin is never assumed. The result must parse with `parseRpkiValidation` as `Invalid` with the beacon's documented Cause (`invalid_asn`); otherwise stop with the reason and write nothing.
- Writes the file shape above (both untouched bodies, each with its own source and `capturedAt`) and prints `SAVED  <path> (AS<origin> <prefix>, <cause>)`. Exit code 0 on success, 1 otherwise. It writes nothing that did not come from a response.
- Single source (requirement 5.1, F24): the Candidate_Rules stay in the finder only. A required-test companion (Property 3) reads `scripts/capture-invalid.ts` as text (no execution, no network, no `tsx` in the test) and checks that it contains no copy of the rules (no `isGloballyRoutable` definition, no `BlockList`, no `${asn}|${prefix}` key construction, no queue or `seen` set) and no RIS Live code (no `WebSocket`, no `ris_subscribe`), and that it calls `setDefaultAutoSelectFamilyAttemptTimeout`.

### 3.8 Session, ledger and autopsy

```ts
export interface FinaleSession {
  runStartMs: number | null;            // first mount, monotonic
  mistakes: number;                     // cumulative, +1 per wrong try
  attempts: number;                     // starts at 1 on the first mount
  failedAttempts: number;               // bad endings recorded
  possession: Possession | null;
  readonly ledger: DataLedger;
  completeCalled: boolean;              // completeGame exactly once
  lastBundledCause: InvalidCause | null;   // not cleared by reset()
  reset(): void;                        // new run: everything but lastBundledCause
}
```

```ts
export interface LedgerEntry { readonly source: string; readonly badge: ProvenanceBadge; readonly capturedAt: string; readonly note?: string }

export class DataLedger {
  /** False for an entry with an empty source or a capturedAt that is not ISO 8601 UTC. */
  add(e: LedgerEntry): boolean;
  /** One entry per source, newest capturedAt wins (ties keep the earlier), insertion order of first sight. */
  entries(): readonly LedgerEntry[];
  clear(): void;
}
export function ledgerEntryOf(p: Provenance): LedgerEntry;
```

What counts as used (12.7). An entry is added only at these points:

| Source | When | Badge |
|---|---|---|
| RIS Live (or its replay) | first pulse, then at 1 Hz with the latest pulse provenance | the pulse provenance (`LIVE_STREAM` live, `CACHED_SNAPSHOT` replay) |
| RIPEstat result | the finder accepts a live Possession | `LIVE_STREAM` |
| RIS update of the Possession | same moment | `LIVE_STREAM` |
| Bundled snapshot (RIPEstat part) | the snapshot is chosen as the Possession | `CACHED_SNAPSHOT` with the file's `source` and `capturedAt` |
| Bundled snapshot (RIS part) | same moment | `CACHED_SNAPSHOT` with `ris.source` and `ris.capturedAt` |

A discarded RIPEstat result, a snapshot that failed validation and a snapshot that was loaded but not chosen add nothing (4.12, 5.7).

```ts
export type Rank = 'Intern' | 'Resident' | 'Surgeon' | 'Exorcist';
/** Null for the Judge Tour. Otherwise the highest rank whose thresholds both hold, Intern when none. */
export function rankFor(i: { mistakes: number; seconds: number; judgeTour: boolean }, cfg?: RankConfig): Rank | null;

export interface AutopsyReport {
  readonly runTime: string;                                     // formatRunTime(ms)
  readonly mistakes: { prologue: null; floor1: null; floor2: null; finale: number };   // null prints "not recorded yet"
  readonly rank: Rank | null;
  readonly judgeTour: boolean;
  readonly possessionNote: string | null;                       // bundled possession: CACHED_SNAPSHOT and capturedAt
  readonly rows: readonly { source: string; badge: ProvenanceBadge; label: 'LIVE' | 'CACHED' | 'GHOST'; capturedAt: string }[];
}
export function buildAutopsyReport(i: { session: FinaleSession; nowMs: number; judgeTour: boolean }): AutopsyReport;
```

`rows` are `session.ledger.entries()` mapped one to one with `toDataMode`. `formatRunTime(ms)` is `m:ss` with unpadded minutes that may exceed 59, seconds `00` to `59`, and `0:00` for negative or non-finite input. Rank order from the top: Exorcist, Surgeon, Resident, Intern. Because each lower rank has looser thresholds, a worse mistake count or time never gives a higher rank.

### 3.9 Hold tracker and interaction (`src/engine/hold.ts`, `interaction.ts`)

```ts
export type HoldEvent = 'none' | 'start' | 'progress' | 'cancel' | 'complete';

export interface HoldInput {
  readonly dt: number;            // raw frame delta, clamped here to maxDelta
  readonly pressed: boolean;      // first non-repeat keydown seen since the last step
  readonly keyHeld: boolean;
  readonly targeted: boolean;     // the crosshair is on this Interactable
  readonly allowed: boolean;      // pointer locked, controller enabled, interactable not locked
  readonly holdSeconds: number;
}

export class HoldTracker {
  constructor(maxDelta?: number);       // default CONFIG.player.maxDelta (0.05)
  step(i: HoldInput): HoldEvent;        // no allocation
  readonly heldSeconds: number;
  readonly progress: number;            // 0..1
  readonly active: boolean;
  reset(): void;
}
```

Behaviour of `step`:

- Idle: `pressed && keyHeld && targeted && allowed` starts the hold (`start`, held 0). A locked Interactable never gets `allowed`, so E presses leave the tracker at 0 (9.1).
- Active: if `!keyHeld || !targeted || !allowed` then `cancel` and reset to 0 on this same frame. Otherwise add `Math.min(Math.max(dt, 0), maxDelta)` and return `progress`, or `complete` once `heldSeconds >= holdSeconds`. A frame stall of 1 s adds 0.05 s (9.3).
- After `complete` the tracker resets to 0 and ignores input until the key is released (`keyHeld` false), so one continuous press counts one try (9.6).

`InteractionSystem` keeps one `HoldTracker`, a `holdTarget`, and a `holdPress` flag. In `pressE(repeat)`, when the target has a valid `holdSeconds` (`validHoldSeconds`), it sets `holdPress = true` and does not emit `interact`; any other target keeps the old path (16.6). In `update(dt)`, after the ray cast, it steps the tracker with the current target, `eKey.isHeld`, and `allowed = isLocked() && isEnabled() && !target.locked`, then emits the matching event with a reused payload object (`{ name, progress }` is mutated, listeners must not keep it). The HUD prompt for the lever comes from the Interactable: `prompt` is `PROMPTS.pullLever`, `lockedPrompt` is `PROMPTS.leverLocked` ("Choose why the route is cursed first"). The Grimoire uses `PROMPTS.grimoireLocked` ("The book will not open yet"). The hold bar lives in the Finale HUD, fed by `hold-progress` and cleared by `hold-cancel` and `hold-complete`.

The Judge Tour script drives its own `HoldTracker` instance with `pressed: true, keyHeld: true, targeted: true, allowed: true`, one step per tick with `dt` from the injected clock. It is the same class and the same rules, not a copy.

### 3.10 Engine seams

`Engine.pause()` cancels the frame, sets `paused`, calls `hudView.setHidden(true)` and records the time of the last frame. `resume()` clears `paused`, sets `last = null`, and `hudView.setHidden(false)`. On the first frame after a resume the engine adds the pause length to `pausedTotalMs`, and the clock ticks with `now - pausedTotalMs`, so elapsed time has no jump (16.9). `scheduleFrame` refuses while paused. `unmountFloor()` is `sceneManager.unmountCurrent()` followed by `interaction` reset. `dispose()` is unchanged.

`Controller.unlock()` releases pointer lock. The Grimoire uses `unlock()` then `setEnabled(false)` on open and `setEnabled(true)` on close, so the pointer stays unlocked until the player clicks the canvas (8.3, 8.7).

`LightingRig`:

```ts
export type Mood = 'calm' | 'possessed';
setMood(mood: Mood, transitionSeconds = 0): void;
fadeLights(level: number, seconds: number): void;        // 0..1, multiplies every light, flicker included
setFlashMode(mode: 'strobe' | 'pulse'): void;
get moodBlend(): number;                                 // 0 calm, 1 possessed
```

At `build` the rig remembers the base colours (candles `amberCandle`, rim `CONFIG.lighting.rimColor`, hemisphere sky `bone` and ground `bruisedPurple`). Possessed colours: candles and rim lerp toward `PALETTE.cursedRed`, hemisphere toward `PALETTE.driedBlood`. The colours are `lerp(base, tint, blend * throb)`. Intensities are not changed by the mood, so the 8 point light and 6.4 limits hold. `setMood(m, 0)` sets the blend and writes the colours at once (the same frame). With `transitionSeconds > 0` the rig stores a start time on the next `update(clockTime)` and moves the blend linearly; it reaches the target exactly at `start + seconds`, so the red drain is done 2 s after the phase change (6.6). Throb (pure, exported for tests):

```ts
/** 1 is full tint. strobe: square wave 1.5 Hz (3 changes per second). pulse: stepped sine at 1 Hz. */
export function moodThrob(tick: number, mode: 'strobe' | 'pulse'): number;
```

`strobe` returns 1 for 4 ticks and 0.6 for 4 ticks (period 8 ticks, 1.5 Hz). `pulse` returns `0.8 + 0.2 * sin(2π tick / 12)`, one cycle in 12 ticks. `update` applies the throb only while the blend is above 0. In `fadeLights` the multiplier is applied to `intensity` after the flicker factor, so the candle flicker cannot undo a lights-out.

### 3.11 The floor (`index.ts`, `visuals.ts`, `layout.ts`)

New layout props (plain data, tested in `node`). Positions use the existing monster (centre `[0, 1.3, 0]`, size `[0.7, 0.6, 2.0]`, table top at 1.0).

| Prop | Kind | Notes |
|---|---|---|
| `strap-1`, `strap-2`, `strap-3` | box across the monster at z = -0.6, 0, 0.6 | `hero: false`, `solid: false`, no prompt |
| `monster-eye-l`, `monster-eye-r` | small boxes on the head end (z = -0.95) | `hero: false` |
| `crt-screen` | thin box in front of the CRT, `[1, 1.6, 0.6]` block at `[-3, 0.8, -5.7]`, screen at z = -5.38 | carries the `DataTexture`, `hero: false` |
| `grimoire` | existing | gains `locked: true`, `lockedPrompt: PROMPTS.grimoireLocked` |
| `exorcism-lever` | existing | gains `locked: true`, `lockedPrompt: PROMPTS.leverLocked`, `holdSeconds: FINALE_CONFIG.lever.holdSeconds` |

`mount(scene, ctx)`:

1. Build the room, props, instanced racks and cables as today (`BlockBuilder`). The `rack-cables` material is created with `ctx.clay({ color: cable, emissive: 0x000000 })` and kept as the single glow material (F9).
2. Build straps (shared box geometry per size), eyes (one shared clay material, emissive toggled), and `crt-screen`: `ctx.clay({ map })` where `map` is `ctx.scope.texture(new THREE.DataTexture(buffer, 128, 64, RGBAFormat))` with `NearestFilter`, no mipmaps, `needsUpdate = true`. The same texture is also set as `emissiveMap` with white emissive, so the screen glows. Textures: shared bump map plus this one, 2 of 3 (16.14).
3. Without deps, stop here and install the greybox lever stub (F3).
4. With deps: create `FinaleVisuals`, the `FinaleController`, register `ctx.events.on('interact')` (for `grimoire`), `hold-start`, `hold-progress`, `hold-cancel`, `hold-complete` (for `exorcism-lever`), and an Escape listener through `ctx.scope.listener(document, 'keydown', ...)` that calls `controller.skipTour()`. Call `controller.mount()`.

`update()` calls `controller.tick(deps.now())`, then `visuals.update(clock.time, tickIndex)`. `dispose()` calls `controller.dispose()` then the event removers and `scope.disposeAll()`. The controller closes the stream, so the order guarantees no pulse is read after the scope is gone.

`FinaleVisuals` per frame, only when the stop-motion tick changed (12 Hz): chest scale (`chestScale`), glow level (`glowStep`) written to the cable material's `emissive`, CRT trace redraw and `texture.needsUpdate`, strap break animation, eye emissive. All animation reads the Stop_Motion_Clock time; noise uses `hash32` and `mulberry32` with the config seeds.

```ts
// glow.ts
export interface GlowState { value: number; dir: -1 | 0 | 1; ticksSinceFlip: number; ticksSincePulse: number }
export function targetGlow(s: GlowState, cfg: GlowConfig): number;                 // peak while ticksSincePulse < holdTicks, else rest
export function glowStep(s: GlowState, target: number, cfg: GlowConfig, fps: number): GlowState;
/** value moves at most (peak - rest) / ceil(minTransitionSeconds * fps) per tick (4 ticks, 333 ms).
    A direction reversal is allowed only when ticksSinceFlip >= minDwellTicks; otherwise the value holds. */
export function chestScale(update: RisUpdate | null, ticksSincePulse: number, idleTicks: number, reducedMotion: boolean, tick: number): number;
```

With `minDwellTicks = 4` and 12 ticks per second, flips are at least 4 ticks apart, so a window of 12 ticks holds at most 3 flips (2.7, 15.4). `chestScale` returns 1 under reduced motion (2.8), `1 ± amplitude` for `holdSteps` ticks after a pulse (up when the update announces a prefix, down for a withdrawal-only update), 1 until `idleSeconds`, then the existing `chestPulse(clock.time, reducedMotion)` resting breath (2.4). With reduced motion the cable glow still shows (2.8).

CRT trace (`trace.ts`):

```ts
export type TraceMode = 'calm' | 'wild' | 'spread';
/** Writes RGBA bytes for one frame. Same (seed, tick, mode, pulses) gives identical bytes. Reuses `out`. */
export function renderTrace(out: Uint8Array, w: number, h: number, tick: number, mode: TraceMode, pulseTicks: ArrayLike<number>, pulseCount: number): void;
```

Colours from the palette (amber trace on charcoal-purple, red in `wild`). Noise from `hash32(seed, tick, x)`. The last 8 pulse tick indices make real spikes in the trace, so the heartbeat shows real updates. All writes stay within `[0, 255]` and within `w * h * 4` bytes.

Strap break (stepped over `strap.breakSeconds`): the strap rotates and drops in 6 ticks, then hides. Reduced motion hides it in one step. Break order is fixed `strap-1`, `strap-2`, `strap-3` (9.7). Retry rebuilds the floor, so straps are whole again (1.8).

### 3.12 The controller (`controller.ts`)

```ts
export class FinaleController {
  constructor(deps: FinaleDeps, visuals: FinaleVisualsPort);
  get phase(): FinalePhase;
  mount(): void;
  tick(nowMs: number): void;
  openGrimoire(): void;                         // from interact 'grimoire' and from the tour
  closeGrimoire(): void;
  chooseCause(choice: CauseChoice): void;       // stores, unlocks the lever, tour and player share it
  onHold(ev: { kind: 'start' | 'progress' | 'cancel' | 'complete'; progress?: number }): void;
  retry(opts?: { keepPossession?: boolean }): void;
  skipTour(): void;                             // Escape or SKIP in the tour: jump to the Autopsy
  skipEnding(): void;                           // SKIP in the dawn
  restartSearch(): void;                        // TRY AGAIN in unavailable
  dispose(): void;
}
```

`mount()`:

1. If `session.runStartMs === null`, set it to `now()` and `attempts = 1`. Otherwise the controller is a retry or a remount and `session.attempts` was already increased by `retry()`.
2. Create the stream with `deps.createStream()` and `start()` it. Create `PhaseMachine` at `calm`. Announce `calm`. Lock grimoire and lever. Send the first HUD view.
3. If `session.possession` exists (retry, F20, F26): skip the Calm_Phase and the minimum. On the first `tick` after the remount, `request('possession')` and the possession sequence run. No finder, no calm lines.
4. Judge Tour: start the snapshot load only. No finder, no Calm_Phase, no minimum, no RIPEstat call (13.1). When the snapshot loads, `startPossession()` runs and the tour runner starts with `startMs = now`. No valid snapshot: `unavailable` and no script (13.6).
5. Normal: store `mountMs = now`. Start the finder at once (`start(now)`, 4.16). In parallel `loadPossessionSnapshots(bundled)` fills `snapshotResult`. Start the `CalmLineScheduler` (`start(now)`); its lines are shown from `tick` while the phase is `calm` (section 3.4). The only calm timer is the `calmExit` rule of section 3.3 on the injected clock; there is no `setTimeout`.

Settling (1.3 to 1.5, 4.11, 4.17, F23, F26). The finder's `onSettled` callback does not leave `calm` by itself. It only records the result, and the `calmExit` rule of section 3.3 leaves `calm` on the first tick where `settled && elapsed >= calm.minSeconds`:

- `accepted` (live Invalid with `LIVE_STREAM`): `buildPossession`, store `heldPossession = p` and `settled = { kind: 'possession', possession: p }`. Nothing visible happens: no HUD, no ledger entry, no Doctor line, no mood change. Before 8 s the calm lines keep playing; at or after 8 s, `calmExit` returns `'possession'` on the same tick (the confirmation frame) and `startPossession(p)` runs (1.5).
- `gave-up` (deadline, 5 consecutive failures, or stream not live within 5 s): take the loaded snapshot list through `chooseSnapshot`. A chosen snapshot gives `settled = { kind: 'possession', possession: bundled }`; none gives `settled = { kind: 'fallback-unavailable' }`. If the snapshot load is still pending, the controller stores `pendingGiveUp` and sets `settled` on the frame the load resolves. A give-up before 8 s therefore waits for 8 s. At the 30 s deadline `elapsed >= 8 s` already holds, so the possession (or the unavailable panel) starts on the give-up tick.
- If `buildPossession` returns null for an accepted result, the result is treated as not accepted and the search continues until the deadline (Error Handling).

The Calm_Phase is at least `calm.minSeconds` (8 s) and at most `finder.deadlineSeconds` (30 s). On the injected clock with fake ports that resolve at once: a confirmation at `t < 8 s` starts the possession at exactly 8 s; a confirmation at `t >= 8 s` starts it on the confirmation frame; a finder that never confirms gives up and the possession starts exactly at `start + 30 000 ms` (tolerance 0) with the snapshot; an early give-up before 8 s starts it at 8 s with the snapshot (or the unavailable panel).

`startPossession(p)`: `calmLines.cancel()` and `subtitles.clear()` for a calm line still on screen (14.10); `heldPossession = null`; `session.possession = p`; when `p.origin === 'bundled'` store `session.lastBundledCause`; add the ledger entries; `visuals.setPossessed(true)` (mood, eyes, CRT wild, chest flash, glow tint `cursed`); unlock the grimoire; HUD alert `RPKI STATE: INVALID (CURSED) - <causeWords>` with the `CACHED` tag for a bundled Possession; show the possession line and, for a bundled one, the recorded-capture line. All in one call, so they happen in the same frame as the phase change (6.1).

`openGrimoire()`: only in `possession`. Calls `deps.engine.suspendInput()`, `ui.openGrimoire(view, handlers)` where `view` has `grimoirePages(p)`, the footer text, and `highlight` (the correct choice, only while the Judge Tour runs). Shows `grimoire.open` once per opening (14.7).

`onHold({ kind: 'complete' })` runs `completeTry()`:

```
if phase != 'possession' or chosen == null: ignore
correct = judgeCause(possession, chosen)
if correct:
   request('exorcised'); visuals.drainToCalm(2); HUD "ROUTE REJECTED BY ROV"; lever stays locked
   show exorcism line + still-invalid sentence; after drainSeconds: request('ending') and start the dawn
else:
   session.mistakes += 1; attemptMistakes += 1
   visuals.breakStrap(attemptMistakes); chosen = null; lockLever(true)
   show wrong line + hint (each filled through the Token_Guard)
   if attemptMistakes == 3: request('bad-ending'); lights out; failedAttempts += 1 once
```

The cumulative `session.mistakes` already holds the three Mistakes of a bad ending, so the Autopsy counts them exactly once (10.8). `failedAttempts` is separate and guarded by a per-attempt flag.

`advanceTimeline` also runs: the 2 s drain to `ending` (non-tour), the dawn state from `dawnState(elapsed, scale, reducedMotion)` pushed to `DawnHandle.update`, the `0:22` cue to `showAutopsy`, the bad ending lights-out timer (`lightsOutSeconds`, then `handle.showButtons()` and the bad-ending line once), and the tour runner. `reachAutopsy()` performs `request('autopsy')`, builds the report, calls `ui.showAutopsy`, and calls `ctx.completeGame()` once, guarded by `session.completeCalled` (12.1). `completeGame` is passed in as `deps.completeGame` by the floor (the floor's `ctx.completeGame`), so the controller has no engine import.

`retry()` (button TRY THE FINALE AGAIN): ignored unless the phase is `bad-ending` (1.10). Otherwise `session.attempts += 1`, then `deps.engine.remountFinale()`. The old controller stays inert until the SceneManager disposes it.

`dispose()`: sets `disposed`, stops the finder, closes the stream, clears subtitles, closes the Grimoire (and `resumeInput()` if it was open), calls `ui.dispose()`. Every async continuation checks `disposed` first (1.6, 17.7).

`restartSearch()` (TRY AGAIN): only in `unavailable`. `request('calm')`, a new finder started at once with a new 30 s window, and the snapshot is loaded again. This new search has no minimum calm, because the calm already played before `unavailable` was entered (F26): the controller sets `mountMs` to the restart time but passes `minMs = 0` to `calmExit`, starts no `CalmLineScheduler` (the calm lines were already shown), and the possession starts on the frame the new finder settles. In the Judge Tour only the snapshot load repeats.

### 3.13 Judge Tour (`tourScript.ts`)

The script is data. Times are seconds from the start of the possession (`FINALE_CONFIG.tour`). In the Judge Tour there is no Calm_Phase, no finder and no calm line: the possession starts when the snapshot has loaded, and `startMs` of the runner is that frame.

```ts
export const TOUR_SCRIPT = [
  { at: 0, step: 'possession' },          // done by the controller at snapshot load
  { at: 3, step: 'open-grimoire' },       // correct seal outlined, "Correct answer" label and icon
  { at: 8, step: 'choose-cause' },        // causeOfPossession(snapshot cause), counts as correct
  { at: 8.5, step: 'close-grimoire' },
  { at: 9, step: 'hold' },                // HoldTracker steps each tick for lever.holdSeconds
] as const;

export class TourRunner {
  constructor(startMs: number, ctl: Pick<FinaleController, 'openGrimoire' | 'chooseCause' | 'closeGrimoire' | 'beginScriptedHold' | 'stepScriptedHold'>);
  tick(nowMs: number, dtSeconds: number): void;
  cancel(): void;                          // Escape or SKIP: no pending event can fire after this
}
```

The runner calls the same controller methods a player reaches (`openGrimoire`, `chooseCause`, `closeGrimoire`) and feeds a `HoldTracker`; completion of the hold calls `onHold({ kind: 'complete' })`, the same entry as a real lever pull (13.3). The chosen cause is `possession.cause` mapped back to a `CauseChoice` (`unspecified` picks `wrong-origin`, both are accepted). The exorcism therefore happens at 11 s because the hold started at 9 s and lasts 2 s. In the tour the controller moves from `exorcised` to `ending` at once and starts the dawn with `scale = 0.5`, so the cues are at 0, 3, 7.5 and 11 s after the exorcism (11 s, 14 s, 18.5 s, 22 s of the tour), and the Autopsy opens at 22 s, inside the 25 s limit (13.2).

`skipTour()` (Escape key or the SKIP button): `runner.cancel()`, then the controller walks the allowed transitions to the Autopsy in order (`possession` to `exorcised` as a correct try, `ending`, `autopsy`) within one tick, so the report content equals an uninterrupted run (13.7). During a non-tour dawn, SKIP calls `skipEnding()`, which requests `autopsy` (11.8).

### 3.14 Doctor lines and format (`strings.ts`, `format.ts`)

```ts
export type TokenKind = 'asn' | 'prefix' | 'int' | 'text';
export interface DoctorLine {
  readonly id: string;
  readonly template: string;
  readonly tokens: Readonly<Record<string, TokenKind>>;     // names as they appear in the template
  readonly fallback: string;                                // no digit, no { or }
}

/** The filled text, or the fallback when a token is missing, undefined, null, NaN, not finite or empty. */
export function fillTemplate(line: DoctorLine, values: Readonly<Record<string, unknown>>): string;
export const formatAsn = (n: number): string | null;        // 'AS13335', null unless a non-negative integer
export const formatLength = (n: number): string | null;     // '/24'
```

`fillTemplate` checks each declared token by kind (`asn`: integer from 0 to 4 294 967 295; `int`: finite integer; `prefix` and `text`: non-empty string) and substitutes the formatted value. If the result still has `{` or `}`, it returns the fallback. A line with no tokens returns its template. Fallback text is written by hand in `strings.ts` and a test checks it has no digit and no braces.

| Id | Moment | Template (tokens) | Fallback |
|---|---|---|---|
| `calm.explain` | calm 0 s, at mount (14.6); dropped if the possession has already started (14.10) | "Networks tell each other which addresses they own. That is BGP. It runs on trust. And trust, my friend, can be possessed." | same text |
| `calm.rate` | when the meter first has a number (about 5 s after mount at the earliest), or at calm 5 s with the recorded-sample variant when the stream is not live (`CalmLineScheduler` id `calm.rate.recorded` shows this line's fallback). Dropped if the possession has started (14.10). (3.5) | "Listen to it breathe. Every breath is a real routing update. The RIPE rrc00 collector sees {updatesPerMin} a minute right now." (`updatesPerMin` int) | "Listen to it breathe. Tonight these breaths are a recorded sample of real routing updates, not the live feed." (also used when the meter has no number, 3.6) |
| `possession.announce` | possession start (6.7) | "There! {announcedAsn} claims {announcedPrefix}. The seal says otherwise." (`asn`, `prefix`) | "There! Someone claims an address that the seal does not allow. The seal says otherwise." |
| `possession.cached` | bundled possession (6.9) | "This announcement comes from a recorded capture, taken {capturedAt}." (`text`) | "This announcement comes from a recorded capture." |
| `grimoire.open` | each opening (14.7) | "The Holy Seal is a ROA, signed by the true owner at their registry. It names who may announce these addresses, and how specific they may be." | same text |
| `wrong.try` | wrong try (9.8) | "No! You've cut the wrong strap. Read the seal again." | same text |
| `hint.wrongOrigin` | after `wrong.try`, Wrong Origin | "Compare the names. The seal blesses {roaAsn}. Who is speaking now?" (`asn`) | "Compare the names. Who does the seal bless, and who is speaking now?" |
| `hint.tooSpecific` | after `wrong.try`, Too Specific | "The seal allows nothing longer than /{maxLength}. This announcement is /{announcedLength}." (`int`, `int`) | "Compare the lengths. The seal allows only so much detail, and this announcement is longer." |
| `exorcism.correct` | correct try (9.10) | "Rejected! Any router that checks the seals will now refuse this route. That is Route Origin Validation. That is the exorcism." | same text |
| `exorcism.stillInvalid` | right after it | "The announcement itself is still Invalid (Cursed): {causeWords}. The prefix holder creates the seal, the ROA, at the registry portal. Routers do the checking." (`text`) | "The announcement itself has not changed. The prefix holder creates the seal at the registry portal. Routers do the checking." |
| `bad.spreads` | bad ending, once (10.3) | "It spreads. Every router that trusts it, believes it. Without seals, lies travel at the speed of light." | same text |
| `ending.sleep` | dawn 0:00 (11.2) | "It sleeps. For now." | same text |
| `ending.dawn` | dawn 0:06 (11.3) | "Somewhere out there, a real network is still announcing what it should not. Tonight, you learned how to stop it." | same text |
| `ending.camera` | dawn 0:15 (11.4) | "The internet is never finished. It is stitched together, every day, by people like you." | same text |
| `ending.autopsy` | dawn 0:22 (11.7) | "Now... shall we examine your network?" | same text |
| `unavailable.line` | unavailable (17.5) | "I could not load a real announcement to show you tonight. I will not invent one." | same text |

`wrong.try` and its hint are shown as one subtitle text (`wrong.try` + space + the filled hint), and each part passes the guard on its own. The `unavailable` panel text "No real Invalid announcement is available right now" (5.10) is in `FINALE_TEXT`. The grimoire footer (`FINALE_TEXT.grimoireFooter`) reads: "The prefix holder creates a ROA at the registry portal. Routers perform Route Origin Validation." This is where 7.8 is met for the verbatim lines: the footer is on the Grimoire, the `exorcism.stillInvalid` sentence follows the exorcism line, and no string says a router or its configuration creates a ROA.

Other text in `FINALE_TEXT` (every user-visible string of this spec, none outside `strings.ts` modules, 17.9): HUD state, `CACHED` tag, `ROUTE REJECTED BY ROV`, hold bar label, strap labels, Grimoire titles (`The Holy Seal (ROA)`, `The Possession (announcement)`), field labels, `ROA not reported`, `and {n} more`, `cause not reported`, `Correct answer`, seals `Wrong Origin` and `Too Specific`, bad ending buttons `TRY THE FINALE AGAIN` and `TITLE`, `unavailable` buttons `TRY AGAIN` and `TITLE`, Autopsy labels (`Time`, `Mistakes`, `Rank`, `Tonight's real data`, `not recorded yet`, `Judge Tour, not ranked`, `no data sources were used`, `CHECK YOUR OWN NETWORK`), `SKIP`, and `PHASE_ANNOUNCEMENTS`. Reused words `CLOSE` and `BACK` are not repeated; the DOM layer imports them from `src/ui/strings.ts`, because the existing source rule forbids a second quoted copy.

### 3.15 DOM components (`src/ui/finale/`)

All components are plain TypeScript over `document`, take `doc` as a parameter, and clean up in `dispose()`. Colours come from `COLORS` and the palette, titles use the display font, every number, ASN and prefix uses the body font (8.19). HUD and Grimoire text is bone on a charcoal or dried-blood plate; an optional test checks `contrastRatio >= 7` for each pairing (15.7).

`FinaleHud` (`finaleHud.ts`): `<div class="fn-finale-hud" aria-hidden="false">` with `pointer-events: none`, mounted in the `GameOverlay` element. Parts: the **Stream_Badge** (a `DataModeBadge` over a small `{ state, subscribe }` source driven by `streamBadgeState`), the **RPKI STATE alert** (icon plus text, `role="status"`), the **result text** (`ROUTE REJECTED BY ROV` plus the still-Invalid line after the drain), three **strap icons** (whole or broken, with `aria-label`), the **hold bar** (`<div role="progressbar" aria-valuenow>` with a text percentage, hidden when not holding), and the **SKIP** Plate_Button shown only in the Judge Tour and the dawn (this one has `pointer-events: auto`). The view model is a plain object; `setHud` compares it with the last one and writes only the changed parts. The hold percentage is `Math.floor(progress * 100)` and writes only when that integer changes.

```ts
// streamBadge.ts (pure)
export function streamBadgeState(i: {
  hasPulse: boolean; status: RisStatus; provenance: Provenance | null; lastError: string | null;
}): BadgeState;
```

Rules: no pulse yet gives `checking` (3.8); status `replay` with no pulse and a `lastError` gives `no-data` with `detail = lastError` (3.9); otherwise `mode` with `toDataMode(provenance.badge)` and the provenance (source, `capturedAt`, note) for the tooltip (3.7, 3.10).

`Grimoire` (`grimoire.ts`): a `role="dialog"` `aria-modal="true"` `aria-labelledby` element over a backdrop, built like `SettingsPanel`: focus moves in on `activate()`, `trapTab` keeps Tab and Shift+Tab inside, Escape closes (capture-phase listener, as in the settings panel), focus returns to the opener on `dispose()`. Two pages side by side: ROA page (left) and announcement page (right), each with a provenance badge (`DataModeBadge` with a one-shot source) whose tooltip shows source and `capturedAt` (8.13). Under the pages: the footer text, the optional `cause not reported` line, and two seal `<button>`s with a visible label and `aria-pressed` that is `true` only on the chosen one (8.15). In the Judge Tour the correct seal also gets a class with an outline, the text `Correct answer` and an icon (8.15, 13.2). CLOSE is a `ClayButton`. Both seals and CLOSE reachable with Tab, activated with Enter or Space (native buttons), no pointer needed (8.18).

`DawnEnding` (`dawnEnding.ts`): a full-screen layer with `createBackdrop(doc, 'title')`, a CSS cable-glow strip in verdigris green, the sign `FRANKENET` as nine `<span>`s that get `is-lit` one at a time, a camera-rise wrapper (a `transform: translateY` that moves in stepped writes of at most 12 per second), and a ticker. `handle.update(view)` receives `{ litLetters, cameraRise, tickerItems, cue }` computed by the pure `dawnState`. With reduced motion `dawnState` returns all nine letters lit from 0:06 and `cameraRise` 0 at all times (11.11). The ticker shows each item as `prefix` plus a badge label (icon and text) and hides itself when `tickerItems` is empty (11.5, 11.6). SKIP stays visible from 0:00 until the Autopsy starts (11.9). Nothing flashes more than 3 times in a second (11.10).

```ts
export const DAWN_CUES = [
  { atSeconds: 0, id: 'sleep' }, { atSeconds: 6, id: 'dawn' }, { atSeconds: 15, id: 'camera' }, { atSeconds: 22, id: 'autopsy' },
] as const;
export interface DawnView { cue: 0 | 1 | 2 | 3; litLetters: number; cameraRise: number; showTicker: boolean }
/** elapsed in seconds since the dawn started. scale 1 normally, 0.5 in the Judge Tour. */
export function dawnState(elapsedSeconds: number, scale: number, reducedMotion: boolean): DawnView;
```

`TickerBuffer` keeps at most `dawn.tickerCapacity` items `{ text, kind: 'announce' | 'withdraw', badge }` taken from real pulses: the first announced prefix of the update, or the first withdrawn prefix for a withdrawal-only update. Nothing is added when a pulse has neither.

`BadEnding` (`badEnding.ts`): a dark layer with a CSS stand-in for the world map (a bordered panel with a grid and a spreading red region drawn by CSS steps, no strobe; brightness changes at most 3 times per second, 10.7), and two Plate_Buttons that appear after `showButtons()` and stay until one is activated. The panel is a separate element with a class `fn-finale-map`, so a clay world-map asset can replace its content without touching the controller (10.2). Focus moves to TRY THE FINALE AGAIN when the buttons appear; Tab stays inside; Escape does nothing (there is no back action).

`UnavailablePanel` (`unavailablePanel.ts`): the text "No real Invalid announcement is available right now", TRY AGAIN and TITLE Plate_Buttons, focus trap, focus on TRY AGAIN. It does not close with Escape (no back action).

`AutopsyScreen` (`autopsyScreen.ts`): a clay clipboard layout with: Time, a Mistakes table with four rows (Prologue, Floor 1, Floor 2 show `not recorded yet`, Finale shows the integer), Rank (or `Judge Tour, not ranked`), the possession note for a bundled possession, "Tonight's real data" as a `<table>` with columns Source, Mode (icon plus LIVE, CACHED or GHOST text) and Captured (UTC ISO 8601), and exactly two Plate_Buttons: CHECK YOUR OWN NETWORK and TITLE. No SHARE button. Focus lands on CHECK YOUR OWN NETWORK within 100 ms of `showAutopsy`. An empty ledger prints `no data sources were used`.

`Announcer` (`announcer.ts`): a visually hidden `<div aria-live="polite">`. `announce(phase)` writes `PHASE_ANNOUNCEMENTS[phase]` and ignores a phase equal to the last announced one (15.8, 15.9). The controller calls it in the same call as the phase request, so the text appears well inside 500 ms.

Focus trap: `focusTrap.ts` exports `trapTab(e, container, doc)`, the logic of `SettingsPanel.trap` moved into a function and used by the Grimoire, the bad ending, the unavailable panel and the Autopsy. `SettingsPanel` keeps its own copy until a later cleanup; no existing behaviour changes.

### 3.16 App wiring

`App` constructs one `FinaleSession` (`createFinaleSession()`) and builds `FinaleDeps` on first use through `buildFinaleDeps` in `src/ui/finaleDeps.ts`:

```ts
floors: { ...(opts.floors ?? FLOORS), ...(opts.floors?.finale ? {} : { finale: () => createFinale(this.finaleDeps()) }) }
```

The deps map as follows: `now` is `() => performance.now()`; `createStream` is `() => createRisLiveStream()`; `rpki` is `getRpkiValidation`; `bundled` is `createDefaultContext().bundled`; `subtitles` forwards to `this.subtitles?.show(...)` (which is `null` outside the game, so the promise resolves at once); `flashMode` is `() => lightFlashMode(this.settings.get())`; `judgeTour` is `() => this.host.judgeTour`; `ui` is a `FinaleUi` that resolves `this.overlay?.element` lazily, so a floor mounted before the overlay exists (debug jump) simply has no HUD; `engine.suspendInput` and `resumeInput` call `host.engine.controller`; `remountFinale` calls `void host.engine.goTo('finale')`; `navigation` calls `flow.returnToTitle()` and `flow.openPossessedFromGame()`.

`AppFlow.returnToTitle()`: `begin({ type: 'return-to-title' })`, `smear.cover()`, `ports.game.returnToTitle()`, `showScreen('title')`, `smear.reveal()`, `end()` in `finally`. `openPossessedFromGame()` is the same with target `possessed-placeholder` (the reducer accepts `open-possessed` from `game`). The App's port runs `host.returnToTitle()` and `finaleSession.reset()`.

`EngineGameHost.returnToTitle()`: `engine.pause()`, `engine.unmountFloor()`, `controller.setEnabled(true)`, `controller.unlock()`, `parked = true`. `start()` with `parked`: `engine.resume()`, `engine.goTo('prologue')`, `parked = false`, and returns `ok` or the error. A second `start()` when not parked still returns `ok` without a second engine.

`ScreenState` reducer: `return-to-title` from `game` gives `{ screen: 'title', settingsOpen: false, notice: null }`; `open-possessed` from `title` or `game` gives `possessed-placeholder`; both are unchanged (same object) from any other screen, and both are ignored while `busy` or `settingsOpen`.

Existing tests to update: `finale.layout.test.ts` (new props, locked prompts, `holdSeconds`), `finale.lever.test.ts` (the stub still works after an inert mount; add a `hold-complete` case), `floors.budget.test.ts` (the Finale has one non-shared texture, the CRT map; the total stays at most 3), `layouts.test.ts` (prop names unique and valid), `screenState.pbt.test.ts` and `ui.examples.test.ts` (new actions), `flow.test.ts` and `gameHost.test.ts` (new port and method), `lightingRig.test.ts` (new mood), engine `hud` and interaction tests (`update(dt)`), and `sourceRules.test.ts` (it already scans `src/floors` and `src/ui`, so the new files are covered; the prompt strings added to `PROMPTS` must not be repeated elsewhere).

## Data Models

```ts
// phase.ts
type FinalePhase = 'calm' | 'possession' | 'exorcised' | 'ending' | 'bad-ending' | 'unavailable' | 'autopsy';
// possession.ts
type CauseChoice = 'wrong-origin' | 'too-specific';
interface Possession { /* section 3.6 */ }
interface GrimoirePages { /* section 3.6 */ }
// candidates.ts
interface Candidate { asn: number; prefix: string; key: string; update: RisUpdate; provenance: Provenance }
// ledger.ts
interface LedgerEntry { source: string; badge: ProvenanceBadge; capturedAt: string; note?: string }
// snapshot.ts
interface PossessionSnapshot { name: string; validation: RpkiValidation; update: RisUpdate; rpkiProvenance: Provenance; risProvenance: Provenance }
// session.ts
interface FinaleSession { /* section 3.8 */ }
// autopsy.ts
interface AutopsyReport { /* section 3.8 */ }
```

View models for the DOM (plain data, no DOM types):

```ts
export interface FinaleHudView {
  readonly badge: BadgeState;
  readonly alert: { text: string; cached: boolean } | null;     // 'RPKI STATE: INVALID (CURSED) - unauthorized origin ASN'
  readonly result: { text: string; detail: string | null } | null;   // 'ROUTE REJECTED BY ROV'
  readonly strapsBroken: 0 | 1 | 2 | 3;
  readonly hold: { percent: number } | null;                    // integer 0..100
  readonly skipVisible: boolean;
}
export interface GrimoireView {
  readonly pages: GrimoirePages;
  readonly footer: string;
  readonly chosen: CauseChoice | null;
  readonly highlight: CauseChoice | null;                       // the correct seal, Judge Tour only
}
```

The persisted state is none. The Finale adds no `localStorage` key. Bundled data is the two files in `data/cache/finale/`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, a formal statement about what the system should do. Properties are the bridge between human-readable requirements and machine-verifiable correctness guarantees.*

Properties 1 to 12 and Property 26 are REQUIRED: they are the tests (a) to (m) of requirement 18.3 and block completion if they fail. Properties 13 to 25 are OPTIONAL (requirement 18.4). All properties read their limits from `FINALE_CONFIG`, `CONFIG` and `UI_CONFIG`, except where a requirement value itself is asserted (18.6). Telemetry values in generated inputs always come from the real fixtures and captures named in the Testing Strategy. Generators vary structure only (order, duplicates, timing, which results arrive, which badge label is attached).

### Property 1: Provenance badges and ledger entries (REQUIRED, test a)

For any list of provenance records whose `source` and `capturedAt` come from the real fixtures and bundled captures, and whose badge is any of the three values, in any order and with duplicates, `toDataMode` maps `LIVE_STREAM`, `CACHED_SNAPSHOT` and `HISTORICAL_GHOST` to `LIVE`, `CACHED` and `GHOST` and is injective, and after adding the records to a `DataLedger`: every entry has a non-empty `source`, exactly one of the three badges and an ISO 8601 UTC `capturedAt`; there is at most one entry per `source`; the entry for a source carries the newest `capturedAt` among the records for it; an entry with an empty source or a `capturedAt` that is not ISO UTC is rejected and leaves the ledger unchanged; `streamBadgeState` maps a pulse provenance to the matching mode and shows `checking` before any pulse.

**Validates: Requirements 3.7, 3.8, 3.10, 12.6, 12.7**

### Property 2: Honest updates per minute (REQUIRED, test b)

For any sequence of `RateSample`s whose `received` values are counts derived from the real RIS fixture frame offsets, whose times are non-decreasing and whose statuses are any of `idle`, `connecting`, `live`, `replay`, `error`, `closed`: `UpdateRateMeter.value()` is a number only when the latest sample is `live` and a window of at least `rate.windowSeconds` with `live` samples at both ends and no change of `reconnects` has closed; it equals `Math.round(delta * 60 / seconds)` for that window (at least 0, halves rounding up); it is `null` for every sample whose status is `replay`, `connecting`, `idle`, `error` or `closed`; and `updatesPerMinute` is `null` when either end is not `live`.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

### Property 3: Candidate extraction (REQUIRED, test c)

For any ordering and repetition of the real RIS fixture updates (including the updates whose path ends in an AS_SET and the withdrawal-only updates), using the single module `src/floors/finale/candidateRules.ts` (the same file `scripts/capture-invalid.ts` imports): `extractCandidates` returns no Candidate for an update with `originAsn === null`; returns no Candidate for a prefix whose address part `isGloballyRoutable` rejects; every returned Candidate has `asn === update.originAsn`, a prefix that is in `update.announced` and the key `${asn}|${prefix}`; a `CandidateQueue` never holds two Candidates with the same key and never holds more than `finder.queueSize`; when full it drops the oldest; `take()` returns the newest first and each Candidate at most once; and two runs over the same input give the same sequence. The test file also carries example checks for the single source: `CANDIDATE_RULES` is exported and non-empty; and, reading `scripts/capture-invalid.ts` as text (no execution), the script contains no definition or copy of the rules (no `isGloballyRoutable` function body, no `BlockList`, no `${asn}|${prefix}` key construction, no `new Set` for seen keys), contains no RIS Live code (no `WebSocket`, no `ris_subscribe`), and calls `setDefaultAutoSelectFamilyAttemptTimeout`.

**Validates: Requirements 4.2, 4.3, 4.4, 4.5, 5.1**

### Property 4: Finder rate limit, deadline and possession start time (REQUIRED, test d)

For any tick schedule on an injected clock (any step sizes from 1 ms up to the frame delta of the engine, any arrival times of real fixture pulses, any RIPEstat latency) with a finder whose port never returns an Invalid LIVE_STREAM result: the start times of any two calls differ by at least `finder.callIntervalSeconds * 1000`; at most `finder.maxInFlight` calls are in flight at once; no call starts at or after `finder.deadlineSeconds * 1000` ms after `start`; at that moment every in-flight call's signal is aborted and the finder reports `gave-up` exactly once; with the literal values 1 call per second and 30 seconds (18.6) the same holds. The same test drives the controller with fake ports on the injected clock (tolerance 0 ms) and proves the possession start time `s`, measured from mount, in four cases (requirement 18.3 (d)): (1) a live Invalid confirmed at any `t < 8 s`: the Possession is held (nothing visible: no HUD, no ledger entry, no mood change before `s`) and `s` is exactly 8 s; (2) a live Invalid confirmed at any `t >= 8 s` and before the deadline: `s = t`, the confirmation frame; (3) never confirmed: `s` is exactly 30 s (the deadline), with the bundled snapshot; (4) an early give-up before 8 s (stream not live within 5 s, or 5 consecutive failures): `s` is exactly 8 s, with the bundled snapshot. In every case `s` equals the later of 8 s and the settle moment, no timer other than the injected clock is involved, `FINALE_CONFIG.calm.minSeconds` is 8 and `FINALE_CONFIG` has no `calmSeconds` key. The Calm_Phase is never shorter than `calm.minSeconds` and never longer than `finder.deadlineSeconds`. A retry and the Judge Tour are separate examples: both start the possession without the minimum (first frame after remount, snapshot load frame), and `restartSearch()` after `unavailable` starts the possession on the settle frame with no minimum.

**Validates: Requirements 1.3, 1.4, 1.5, 4.7, 4.8, 4.16, 4.17**

### Property 5: The finder accepts only RFC 6811 Invalid with LIVE_STREAM (REQUIRED, test e)

For any order of results for Candidates built from the real fixture query pairs (the Valid, NotFound, invalid_asn and invalid_length RIPEstat fixtures), with any provenance badge attached to each result and any mix of rejected calls and thrown errors: the finder accepts a result if and only if its `state` is `Invalid` and its badge is `LIVE_STREAM`; it reports exactly one `accepted` outcome and no call starts after it; a result with state `Valid` or `NotFound`, an error, or a badge of `CACHED_SNAPSHOT` or `HISTORICAL_GHOST` is never reported and never reaches the ledger; Pulses with a badge other than `LIVE_STREAM` add no Candidate; a result that arrives after `stop()` or after the deadline changes nothing; and `maxConsecutiveFailures` consecutive failures give up, while one completed result resets the count.

**Validates: Requirements 4.1, 4.9, 4.11, 4.12, 4.14**

### Property 6: Snapshot validation and the bundled captures (REQUIRED, test f)

For any snapshot file built from the real captures in `data/cache/finale/` by removing or swapping one part with a real part of another real fixture (the `rpki` part replaced by the Valid or NotFound RIPEstat fixture, the looking-glass `routing.response` replaced by the same response with the peers' origin changed to another real ASN from the capture or with the peers removed, `source`, `capturedAt`, `provenance` or `raw` removed, `provenance` changed to `HISTORICAL_GHOST`): `validatePossessionSnapshot` returns an error and no value is used. Every file in `data/cache/finale/` (there is at least one) passes, its `rpkiProvenance.capturedAt` equals the file's own `capturedAt` and its `risProvenance.capturedAt` equals `raw.routing.capturedAt`, `beacon` is true and the observed origin equals the ASN of the `rpki` part; `loadPossessionSnapshots` skips invalid files and still returns the valid ones; `chooseSnapshot` is deterministic and returns `null` only for an empty list; a bundled Possession is recorded in the ledger with `CACHED_SNAPSHOT`, its source and its original `capturedAt`, never the read time.

**Validates: Requirements 5.2, 5.3, 5.6, 5.7, 5.8, 5.9, 5.12**

### Property 7: Cause judging (REQUIRED, test g)

For any real Invalid RIPEstat result (the two captured fixtures and the bundled captures), any `CauseChoice`, and for each of the three `InvalidCause` values assigned to the Possession: when the cause is `unauthorized-origin-asn`, the choice is correct if and only if it is `wrong-origin`; when it is `max-length-violation`, if and only if it is `too-specific`; when it is `unspecified`, both choices are correct and no Mistake is recorded; the cause stored in the Possession equals `validation.invalidCause` and is never recomputed from prefix lengths or ASNs; `causeWords` returns `unauthorized origin ASN`, `maxLength violation` or `cause not reported` for the three values.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.6**

### Property 8: Grimoire page content equals the data (REQUIRED, test h)

For any Possession built from the real captures and fixtures, with its ROA list reordered, truncated or emptied in structure only: every string in `grimoirePages` equals `formatAsn` or `formatLength` or the raw field of exactly one datum of the Possession (`roa.prefix`, `roa.origin`, `roa.maxLength`, `prefix`, `asn`, `announcedLength`, `roas.length - 1`); the ROA shown is the first with verdict `invalid_asn` for `unauthorized-origin-asn`, the first with `invalid_length` for `max-length-violation`, the first of the list for `unspecified` or when no ROA has the wanted verdict, and none when the list is empty (`notReported`); `moreCount` is `roas.length - 1` exactly when that is above 0; ASNs have the form `AS` plus digits; each page carries the provenance of its own data (ROA page: the RIPEstat provenance, announcement page: the RIS provenance); no default or generated value appears.

**Validates: Requirements 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.16**

### Property 9: Token guard (REQUIRED, test i)

For any Doctor line and any assignment of its tokens drawn from the values of a real Possession and the real update rate, where any token may be removed, set to `undefined`, `null`, `NaN`, `Infinity`, an empty string, or a non-number where a number is needed: `fillTemplate` returns the fallback if and only if at least one required token is invalid; the returned text never contains `{` or `}`; the fallback of every line contains no digit and no brace; with all tokens valid the text contains each substituted value, ASNs as `AS` plus digits, lengths and counts as base-10 integers; the `{updatesPerMin}` value is rounded to a whole number.

**Validates: Requirements 14.2, 14.3, 14.5, 6.8, 9.8**

### Property 10: The Autopsy list equals the ledger (REQUIRED, test j)

For any sequence of ledger additions (real provenance records, any order, duplicates, rejected entries) and any session mistake count and time: `buildAutopsyReport(...).rows` equals `ledger.entries()` entry for entry in the same order with the same `source`, `badge` and `capturedAt`, each with the label of `toDataMode(badge)`; an empty ledger gives no rows; the Finale mistakes row equals `session.mistakes`; the Prologue, Floor 1 and Floor 2 rows are `null`; no row exists for a source that was never added.

**Validates: Requirements 12.3, 12.6, 12.7**

### Property 11: Terminology and wording (REQUIRED, test k)

For every string, template and fallback in `src/floors/finale/strings.ts` and `src/ui/finale/`: no string that mentions `Invalid`, `INVALID` or `Cursed` also contains `Sealed` or `Valid` as a state; every static string that states an announcement is Invalid or Cursed contains one of the three cause phrases or a `{causeWords}` token (the strings for the unavailable panel and the lever lock prompt are the listed exceptions, because they state no announcement); no string says that a router, a router configuration or ROV creates a ROA; the Grimoire footer says the prefix holder creates a ROA at the registry portal and that routers perform Route Origin Validation; `BGP hijack` and `BGP route leak` do not appear in any Doctor line or fallback; every ASN displayed by `formatAsn` has the form `AS` plus digits; `ROUTE REJECTED BY ROV` is present and `ORIGIN VALIDATED` and `(SEALED)` are absent; all Doctor line text lives in `src/floors/finale/strings.ts`.

**Validates: Requirements 7.6, 7.7, 7.8, 7.9, 7.10, 9.9, 9.10, 14.4, 14.8**

### Property 12: No Math.random (REQUIRED, test l)

For every `.ts` file under `src/floors/finale/` and `src/ui/finale/` (comments removed), the source contains no call to `Math.random`, and the finale files use no `any` type.

**Validates: Requirements 17.9, 2.9**

### Property 26: The beacon label is shown whenever the beacon snapshot is used (REQUIRED, test m)

For the real bundled snapshot in `data/cache/finale/`: `loadPossessionSnapshots` gives a snapshot with `beacon === true`; the Possession built from it has `beacon === true`, `grimoirePages(p).beaconNote` equals `FINALE_TEXT.grimoire.beaconNote` and `beaconDoctorLine(p)` is non-null and contains `RIPE NCC RPKI test beacon` and the word `Invalid`. For the same Possession with `beacon` false (a live Possession, built from the real fixtures), `beaconNote` and `beaconDoctorLine` are both null. The controller part (task 6.12) drives the `FinaleController` with fake ports and the real snapshot: in a normal run, in the Judge Tour and after a retry, the fake UI receives the beacon Doctor line and the Grimoire view carries the beacon note; with a live Possession it receives neither. Removing the label from any one of these places makes the test fail.

**Validates: Requirements 5.13, 8.20, 14.11**

### Property 13: Phase transitions (OPTIONAL)

For any sequence of transition requests: only the pairs in the table of requirement 1.1 change the phase; any other request returns `false` and leaves the phase, the session mistakes, the attempt count and the run time unchanged and does not throw; from every reachable phase some sequence of allowed requests reaches `unavailable`, `autopsy` or `bad-ending` (never a dead end other than `autopsy`).

**Validates: Requirements 1.1, 1.2, 17.6**

### Property 14: Hold tracker (OPTIONAL)

For any sequence of `HoldInput`s with any `dt` (including 1 s and larger): the held time grows by at most `CONFIG.player.maxDelta` per step; releasing the key, looking away or losing lock resets the held time to 0 and gives `cancel` on that step; `complete` is reported once per press, on the first step where the held time reaches `holdSeconds`, and never together with `cancel`; a locked Interactable never starts a hold; after `complete` no new hold starts until the key is released; `progress` stays in `[0, 1]`; an Interactable with no valid `holdSeconds` (not a number, 0, negative, above 10) is not a hold interactable.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.6, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6**

### Property 15: One pulse reader, at most four pulses per second (OPTIONAL)

For any tick schedule with a fake stream: the controller calls `readPulse` at most once per `tick`, never after the phase is `autopsy`, never from any other component, and the visuals receive at most 4 pulses in any one-second window when the fake stream obeys `PULSE_INTERVAL_MS`; a `null` pulse, a closed stream or a disconnected stream causes no error and no substitute pulse.

**Validates: Requirements 2.1, 2.2, 2.5, 2.10**

### Property 16: Glow limiter (OPTIONAL)

For any sequence of pulse arrival ticks: `glowStep` keeps the value inside `[rest, peak]`; a full rise or fall takes at least `ceil(minTransitionSeconds * fps)` ticks (333 ms or more); the value changes direction at most 3 times in any 12 consecutive ticks; `chestScale` stays inside `1 ± pulse.amplitude`, equals 1 under reduced motion, and returns to the resting breath after `pulse.idleSeconds`.

**Validates: Requirements 2.3, 2.4, 2.7, 2.8, 15.4**

### Property 17: Trace determinism and bounds (OPTIONAL)

For any seed, tick, mode and recent pulse ticks: `renderTrace` writes only inside the buffer, every byte is in `[0, 255]`, and two calls with the same arguments produce identical bytes.

**Validates: Requirements 6.5**

### Property 18: Wrong tries and straps (OPTIONAL)

For any sequence of tries with any chosen causes against any real Possession cause: the number of broken straps equals the number of wrong tries in the attempt, straps break in the order 1, 2, 3, the session Mistake count rises by exactly 1 per wrong try and by 0 per correct try, the chosen cause is reset after a wrong try, the third wrong try moves to `bad-ending` after the hint line was issued, a bad ending is recorded once, and no input is accepted after `bad-ending` or `exorcised`.

**Validates: Requirements 9.7, 9.9, 9.11, 10.8**

### Property 19: Retry keeps the Possession and accumulates (OPTIONAL)

For any number of retries: the session Possession, Mistake count and run start are kept, the attempt count rises by 1 per retry from 1, the Autopsy time is measured from the first mount, `retry` is ignored unless the phase is `bad-ending`, and the straps are reset.

**Validates: Requirements 1.7, 1.8, 1.10, 10.5**

### Property 20: Rank and time format (OPTIONAL)

For any mistakes and seconds: `rankFor` returns the highest rank whose thresholds both hold and `Intern` when none holds, never improves when mistakes or seconds grow, and returns `null` for the Judge Tour; `formatRunTime` gives `m:ss` with seconds from `00` to `59` and unpadded minutes that may exceed 59 (3665 s gives `61:05`).

**Validates: Requirements 12.2, 12.4, 12.5**

### Property 21: Judge Tour timeline (OPTIONAL)

For any frame step size up to the engine clamp and a fake clock: the possession, Grimoire opening, cause selection, hold start and exorcism happen within 100 ms of 0, 3, 8, 9 and 11 seconds from the possession start; the cause chosen counts as correct with 0 Mistakes; the controller methods called are the same as for a player; no RIPEstat call is made; the Autopsy is open by 25 seconds; after `skipTour` no pending event fires and the Autopsy is open within 500 ms with the same ledger rows.

**Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.7, 13.8**

### Property 22: Screen state actions (OPTIONAL)

For any sequence of actions including `return-to-title` and `open-possessed`: `return-to-title` changes the state only from `game` (to `title`), `open-possessed` only from `title` or `game` (to `possessed-placeholder`), any other call returns the same state object, both are ignored while `busy` or `settingsOpen`, and no sequence throws.

**Validates: Requirements 12.10, 16.12**

### Property 23: Flash budget (OPTIONAL)

For any tick range and either flash mode: `moodThrob` changes by a visible step at most 3 times in any 12 consecutive ticks, `pulse` completes at most one cycle per 12 ticks, and `dawnState` letter and camera values never change more than 3 times in any 12 ticks.

**Validates: Requirements 10.7, 11.10, 15.3, 15.4, 16.8**

### Property 24: Dawn timeline (OPTIONAL)

For any elapsed time and scale: `dawnState` is monotone in `litLetters`, lights one letter per `letterSeconds * scale` after the second cue, lights all nine at the second cue under reduced motion, keeps `cameraRise` at 0 under reduced motion, and hides the ticker when the ticker buffer is empty.

**Validates: Requirements 11.3, 11.4, 11.6, 11.11**

### Property 25: Calm lines are cancelled when the possession starts (OPTIONAL)

For any tick schedule on an injected clock, any confirmation or give-up time, and any rate meter value sequence (numbers taken from the real fixture counts, or `null`): `CalmLineScheduler` returns `calm.explain` once at calm 0 s and, when the possession starts at or after 8 s, before the possession starts (the line always plays before the scare); returns `calm.rate` only on a tick where the meter has a number, and `calm.rate.recorded` only at or after calm 5 s while the stream is not `live` and the meter has no number; never returns both rate lines; never returns the same line twice; and after `cancel()` (the possession started) every later `tick` returns `[]`, so no calm line is shown after the possession line. With a live stream the rate line is due at about 5 s and the recorded-sample line at 5 s for a stream that is not live, both before the 8 s minimum, so a held or early result never cuts them. A scheduler cancelled before a rate line is due (only possible without the minimum, which no first search has) leaves that line unshown.

**Validates: Requirements 3.5, 3.6, 14.10**

## Error Handling

| Situation | Behaviour |
|---|---|
| RIS stream cannot connect | The adapter falls back to replay by itself. Pulses carry `CACHED_SNAPSHOT`, the badge shows CACHED within 1 s of the first replay pulse, the ledger lists the replay source (17.3). The finder gives up after `liveWaitSeconds` and the bundled capture is used. |
| Replay has no snapshot | `readPulse` returns null. Badge shows NO DATA with `lastError()` as detail. The game runs, the chest and CRT idle (3.9). |
| RIS stream stalls or `ris_error` | Adapter behaviour. The Finale only reads `status()`, so the rate meter drops its number. |
| RIPEstat call fails, times out or throws | Counted as a failure. Five in a row give up and the snapshot path runs (4.9, 17.4). |
| RIPEstat returns Valid, NotFound or a cached result | Discarded, not in the ledger (4.12). |
| Live Possession accepted but `buildPossession` returns null | Treated as not accepted: the controller restarts the finder queue and continues the search until the deadline. |
| A snapshot fails validation | Rejected, the next name is tried, no value from it is used (5.7). |
| No valid snapshot and no live hit | `unavailable` panel with TRY AGAIN and TITLE and the unavailable Doctor line. No Possession is invented (5.10, 17.5). |
| Finder gives up while the snapshot is still loading | The controller keeps `pendingGiveUp` and starts the possession (or `unavailable`) on the frame the load resolves. For the bundled loader that is the same task as the give-up. |
| Live Invalid confirmed before 8 s | The Possession is held in `heldPossession` and nothing is shown for it. The possession starts at exactly 8 s (F26). The calm lines keep playing until then and are dropped by `CalmLineScheduler.cancel()` when the possession starts (14.10). |
| Early give-up before 8 s (stream not live within 5 s, 5 consecutive failures) | The result waits until 8 s, then the bundled snapshot is used, or the `unavailable` panel when none is valid (F26). |
| `tsx` missing or failing to run the capture script | npm reports the error (`npx tsx` exit code). The task stops and asks the user to fix or run the script. No hand-written capture file is added, and no loader fallback exists. |
| Token missing in a Doctor line | The fallback variant is shown (14.5). |
| Subtitles off | No Doctor line is shown. HUD and Grimoire text stay (15.2). |
| `readPulse` throws | The tick catches it, counts it once in a debug counter, and continues with no pulse. |
| Any port throws in a controller callback | The error is caught at the callback boundary, logged once per message, and the phase machine stays on a phase with an exit. |
| Floor disposed during a search, a Grimoire or an ending | `dispose()` aborts calls, closes the stream, closes the Grimoire and re-enables input, and every late callback returns at once (1.6, 17.7). |
| Pointer lock lost while holding | The hold resets to 0 on the same frame, no try is counted (9.4). |
| E held continuously after completion | No second hold starts until release (9.6). |
| `holdSeconds` invalid | The Interactable is a normal one (16.1). |
| `retry` outside `bad-ending` | Ignored (1.10). |
| Capture script finds only one Cause before the deadline | Keeps the file it has, prints the missing Cause, exits 1 (5.5). |
| `prefers-reduced-motion` | Chest fixed at 1, no dawn camera rise, all sign letters at 0:06, straps hide at once. |

## Performance Notes

- The search runs from mount and ends the moment it settles, which can be before the 8 s minimum calm. The finder stops and aborts its calls then, so a held Possession costs nothing during the remaining wait: the only work in that time is the pulse pipeline and one `calmExit` check per tick (a few comparisons, no allocation). After the possession starts no finder, queue or `seen` set is alive, and the `CalmLineScheduler` is dropped. `tsx` is a devDependency used by one script and adds nothing to the app bundle.
- Per frame the Finale does one `readPulse`, one phase check, a few comparisons and, at 12 Hz, the chest, glow and CRT writes. `stats()` runs once per second. The Interaction system adds one tracker step, with no allocation.
- Draw calls added: 3 straps, 2 eyes and the CRT screen, six meshes. The Finale was about 20, so it stays well under the 80 limit. Racks and cables stay `InstancedMesh`. Straps and eyes share box geometries and one or two materials.
- The CRT is 128 by 64 RGBA, 32 KB. `texture.needsUpdate` is set only when the stop-motion tick changed. Texture total: shared bump map plus the CRT texture.
- Shadows: only hero props cast (the new meshes are not hero). Pixel ratio cap and light limits are unchanged. `setMood` changes colours only, no light is added.
- The finder holds at most 64 Candidates, each pointing at a `RisUpdate` the stream already allocated. The `seen` key set is bounded by the 30 s deadline.
- The ticker keeps 12 items. The Autopsy and Dawn DOM exist only while shown.
- DOM writes are diffed: `setHud` writes only changed parts, the hold bar writes when the integer percent changes, the dawn writes at most 12 times per second.
- Cleanup: `dispose()` closes the stream and removes every listener the floor registered through the scope. The `FinaleUi` removes all its nodes and listeners.

## Testing Strategy

### 9.1 Approach

Vitest and fast-check, `node` environment, no jsdom (18.1). Property tests use `numRuns: 100` or more and carry a comment `// Feature: finale-gameplay, Property N: <title>`. Each property is one fast-check test. The pure modules import no DOM global; DOM components and the Three.js presentation are checked by the existing floor mount tests (which run in `node` with the existing `THREE` usage) and by the manual list.

Required tests (18.2, 18.3) use only these telemetry sources, read from disk:

- `src/adapters/__fixtures__/ripestat-rpki-invalid-asn.json`, `ripestat-rpki-invalid-length.json`, `ripestat-rpki-valid.json`, `ripestat-rpki-unknown.json`.
- `src/adapters/__fixtures__/ris-live-rrc00-60s.json` (34 923 updates summarised, kept frames include 9 paths ending in an AS_SET and withdrawal-only updates).
- `data/cache/ris-live/*__ris-live-rrc00-sample.json`.
- `data/cache/finale/*.json`, the real captures of `npm run invalid:capture`.

Generators vary order, duplication, timing, which results arrive and which badge label is attached to a result. They never invent an ASN, a prefix, a rate or a timestamp (18.5). A test that needs a Possession builds it from a real capture or from a fixture pair through `buildPossession`.

The required finder tests use a fake clock and a fake `RpkiPort` that returns the real fixture bodies parsed by `parseRpkiValidation` with the fixture's own `resource` and `prefix` as the requested pair. The Candidates for those tests are the fixture query pairs, wrapped in a real RIS update from the fixture or capture. A fixture whose pair does not match a Candidate is never used for it, so the finder's consistency guard does not fire in tests.

The literal requirement values are asserted in one example test each (18.6): 8 s minimum calm, 30 s deadline (which is also the longest Calm_Phase), 1 call per second, 2 s hold, 4 pulses per second, 3 Mistakes.

`data/cache/finale/` must contain at least one valid capture for Property 6 to pass. The capture task therefore comes before the tests that read it. If `npm run invalid:capture` cannot finish, the implementer asks the user to run it with more time, and no hand-written file is added.

### 9.2 Test files

| File | Covers | Status |
|---|---|---|
| `src/floors/finale/__tests__/ledger.pbt.test.ts` | Property 1 (ledger, badge mapping) | REQUIRED (a) |
| `src/ui/__tests__/finaleStreamBadge.pbt.test.ts` | Property 1 (`streamBadgeState`, `toDataMode`) | REQUIRED (a) |
| `src/floors/finale/__tests__/rateMeter.pbt.test.ts` | Property 2 | REQUIRED (b) |
| `src/floors/finale/__tests__/candidateRules.pbt.test.ts` | Property 3: imports `candidateRules.ts`, the same file the capture script imports; includes the scan of `scripts/capture-invalid.ts` read as text (import of `candidateRules` present, no copy of the dedupe key or `isGloballyRoutable` logic) | REQUIRED (c) |
| `src/floors/finale/__tests__/finder.rate.pbt.test.ts` | Property 4: rate limit, deadline, and possession start time in four injected-clock cases (confirmed before 8 s: exactly 8 s; confirmed at or after 8 s: the confirmation frame; never confirmed: exactly 30 s with the snapshot; early give-up before 8 s: 8 s with the snapshot) | REQUIRED (d) |
| `src/floors/finale/__tests__/finder.accept.pbt.test.ts` | Property 5 | REQUIRED (e) |
| `src/floors/finale/__tests__/snapshot.pbt.test.ts` | Property 6, including every file of `data/cache/finale/` | REQUIRED (f) |
| `src/floors/finale/__tests__/cause.pbt.test.ts` | Property 7 | REQUIRED (g) |
| `src/floors/finale/__tests__/grimoire.pbt.test.ts` | Property 8 | REQUIRED (h) |
| `src/floors/finale/__tests__/tokenGuard.pbt.test.ts` | Property 9 | REQUIRED (i) |
| `src/floors/finale/__tests__/autopsy.ledger.pbt.test.ts` | Property 10 | REQUIRED (j) |
| `src/floors/finale/__tests__/terminology.test.ts` | Property 11 | REQUIRED (k) |
| `src/floors/finale/__tests__/finale.sourceRules.test.ts` | Property 12 (scans `src/floors/finale/` and `src/ui/finale/`) | REQUIRED (l) |
| `src/floors/finale/__tests__/phase.pbt.test.ts` | Property 13 | OPTIONAL |
| `src/engine/__tests__/hold.pbt.test.ts` | Property 14, interaction hold events | OPTIONAL |
| `src/floors/finale/__tests__/pulse.test.ts` | Property 15, chest and glow rules | OPTIONAL |
| `src/floors/finale/__tests__/glow.pbt.test.ts` | Property 16 | OPTIONAL |
| `src/floors/finale/__tests__/trace.pbt.test.ts` | Property 17 | OPTIONAL |
| `src/floors/finale/__tests__/controller.tries.test.ts` | Properties 18, 19 with a fake visuals and ui port | OPTIONAL |
| `src/floors/finale/__tests__/rank.pbt.test.ts` | Property 20 | OPTIONAL |
| `src/floors/finale/__tests__/tour.test.ts` | Property 21 with a fake clock | OPTIONAL |
| `src/ui/__tests__/screenState.finale.pbt.test.ts` | Property 22; `flow.returnToTitle` and `openPossessedFromGame` order | OPTIONAL |
| `src/engine/__tests__/lightingRig.mood.test.ts` | Property 23 (`moodThrob`), `setMood` blend and drain at 2 s | OPTIONAL |
| `src/floors/finale/__tests__/dawn.pbt.test.ts` | Properties 23 and 24 | OPTIONAL |
| `src/floors/finale/__tests__/calmLines.pbt.test.ts` | Property 25 | OPTIONAL |
| `src/floors/__tests__/finale.layout.test.ts`, `finale.lever.test.ts`, `floors.budget.test.ts`, `layouts.test.ts` | Updated for the new props, prompts, texture and the inert greybox | existing, updated |
| `src/ui/__tests__/flow.test.ts`, `gameHost.test.ts`, `screenState.pbt.test.ts`, `ui.examples.test.ts`, `src/engine/__tests__/lightingRig.test.ts` | Updated for the new ports, methods and mood | existing, updated |
| `src/ui/__tests__/finaleHud.contrast.test.ts` | `contrastRatio >= 7` for HUD and Grimoire plates | OPTIONAL |

Manual checks, each with steps and an expected result, go into `docs/PROGRESS.md` (18.7): a live run with a found Possession (if one appears within 30 seconds), a run with the bundled capture, three wrong tries to the bad ending, a correct try to the exorcism, the dawn, the Autopsy, TITLE then a fresh START, the Judge Tour finishing the Finale in 25 seconds (plus or minus 5), reduce flashing, and keyboard-only use of the Grimoire.

## Review Outcome and Open Items

For review before tasks are written:

1. **Marking step omitted.** Storyboard section 8 step 5 (tap the fake ASN or the offending prefix) is out of scope in the requirements. The Grimoire has no mark control. The seal choice is the only answer input.
2. **Tour uses the bundled capture and still runs the stream.** The tour never calls RIPEstat. The breathing, the badge and the ticker still use the RIS stream (live or replay). The Autopsy lists the capture as `CACHED_SNAPSHOT`.
3. **Compressed dawn.** In the tour the dawn cues are at 0, 3, 7.5 and 11 s after the exorcism, and the Doctor lines are cut by the next cue because a subtitle page lasts at least 2 s and about 7 s for a long line. The full lines show in a normal run.
4. **Retry.** Mistakes and run time accumulate across retries, the Possession is reused, and a retry skips the search, the calm lines and the 8 s minimum calm. Rank therefore punishes the slow, failing runs only through the time and the mistakes. If the team wants retries to show a fresh Possession instead, the session would clear `possession`.
5. **Success HUD wording.** `ROUTE REJECTED BY ROV` replaces the storyboard text, and the announcement is stated to be still Invalid (Cursed) with its cause.
6. **rrc00 wording.** The calm line says the number is the rate seen at the RIPE rrc00 collector. The calm Doctor lines are ordered explanation first (at calm 0 s) and rate line second (when the meter first has a number, about 5 s after mount at the earliest, or the recorded-sample variant at 5 s when the stream is not live), because a rate needs at least a 5 s live window. Both lines fall inside the 8 s minimum calm, so neither is cut by an early Invalid, which is held until 8 s.
7. **Live success is rare.** About 15 to 20 RIPEstat checks fit in the 30 s window at the observed latency. The design expects the bundled capture on most runs. The judges' video should say so honestly.
8. **The capture script needs network and may take minutes.** It stops after 600 s by default. If it fails to find both Causes, the implementer asks the user to run it again (possibly with `--max-seconds`) instead of editing files.
9. **World map stand-in.** The bad ending uses a CSS panel (`fn-finale-map`) until a clay map asset exists.
10. **Requirement 7.8 on verbatim lines.** The Doctor lines of 14.7 and 9.10 are verbatim and do not themselves say that routers perform Route Origin Validation and that the prefix holder creates the ROA. The design adds the statement in the Grimoire footer and in the sentence after the exorcism line, and the terminology test checks that no string says a router creates a ROA. Please confirm that this satisfies 7.8.
11. **ROA fallback.** When no ROA has the verdict for the cause, the Grimoire shows the first ROA of the list (a real record). With real RIPEstat data an `invalid_asn` or `invalid_length` status always comes with such a ROA, so this is a defensive rule.
12. **Bundled loader limit.** `BundledLoader.find` returns only the newest file per name. If the newest file for a name is invalid, older files of that name are not tried. The next name is tried.
13. **New seams beyond the requirement list.** `LightingRig.fadeLights` and `setFlashMode`, `HudView.setHidden`, `SceneManager.unmountCurrent`, `Interaction.update(dt)`, the `BadgeState` `detail` field, the barrel exports of the RIS and snapshot helpers, and the `PROMPTS` additions. All are optional parameters or additions.
14. **No sound and no SHARE.** Both are out of scope. The Doctor appears only in the Subtitle_Bar.
15. **Rank thresholds** (360, 480, 600 s with 0, 1, 2 mistakes) are placeholders in the Config_Module for a play test.
