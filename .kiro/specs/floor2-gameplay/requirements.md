# Requirements Document

## Introduction

This spec turns the greybox Floor 2 (Seance Ward) into the third playable floor of FRANKENET, as described in section 7 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. The game picks a real IODA outage event, moves the planchette across a flat clay map to a label with the entity name and the event start, and shows two candles: BGP (how many routes are still announced) and Active Probing (how many hosts still answer pings), each as flame height against the entity's own recent normal. The Doctor reads the signs. The player picks one of three Tarot cards, as DOM overlay cards, and places it on the planchette: The Power Cut, The Firewall or The Broken Route. A deterministic rules engine decides which card is right. A correct card relights the candles and unlocks the door to the Finale. A wrong card burns and The Doctor names the signal that contradicts it.

The spec builds on the existing engine (`src/engine/`), the greybox floor (`src/floors/floor2/`), the IODA adapter (`src/adapters/ioda.ts`: `getOutageEvents`, `getOutageSignalPair`, `parseSignals`), the ghost loader (`findGhost`, `listGhostEvents`), the UI kit (`src/ui/`) and the patterns of `src/floors/floor1/` and `src/floors/finale/`: an inert `createFloor2()` without deps, a deps override registered in `src/ui/app.ts`, a controller with no DOM and no Three.js dependency, and ports for everything else.

Network facts that this spec must keep correct: the verdict comes only from the two IODA signals compared with the entity's own baseline (never absolute values); the rules engine decides and no language model may change the verdict; a Doctor line states what the signals show and does not claim a human action or a cause that the two signals cannot prove; ASNs display as `AS32934`.

Decisions taken in the request that created this spec:

1. Only two candles: BGP and Active Probing. There is no Telescope candle.
2. The map is a flat clay plane with the entity label. There is no planchette physics. A stepped slide is enough.
3. Tarot cards are DOM overlay cards, not 3D.
4. The verdict is decided by a rules engine from the two signals. An event is used only when its verdict is clear (not Inconclusive). Otherwise the floor uses a ghost event with the `HISTORICAL_GHOST` badge.
5. Only 2 tests are required (the rules engine, and the event selection). Every other test is optional and marked with `*` in the task list.

**Rules decision (2026-11-23).** The maintainer chose option A, the depth split: The Power Cut needs a BGP drop between 50% and 90%, and The Broken Route has a second branch for a BGP drop of 90% or more with probing down. The 90% boundary (`GONE`) is a placeholder, to be checked against the real ghost after capture. Steering `network-accuracy.md`, the section 7 hint lines of the storyboard and `docs/PROGRESS.md` are already updated.

**Data decision (2026-11-23).** IODA returns no series for October 2021 or before January 2022 (logged in `docs/AGENT_CATCHES.md`), so the Facebook 2021 event is kept only as Doctor story text and not as data. The ghost is Rogers AS812 on 2022-07-08, which IODA serves with both signals. Its manifest `title` and `occurredAt` are shown to the maintainer before they are written (task 1.3). If the capture fails, the best recent clear live event is bundled as a `CACHED_SNAPSHOT`.

Out of scope: the Telescope candle, planchette physics, 3D Tarot cards, real sound, the Autopsy ledger wiring (the controller exposes the Mistake count and the data used, the wiring is a later spec), Journal entries, Cloudflare Radar, RPKI checks on this floor, and any language model text.

## Glossary

- **Floor2**: the `floor2` floor module created by `createFloor2` in `src/floors/floor2/`.
- **Floor2_Controller**: the pure state machine and orchestration of this spec. It owns the Floor2_Phase, the Outage_Case, the verdict, the burned cards and the Mistake count. It has no DOM and no Three.js dependency.
- **Floor2_Phase**: one of `loading`, `reading`, `choosing`, `done`, `unavailable`.
- **Floor2_Deps**: the object passed to `createFloor2(deps)`: clock, subtitle port, signals port, ghost port, HUD and card overlay port, visuals port, Judge_Tour flag, flash mode, reduced motion flag and engine ports. `createFloor2()` without deps stays inert (the greybox).
- **Signals_Port**: the port that wraps `getOutageEvents` and `getOutageSignalPair` from `src/adapters/`. Floor2 makes no network call outside this port.
- **Ghost_Port**: the port that wraps the ghost loader and returns one real captured outage (both series, the event data and the manifest) with the badge `HISTORICAL_GHOST`, or null.
- **Outage_Event**: an `OutageEvent` returned by the IODA adapter (`entityType`, `entityCode`, `entityName`, `start` in epoch seconds, `durationSeconds`, `score`).
- **Outage_Case**: the data of one round: the entity, the event start, the BGP series, the Probing series, the provenance, and the Signal_Metrics and the verdict computed from them.
- **BGP_Signal** and **Probing_Signal**: the IODA `bgp` series (visible routes) and `ping-slash24` series (responding /24 blocks) of the Outage_Case entity, as returned by the adapter, with `null` gaps kept.
- **Baseline**: the median of the non-null values of a signal before the event start, inside the Case_Window.
- **Case_Window**: the time range requested for the pair of signals: `Config_Module.window.baselineSeconds` (12 h) before the event start up to the event end, and at most `Config_Module.window.maxEventSeconds` (24 h) after the start. Both signals use the same window, and `maxPoints` is chosen so that the series step is `Config_Module.window.stepSeconds` (1800 s).
- **Sustained_Low**: the lowest level that a signal held for at least `Config_Module.rules.sustainSeconds` (3600 s, which is 2 points at a 1800 s step) of consecutive non-null points inside the event part of the Case_Window. For every run of that many consecutive points take the highest value in the run, and the Sustained_Low is the lowest of those values. A single point never sets the Sustained_Low.
- **Signal_Metrics**: for each signal, the Baseline, the Sustained_Low, the percent of normal (`Sustained_Low / Baseline`, 0 to 100 and above 100 clamped to 100 for display) and the drop (`1 - Sustained_Low / Baseline`, clamped to 0 to 1).
- **Rules_Engine**: the pure function `decideVerdict(metrics)` that returns one of `power-cut`, `firewall`, `broken-route` or `inconclusive`, with the reason. No other code decides a verdict.
- **Clear_Verdict**: a verdict that is not `inconclusive`.
- **Card**: one of the three Tarot cards: `power-cut` (The Power Cut), `firewall` (The Firewall), `broken-route` (The Broken Route).
- **Card_Overlay**: the DOM overlay with the three Cards, built through the UI port.
- **Burned_Card**: a Card that was chosen wrongly in the current Outage_Case. It cannot be chosen again in that case.
- **Candle**: one of the two signal candles `candle-bgp` and `candle-probing` of the layout, with a flame whose height is the percent of normal of its signal.
- **Planchette_Slide**: the stepped move of the planchette from its rest position to the landing spot of the Outage_Case, on the Stop_Motion_Clock.
- **Map_Plane**: the flat clay plane on the Ouija table that stands for the world map. It carries the entity label and a glow region.
- **Entity_Label**: the text on the Map_Plane: the entity name (an ASN as `AS32934` plus its name, a country as its name plus code) and the event start time.
- **Provenance_Badge**: the badge `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST` from the provenance of the adapter result. The UI shows `LIVE_STREAM` as LIVE and `CACHED_SNAPSHOT` as CACHED.
- **Doctor_Line**: a line of The Doctor from section 7, shown through `App.subtitles`.
- **Token_Guard**: the rule that a Doctor_Line with a missing `{token}` is replaced by its fallback variant, or is not shown when it has no fallback variant.
- **Judge_Tour** and **Judge_Tour_Script**: as in the Floor 1 spec. The script plays Floor2 without player input in 12 seconds.
- **Config_Module**: `src/floors/floor2/config.ts`, which holds every tuning value of this spec. The numbers in these requirements are its default values.
- **Engine**, **Interactable**, **SceneManager**, **Stop_Motion_Clock**, **Mid_Range_Laptop**, **Subtitle_Bar**: as defined in the engine-and-greybox and ui-kit-and-title specs.

## Requirements

### Requirement 1: Floor 2 session, phases and ports

**User Story:** As a maintainer, I want Floor 2 to follow the Floor 1 and Finale pattern of an inert factory, a pure controller and ports, so that the logic is testable in `node` and the floor stays safe when no deps are given.

#### Acceptance Criteria

1. THE Floor2_Controller SHALL hold the Floor2_Phase as a pure state and SHALL accept only these transitions: `loading` to `reading`, `loading` to `unavailable`, `reading` to `choosing`, `choosing` to `choosing` (a wrong Card), `choosing` to `done` (the right Card).
2. IF a transition request is not listed in criterion 1, THEN THE Floor2_Controller SHALL leave the Floor2_Phase, the Outage_Case and the Burned_Cards unchanged, SHALL not throw, and SHALL report the request as rejected to the caller.
3. WHEN `createFloor2()` is called without deps, THE Floor2 SHALL behave as the existing greybox floor, with no IODA call, no Doctor_Line, no Card_Overlay and no verdict.
4. WHERE `createFloor2(deps)` is called with Floor2_Deps, THE Floor2 SHALL activate the gameplay through the Floor2_Controller.
5. WHEN `src/ui/app.ts` builds the floor registry and the caller supplies no `floor2` override, THE App SHALL register `createFloor2(deps)` with the real Floor2_Deps for the `floor2` floor, in the same way as for Floor 1 and the Finale.
6. THE Floor2_Controller SHALL run with fake ports in `node`, with no DOM, no WebGL and no timers other than the injected clock.
7. WHEN Floor2 unmounts, THE Floor2 SHALL cancel every pending IODA request through its abort signal, remove every listener and timer, close the Card_Overlay and release every geometry, material and texture that Floor2 created. After unmount, no callback of Floor2 SHALL run.
8. WHEN Floor2 is mounted again, THE Floor2_Controller SHALL start with no Outage_Case, no Burned_Card and a Mistake count of 0.
9. THE Floor2 and the Floor2_Controller SHALL make every network call through `src/adapters/`.

### Requirement 2: Choosing the outage: live event or ghost

**User Story:** As a player, I want the floor to show me a real outage, and only one that the rules can read clearly, so that the lesson is not a guess.

#### Acceptance Criteria

1. WHEN Floor2 mounts with deps and the Judge_Tour is off, THE Floor2_Controller SHALL request the IODA outage events of the last 7 days through the Signals_Port, for `country` and for `asn` entities, and SHALL set the Floor2_Phase to `loading`.
2. THE Floor2_Controller SHALL consider only events whose `datasource` is `bgp` or `ping-slash24`, because those are the two signals the rules read (an event of another datasource, such as `merit-nt`, SHALL be ignored). It SHALL order the candidate events by `score` descending, then by `start` descending, then by `entityCode` ascending, SHALL drop a second event of the same entity, and SHALL keep at most `Config_Module.selection.maxCandidates` (3) candidates. The event `start` is the anchor of the Case_Window.
3. FOR each candidate in that order, THE Floor2_Controller SHALL request the BGP_Signal and the Probing_Signal of the Case_Window through the Signals_Port (one pair, one shared window), SHALL compute the Signal_Metrics and SHALL ask the Rules_Engine for the verdict.
4. THE Floor2_Controller SHALL use the first candidate whose verdict is a Clear_Verdict and SHALL stop asking for further candidates.
5. IF a candidate has no Baseline (fewer than `Config_Module.rules.minBaselinePoints` non-null baseline points, or a Baseline of 0), or fewer than the points of `sustainSeconds` of non-null event points, or a failed signal request, or a returned series `step` above `Config_Module.window.maxStepSeconds` (3600 s, because the real Rogers series reads as a different verdict at 3600 s than at 1800 s), THEN THE Floor2_Controller SHALL treat its verdict as `inconclusive` and SHALL go on to the next candidate. The reason SHALL be kept for the log and never shown as a verdict.
6. IF no candidate has a Clear_Verdict, or no event exists, or the whole selection takes longer than `Config_Module.selection.timeoutSeconds`, THEN THE Floor2_Controller SHALL ask the Ghost_Port for the ghost outage.
7. WHEN the Ghost_Port returns a ghost, THE Floor2_Controller SHALL build the Outage_Case from its two captured series with the badge `HISTORICAL_GHOST`, SHALL show the ghost notice of requirement 8, and SHALL run the same Rules_Engine on it. IF the Rules_Engine gives `inconclusive` for the ghost, THEN the ghost SHALL be treated as not usable and the floor SHALL apply criterion 8.
8. IF neither a live event nor a ghost gives a Clear_Verdict, THEN THE Floor2_Controller SHALL set the Floor2_Phase to `unavailable` and SHALL show the unavailable state with Try again and Back to title. THE Floor2_Controller SHALL never build an Outage_Case from invented, hand-written or smoothed values.
9. THE Floor2_Controller SHALL take the data of a live Outage_Case only from adapter results. The badge SHALL be the one the adapter reports, so a cached or bundled IODA answer is shown as CACHED and not as LIVE.
10. WHEN a result arrives after Floor2 was disposed or after a newer request began, THE Floor2_Controller SHALL ignore it.
11. IF the ghost event exists but the Ghost_Port cannot load both series (a file missing, malformed or with only one signal), THEN THE Ghost_Port SHALL return null and THE Floor2_Controller SHALL apply criterion 8.

### Requirement 3: The rules engine

**User Story:** As a network engineer, I want the verdict to come from fixed rules over the two signals, so that the Doctor is predictable and never guesses.

#### Acceptance Criteria

1. THE Rules_Engine SHALL be a pure function of the Signal_Metrics and the Config_Module thresholds. It SHALL use no clock, no randomness, no network and no language model.
2. THE Rules_Engine SHALL compare each signal only with its own Baseline. It SHALL never use an absolute value.
3. THE Rules_Engine SHALL return `power-cut` (Power or physical blackout) WHEN the Probing_Signal drop is over 50% AND the BGP_Signal drop is over 50% and under `Config_Module.rules.goneBgpDrop` (0.90).
4. THE Rules_Engine SHALL return `firewall` (Firewall or traffic shutdown) WHEN the Probing_Signal drop is over 50% AND the BGP_Signal drop is under 15%.
5. THE Rules_Engine SHALL return `broken-route` (BGP routing failure) WHEN the BGP_Signal drop is over 40% AND the Probing_Signal drop is under 30% (branch `routes-down-hosts-up`), OR WHEN the BGP_Signal drop is `goneBgpDrop` (0.90) or more AND the Probing_Signal drop is over 50% (branch `routes-gone`).
6. THE Rules_Engine SHALL evaluate the rules in the order `power-cut`, `firewall`, `broken-route` and SHALL return `inconclusive` for any other combination, including a missing signal.
7. THE RFC 6811 Invalid-origin branch of the BGP routing failure rule is not evaluated on Floor 2, because Floor 2 makes no RIPEstat or Radar call. THE Rules_Engine SHALL document this in a code comment.
8. THE Rules_Engine SHALL return, with the verdict, the Signal_Metrics it used and the rule branch that fired, so that The Doctor and the wrong-card explanation use the same numbers.
9. WHEN The Doctor shows a verdict or a hint, THE Floor2 SHALL use only the verdict of the Rules_Engine. A language model, if one is added later, SHALL only rephrase the text and SHALL not change the verdict.
10. THE Config_Module SHALL hold every threshold of this requirement, so that a test and the rules read the same values.

### Requirement 4: The two candles

**User Story:** As a student, I want two flames that show how much of each signal is left, so that I can read the outage with my own eyes.

#### Acceptance Criteria

1. WHEN the Outage_Case is ready, THE Floor2 SHALL set the flame height of `candle-bgp` to the BGP_Signal percent of normal and the flame height of `candle-probing` to the Probing_Signal percent of normal, each clamped to 0 to 100% and passed to `setFlameHeight` as 0 to 1.
2. THE Floor2 SHALL build no flame, no light and no body for `candle-telescope` when it runs with deps, and SHALL show no text about a third signal. WHEN `createFloor2()` runs without deps, THE Floor2 SHALL keep the greybox with all three candles.
3. THE Floor2 SHALL show the percent of each signal as text next to its candle ("BGP routes 3% of normal", "Active probing 2% of normal"), so that the information never depends on the flame height alone.
4. THE Floor2 SHALL keep the flame heights stepped on the Stop_Motion_Clock and SHALL not flash. WHILE `prefers-reduced-motion: reduce` is set, THE Floor2 SHALL set the flame heights without animation.
5. THE Floor2 SHALL label the percent of normal as relative to the entity's own recent normal, and SHALL show no absolute count as a percent.
6. WHEN the player picks the right Card, THE Floor2 SHALL relight both candles to the full flame height.

### Requirement 5: The map and the planchette

**User Story:** As a player, I want the planchette to slide to the place of the outage, so that the floor feels like a seance.

#### Acceptance Criteria

1. THE Floor2 SHALL show the Map_Plane as a flat clay plane on the Ouija table with the Entity_Label.
2. WHEN the Outage_Case is ready, THE Floor2 SHALL run the Planchette_Slide from the rest position to the landing spot of the case, in at most `Config_Module.slide.steps` (8) steps on the Stop_Motion_Clock, with no physics.
3. THE Floor2_Controller SHALL compute the landing spot as a pure function of the entity code and the list of `Config_Module.slide.spots`, so that the same entity always lands on the same spot and no `Math.random()` is used.
4. THE Entity_Label SHALL show the entity name and the event start time, as in the line "The spirits point to {entity}".
5. WHEN `createFloor2(deps)` runs, THE Floor2 SHALL replace the idle sway of the greybox by the Planchette_Slide, and WHEN `createFloor2()` runs without deps, THE Floor2 SHALL keep the idle sway.
6. WHILE `prefers-reduced-motion: reduce` is set, THE Floor2 SHALL move the planchette to the landing spot in one step.
7. THE Map_Plane SHALL be one mesh with one canvas texture for the label. The floor SHALL add at most 3 draw calls to the greybox floor.

### Requirement 6: The Tarot cards and the choice

**User Story:** As a player, I want to place one of three cards on the planchette, so that I commit to a reading and learn from a wrong one.

#### Acceptance Criteria

1. WHEN the Floor2_Phase is `choosing` and the player interacts with any `tarot-*` prop or presses the Card_Overlay key, THE Floor2 SHALL open the Card_Overlay with the three Cards: The Power Cut, The Firewall, The Broken Route.
2. THE Card_Overlay SHALL be a DOM overlay, operable by keyboard, with a focus trap, a visible focus outline, an accessible name for each Card, an Escape key that closes it, and a short plain-words description under each Card name.
3. WHEN the player chooses a Card, THE Floor2_Controller SHALL compare it with the verdict of the Rules_Engine and nothing else.
4. WHEN the chosen Card equals the verdict, THE Floor2_Controller SHALL set the Floor2_Phase to `done`, SHALL play the correct sequence of requirement 8 and SHALL unlock the finale door.
5. WHEN the chosen Card does not equal the verdict, THE Floor2_Controller SHALL add one Mistake, SHALL mark the Card as a Burned_Card, SHALL keep the Floor2_Phase `choosing`, and SHALL show the wrong-card Doctor_Line of requirement 7.
6. THE Floor2_Controller SHALL accept no Card that is a Burned_Card, and SHALL accept no choice while the Floor2_Phase is not `choosing`.
7. THE Card_Overlay SHALL show a Burned_Card as burned with the text "burned", and SHALL not rely on colour or animation alone. WHILE `flashMode` returns `pulse` or `prefers-reduced-motion: reduce` is set, THE Card_Overlay SHALL show the burn without flashing or fast motion.
8. THE Floor2_Controller SHALL expose the Mistake count of Floor2. Because only one of three Cards is right, the count is 0, 1 or 2 per Outage_Case.
9. THE Floor2 SHALL not tell the player the verdict before the correct Card is chosen, other than through the hint Doctor_Lines of requirement 7.

### Requirement 7: The Doctor's lines

**User Story:** As a student, I want every line of The Doctor to carry the real reason in plain words, so that each reading teaches one real idea.

#### Acceptance Criteria

1. THE Floor2 SHALL show these Doctor_Lines through `App.subtitles`: the planchette-stops line, the reading-candles line, one hint line for the verdict (see criterion 4), the wrong-card line and the correct line.
2. THE planchette-stops line SHALL fill `{entity}` and `{timeAgo}`. THE reading-candles line SHALL fill `{bgpPct}` and `{probePct}` from the Signal_Metrics, rounded to whole percents.
3. THE wrong-card line SHALL name the contradicting signal, its percent of normal, and the wrong Card. THE Floor2_Controller SHALL choose the contradicting signal by a pure function of the chosen Card and the verdict, so that the named signal and percent are the ones in the Signal_Metrics. The line SHALL have a variant for a signal that is still up and a variant for a signal that has already fallen.
4. THE hint lines SHALL state only what the signals show. A hint SHALL not claim that a person, a configuration change or a power failure is the cause, because the two signals cannot prove a cause. The hint for `broken-route` has a variant for each rule branch, in the wording of the updated storyboard section 7.
5. THE correct line SHALL fill `{entity}` and `{verdictText}` with the name of the signal pattern, SHALL say that the flames show the pattern and not the cause, and SHALL contain the sentence that real people lost their connection to the world in this event, in the wording of section 7, only when the badge is LIVE or CACHED or the case is a historical ghost described as a past event. A Doctor story line about the Facebook outage of October 2021 MAY follow the correct line for the `routes-gone` branch. It SHALL be marked as a story and not as telemetry, SHALL carry no value and no badge, and SHALL not be offered as data of this case.
6. THE Floor2 SHALL apply the Token_Guard to every Doctor_Line. A line with a missing token SHALL use its fallback variant, and a line with no fallback SHALL not be shown and not be announced.
7. THE Doctor_Lines SHALL live in typed constants in `src/floors/floor2/strings.ts`, with no sentence-like literal in the controller.
8. THE Doctor_Lines SHALL be announced through the aria-live region and shown as subtitles, so that they never depend on voice.
9. THE Floor2 SHALL name an entity that is an ASN as `AS32934` and SHALL accept no other ASN spelling in the text.

### Requirement 8: Provenance, HUD and the correct sequence

**User Story:** As a network engineer, I want to know whether the outage on the table is live, cached or historical, so that I can trust what I see.

#### Acceptance Criteria

1. THE Floor2 SHALL show a Provenance_Badge in the HUD for the Outage_Case: LIVE for `LIVE_STREAM`, CACHED for `CACHED_SNAPSHOT`, `HISTORICAL_GHOST` for a ghost. WHILE the Floor2_Phase is `loading`, THE HUD SHALL show no badge.
2. THE HUD SHALL show the entity, and, for CACHED and ghost data, the `capturedAt` of the data and its source.
3. WHEN the Outage_Case is a ghost, THE HUD SHALL show a notice that names the event from the manifest (`title`, `occurredAt`) and says that it is a past event shown because no live event had a clear verdict.
4. THE Floor2 SHALL show no signal value, entity or time that is not present in the adapter result or the ghost snapshot of the Outage_Case.
5. WHEN the player picks the right Card, THE Floor2 SHALL relight the candles, glow the Map_Plane region, show the correct Doctor_Line and unlock the finale door, so that entering `finale-door-zone` ends the floor through the SceneManager.
6. WHILE the Floor2_Phase is not `done`, THE finale door SHALL stay locked with its existing prompt.
7. WHEN the Floor2_Phase is `done`, THE Floor2 SHALL accept no further Card and no further score.
8. THE Floor2_Controller SHALL expose, for a later Autopsy spec, the Mistake count and the data used (source, badge, `capturedAt`, ghost event if any).

### Requirement 9: Judge Tour

**User Story:** As a hackathon judge, I want Floor 2 to play itself in 12 seconds, so that I can see it work in the 90 Second Judge Tour.

#### Acceptance Criteria

1. WHILE the Judge_Tour is on, THE Floor2 SHALL make no IODA request and SHALL use the Ghost_Port, then the bundled case of requirement 10 if the ghost is missing, with its real badge.
2. WHILE the Judge_Tour is on, THE Judge_Tour_Script SHALL run on the injected clock: the Planchette_Slide in the first 4 seconds, the candles and the reading-candles line from 4 to 6 seconds, the right Card flying onto the planchette from 6 to 9 seconds, the correct line and the door unlocking from 9 to 12 seconds.
3. WHEN the Judge_Tour is on, THE Floor2 SHALL end after `Config_Module.tour.seconds` (12) seconds from the start of the Planchette_Slide, with 0 Mistakes.
4. THE Judge_Tour_Script SHALL choose the Card from the verdict of the Rules_Engine and SHALL not hold a fixed answer.
5. IF no usable ghost or bundled case exists in the Judge_Tour, THEN THE Floor2 SHALL show the unavailable state and SHALL let the player continue to the Finale, as the Finale does for its unavailable state.
6. THE Judge_Tour SHALL stay playable with the network off.

### Requirement 10: Data that must exist for the floor to always run

**User Story:** As the maintainer, I want the floor to run with no network and no live event, so that the demo never fails.

#### Acceptance Criteria

1. THE project SHALL ship at least one real, captured outage case that the Rules_Engine reads as a Clear_Verdict, bundled under `data/cache/`, with `source`, `capturedAt` (ISO 8601 UTC), `provenance` and the untouched raw responses of the IODA events and of both signals. It SHALL be captured by a script from the real IODA API. It SHALL not be hand-written, edited or smoothed.
2. THE ghost SHALL be the first of these real events for which IODA returns both `bgp` and `ping-slash24` and the Rules_Engine gives a Clear_Verdict: Rogers AS812 around 2022-07-08, then Optus AS4804 around 2023-11-08. The event start SHALL be read from the IODA events endpoint and not assumed. It SHALL have the badge `HISTORICAL_GHOST` and a manifest whose `title` and `occurredAt` the maintainer has confirmed before they are written.
3. IF neither event qualifies, THEN THE project SHALL bundle the best recent clear live event as a `CACHED_SNAPSHOT`, and THE Floor2 SHALL show the badge that the file declares.
4. THE Facebook 2021 event SHALL appear only in Doctor story text. No file of that event SHALL be used as data, because IODA has no series for that date.
5. IF no usable bundled case can be captured, THEN THE gap SHALL be recorded in `docs/PROGRESS.md` and the Judge_Tour SHALL follow requirement 9.5.
6. WHEN the ghost is captured, THE project SHALL run the Rules_Engine on the captured files, SHALL compare the verdict and the drops with the checks recorded in `docs/AGENT_CATCHES.md` (2026-11-23), and SHALL log the result there, including whether the `0.90` boundary still holds.

### Requirement 11: Accessibility, performance and boundaries

**User Story:** As any player, I want the floor to be readable without colour or motion, and to run at 60 FPS.

#### Acceptance Criteria

1. THE Floor2 SHALL show every state (candle level, burned Card, verdict) also as text or an icon.
2. THE Floor2 SHALL not flash. WHILE `prefers-reduced-motion: reduce` is set, THE Floor2 SHALL replace the Planchette_Slide, flame movement and burn effect by instant changes.
3. THE Floor2 SHALL reuse its geometries and materials, create no geometry or material per frame, and add at most 4 draw calls to the greybox floor.
4. THE Floor2 SHALL keep the greybox limit of 8 point lights. With two signal candles the floor SHALL use 6 point lights.
5. THE Floor2 and its UI SHALL contain no `Math.random()`, no `any`, no `fetch(` and no `new WebSocket(` outside `src/adapters/`.

### Requirement 12: Tests

**User Story:** As a maintainer, I want only the most valuable tests required, so that the floor ships on time.

#### Acceptance Criteria

1. THE project SHALL include a required test of the Rules_Engine: for generated Signal_Metrics and for the boundary values 15%, 30%, 40%, 50% and 90%, the verdict is exactly the one the rules of requirement 3 give, `inconclusive` otherwise, and a drop is never computed from an absolute value.
2. THE project SHALL include a required test of the event selection: with fake ports, the first Clear_Verdict candidate is used, an `inconclusive` candidate is skipped, the ghost with the badge `HISTORICAL_GHOST` is used when no live candidate is clear, and the unavailable state is shown, with no invented data, when no ghost exists.
3. Every other test SHALL be optional and marked with `*` in the task list.
4. No test SHALL use `Math.random()` for telemetry. A test case built from a made-up series SHALL be labelled "constructed" in its name.
