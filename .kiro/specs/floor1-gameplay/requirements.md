# Requirements Document

## Introduction

This spec turns the greybox Floor 1 (Routing Labyrinth) into the second playable floor of FRANKENET, as described in section 6 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. A real Globalping traceroute is started from the Prologue. The entrance hall offers up to 3 archways, one per probe result. Each corridor is lined with one lantern per hop, and each lantern shows a hop card with the hop number, the IP address, the ASN and the round-trip time. The player walks a corridor to its target door, which ends the floor. The corridor with the lowest final-hop RTT gives full marks. Any other corridor passes, and The Doctor explains the difference.

The spec builds on the existing engine (`src/engine/`), the greybox floor (`src/floors/floor1/`), the traceroute adapter (`src/adapters/globalping.ts`, with `prefetchTraceroute` and `getTraceroute`), the UI kit (`src/ui/`) and the patterns of `src/floors/prologue/` and `src/floors/finale/`: an inert `createFloor1()` without deps, a deps override registered in `src/ui/app.ts`, a controller with no DOM and no Three.js dependency, and ports for everything else.

Network facts that this spec must keep correct: a traceroute shows one path per probe, a hop that does not answer is not necessarily broken, and the RTT of a hop can be lower than the RTT of the hop before it. The probe ASN is never shown as a hop ASN.

Decisions taken during clarification:

1. Picking 8.8.8.8 or 9.9.9.9 at the entrance starts a new live Globalping measurement, shows a short loading state, and on failure or rate limit uses the bundled snapshot with the CACHED badge.
2. With fewer than 3 probe results, only the returned corridors are built (1 or 2 archways), and the badge stays LIVE.
3. Only the RTT-to-lantern mapping test and the "no hop dropped" test are required. Every other test is optional and marked with `*` in the task list.
4. The Globalping `locations` field accepts a `magic` string. The Globalping site documents the `magic` field as the location input of all its tools, so `{ magic: "SG" }` is valid. The adapter type `TracerouteQuery.locations` already allows `magic`.

Amendment: the Prologue spec listed the Floor 1 prefetch as out of scope. This spec adds the prefetch call on Prologue mount. The prefetch goes through `src/adapters/`, so the rule of the Prologue spec that the Prologue makes no network call of its own still holds.

Out of scope: real sound, the Autopsy Report mistake count for Floor 1 (the controller exposes the count, the Autopsy wiring is a later spec), a router configuration output, and Floor 2 and the Finale.

## Glossary

- **Floor1**: the `floor1` floor module created by `createFloor1` in `src/floors/floor1/`.
- **Floor1_Controller**: the pure state machine and orchestration of this spec. The Floor1_Controller owns the Floor1_Phase, the target choice, the Corridor_Models and the score. The Floor1_Controller has no DOM and no Three.js dependency.
- **Floor1_Phase**: one of `loading`, `hall`, `corridor`, `done`.
- **Floor1_Deps**: the object passed to `createFloor1(deps)` that carries the clock, the subtitle port, the HUD port, the traceroute port, the visuals port, the Judge_Tour flag, the flash mode, the reduced motion flag and the engine ports. `createFloor1()` without deps stays inert (the greybox).
- **Traceroute_Port**: the port that wraps `getTraceroute` and `prefetchTraceroute` from `src/adapters/`. Floor1 makes no network call outside this port.
- **Target**: the destination of the traceroute: `1.1.1.1`, `8.8.8.8` or `9.9.9.9`. The default Target is `1.1.1.1`.
- **Target_Choice**: the entrance control with which the player picks the Target.
- **Probe_Result**: one entry of `TracerouteMeasurement.results`, typed `ProbeTrace`, with its `probe` and its `hops`.
- **Corridor_Model**: the view model of one corridor, built from one Probe_Result with `status` `finished` and at least 1 hop. The Corridor_Model holds the archway label, the Hop_Cards and the final-hop RTT.
- **Corridor**: one of the corridors `a`, `b`, `c` of the Floor1 layout.
- **Archway_Label**: the text above an archway: the probe network name and ASN (`AS` prefix), the probe city, and the total hop count.
- **Hop**: one `TraceHop` of a Probe_Result.
- **Lantern**: the light that stands for one Hop in a Corridor.
- **Hop_Card**: the card of a Lantern with the hop number, the IP address, the ASN text and the RTT.
- **ASN_Text**: `AS` followed by the number (for example `AS13335`) when `asnStatus` is `resolved` and `asn` is set, a list of the `asns` joined by `/` when `asnStatus` is `resolved` and several origins exist, `private` when `asnStatus` is `private`, and `unresolved` otherwise.
- **Hop_RTT**: `rttAvgMs` of a Hop, in milliseconds, shown with one decimal. A Hop with `timedOut` true has no Hop_RTT.
- **Lantern_State**: one of `steady` (Hop_RTT under 50 ms), `flicker` (Hop_RTT from 50 ms to 150 ms inclusive), `strobe` (Hop_RTT over 150 ms), `dark` (the Hop timed out).
- **Final_RTT**: the Hop_RTT of the last Hop of a Corridor_Model. A Corridor_Model whose last Hop timed out has no Final_RTT and is unranked.
- **Fastest_Corridor**: the ranked Corridor with the lowest Final_RTT. When several Corridors share the lowest Final_RTT, all of them are Fastest_Corridors.
- **Target_Door**: the prop `target-door-{letter}` at the far end of a Corridor, with its zone `target-zone-{letter}`.
- **Provenance_Badge**: the badge `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST` taken from the provenance of the adapter result. The UI shows `LIVE_STREAM` as LIVE and `CACHED_SNAPSHOT` as CACHED.
- **Bundled_Snapshot**: the 3-probe traceroute snapshot shipped with the game and captured from the real Globalping API, with `source`, `capturedAt` and the raw response.
- **Doctor_Line**: a line of The Doctor from section 6, shown through `App.subtitles` (`src/ui/subtitleBar.ts`).
- **Token_Guard**: the rule that a Doctor_Line with a missing `{token}` is replaced by its fallback variant, or is not shown when it has no fallback variant.
- **Judge_Tour**: the 90 Second Judge Tour, read from `ScreenState.judgeTour` and `GameHost.judgeTour`.
- **Judge_Tour_Script**: the timed sequence that plays Floor1 without player input when the Judge_Tour is on.
- **Config_Module**: `src/floors/floor1/config.ts`, which holds every tuning value of this spec. The numbers in these requirements are its default values.
- **Prologue**: the `prologue` floor module of `src/floors/prologue/`.
- **Engine**, **Interactable**, **SceneManager**, **Stop_Motion_Clock**, **Mid_Range_Laptop**: as defined in the engine-and-greybox spec.
- **Subtitle_Bar**: as defined in the ui-kit-and-title spec.

## Requirements

### Requirement 1: Traceroute prefetch from the Prologue

**User Story:** As a player, I want the Floor 1 traceroute to be measured while I solve the Prologue, so that the labyrinth is ready when I arrive.

#### Acceptance Criteria

1. WHEN the Prologue mounts with deps, THE Prologue SHALL call `prefetchTraceroute` once with the Target `1.1.1.1`, `locations` equal to `[{ magic: "SG" }]` and `limit` equal to 3.
2. WHEN the Prologue is mounted again after a return to the title, THE Prologue SHALL call `prefetchTraceroute` once more with the same query.
3. WHEN `createPrologue()` is called without deps, THE Prologue SHALL make no prefetch call.
4. THE Floor1_Controller SHALL start its default measurement with `getTraceroute` and the same query as the prefetch, so that the call joins the measurement that is in flight or reads the local cache.
5. THE Config_Module SHALL hold the query values of criterion 1: the Target list, the default Target, the `magic` value and the probe limit.
6. THE Floor1 and the Prologue SHALL make every network call through `src/adapters/`.

### Requirement 2: Floor 1 session, phases and ports

**User Story:** As a maintainer, I want Floor 1 to follow the Prologue and Finale pattern of an inert factory, a pure controller and ports, so that the logic is testable in `node` and the floor stays safe when no deps are given.

#### Acceptance Criteria

1. THE Floor1_Controller SHALL hold the Floor1_Phase as a pure state and SHALL accept only these transitions: `loading` to `hall`, `hall` to `loading` (a new Target is picked), `hall` to `corridor`, `corridor` to `hall`, `corridor` to `done`.
2. IF a transition request is not listed in criterion 1, THEN THE Floor1_Controller SHALL leave the Floor1_Phase, the Target and the Corridor_Models unchanged, SHALL not throw, and SHALL report the request as rejected to the caller.
3. WHEN `createFloor1()` is called without deps, THE Floor1 SHALL behave as the existing greybox floor, with no traceroute call, no Hop_Card and no scoring.
4. WHERE `createFloor1(deps)` is called with Floor1_Deps, THE Floor1 SHALL activate the gameplay through the Floor1_Controller.
5. WHEN `src/ui/app.ts` builds the floor registry and the caller supplies no `floor1` override, THE App SHALL register `createFloor1(deps)` with the real Floor1_Deps for the `floor1` floor, in the same way as for the Prologue and the Finale.
6. THE Floor1_Controller SHALL run with fake ports in `node`, with no DOM, no WebGL and no timers other than the injected clock.
7. WHEN Floor1 unmounts, THE Floor1 SHALL cancel the pending traceroute request through its abort signal, remove every listener and timer, and release every geometry, material and texture that Floor1 created. After unmount, no callback of Floor1 SHALL run.
8. WHEN Floor1 is mounted again, THE Floor1_Controller SHALL start with the default Target, no Corridor_Model and a score of none.

### Requirement 3: Target choice and measurement

**User Story:** As a player, I want to pick the destination of the traceroute, so that I can compare the roads to a well-known address.

#### Acceptance Criteria

1. WHEN Floor1 mounts with deps, THE Floor1 SHALL show the Target_Choice in the entrance hall with exactly the 3 options `1.1.1.1`, `8.8.8.8` and `9.9.9.9`, with `1.1.1.1` selected.
2. WHEN Floor1 mounts with deps, THE Floor1_Controller SHALL request the traceroute for the default Target through the Traceroute_Port and SHALL set the Floor1_Phase to `loading` until the result arrives.
3. WHEN the player picks `8.8.8.8` or `9.9.9.9` while the Floor1_Phase is `hall`, THE Floor1_Controller SHALL request a new traceroute for that Target through the Traceroute_Port with `locations` equal to `[{ magic: "SG" }]` and `limit` equal to 3, and SHALL set the Floor1_Phase to `loading`.
4. WHEN the player picks the Target that is already selected, THE Floor1_Controller SHALL start no new request.
5. WHILE the Floor1_Phase is `loading`, THE Floor1 SHALL show a loading state with the text "Measuring the roads to {target}" and SHALL keep the archways closed.
6. WHEN the traceroute result arrives, THE Floor1_Controller SHALL build the Corridor_Models, SHALL set the Floor1_Phase to `hall`, and SHALL clear the loading state.
7. WHEN a result for a Target arrives after the player has picked another Target, THE Floor1_Controller SHALL ignore that result.
8. THE Target_Choice SHALL be operable by keyboard, with a visible focus outline and an accessible name that includes the Target.
9. THE Floor1_Controller SHALL accept only the Targets of the Config_Module list.

### Requirement 4: Corridors from probe results

**User Story:** As a student, I want each corridor to be one real path from one real network, so that I see that different networks take different roads.

#### Acceptance Criteria

1. THE Floor1_Controller SHALL build one Corridor_Model per Probe_Result that has `status` `finished` and at least 1 Hop, in the order of `results`, and SHALL map the Corridor_Models to the Corridors `a`, `b` and `c` in that order.
2. WHEN fewer than 3 Corridor_Models exist, THE Floor1 SHALL build only the archways, corridors and Target_Doors of the existing Corridor_Models.
3. WHEN fewer than 3 Corridor_Models exist, THE Floor1 SHALL close each unused archway with a wall and SHALL not show a Lantern, a sign or a door for it.
4. WHEN fewer than 3 Corridor_Models exist and the Provenance_Badge is LIVE, THE Floor1 SHALL keep the Provenance_Badge LIVE.
5. THE Floor1 SHALL show an Archway_Label above each built archway with the probe network name and ASN, the probe city, and the total hop count, using the probe `network`, `asn`, `city` and the number of Hops.
6. IF the probe `city` is empty, THEN THE Archway_Label SHALL show the probe `country` in its place.
7. IF the traceroute result has no Corridor_Model, THEN THE Floor1_Controller SHALL treat the result as a failure and SHALL apply requirement 7.
8. THE Floor1_Controller SHALL show the probe ASN only in the Archway_Label and SHALL never copy the probe ASN onto a Hop_Card.

### Requirement 5: Lanterns and hop cards

**User Story:** As a student, I want one lantern per hop with the real hop data on its card, so that I can read a traceroute and see the slow or silent hops.

#### Acceptance Criteria

1. THE Floor1 SHALL build one Lantern for every Hop of every Corridor_Model, in hop order from the archway to the Target_Door.
2. WHEN a Corridor_Model has more Hops than the greybox Lanterns of its Corridor, THE Floor1 SHALL add Lanterns and SHALL space the Lanterns evenly along the Corridor, so that no Hop is dropped.
3. THE Floor1_Controller SHALL expose, for every Corridor_Model, a Hop_Card for every Hop, so that the number of Hop_Cards equals the number of Hops of the Probe_Result.
4. THE Hop_Card SHALL show the hop number, the IP address, the ASN_Text and the Hop_RTT with the unit "ms".
5. IF a Hop has no IP address, THEN THE Hop_Card SHALL show the text "no reply" in place of the IP address.
6. WHEN a Hop has `timedOut` true, THE Hop_Card SHALL show the text "SILENT" in place of the Hop_RTT.
7. THE Floor1_Controller SHALL map a Hop to a Lantern_State with a pure function: `steady` when the Hop_RTT is under 50 ms, `flicker` when the Hop_RTT is from 50 ms to 150 ms inclusive, `strobe` when the Hop_RTT is over 150 ms, and `dark` when the Hop timed out.
8. WHILE a Lantern has the Lantern_State `steady`, THE Floor1 SHALL show the Lantern as a steady warm glow.
9. WHILE a Lantern has the Lantern_State `flicker`, THE Floor1 SHALL show the Lantern with a slow flicker.
10. WHILE a Lantern has the Lantern_State `strobe`, THE Floor1 SHALL show the Lantern as a red strobe with an electrical crackle.
11. WHILE a Lantern has the Lantern_State `dark`, THE Floor1 SHALL show the Lantern dark and cold.
12. WHILE `flashMode` returns `pulse`, THE Floor1 SHALL replace the red strobe with a red pulse that changes no more than 1 time per second.
13. WHILE `prefers-reduced-motion: reduce` is set, THE Floor1 SHALL show the `flicker` Lanterns and the `strobe` Lanterns without motion, and SHALL show the Lantern_State as an icon and text on the Hop_Card.
14. WHEN the player is within `Config_Module.hopCard.showDistance` of a Lantern, THE Floor1 SHALL show the Hop_Card of that Lantern, and the Hop_Card SHALL be readable by keyboard users through the Interactable prompt and the aria-live region.
15. THE Hop_Card SHALL never rely on colour alone: the Lantern_State SHALL be shown as text on the Hop_Card.
16. THE Floor1_Controller SHALL show no RTT, IP address or ASN that is not present in the Probe_Result or in the adapter enrichment of that Probe_Result.

### Requirement 6: Walking, scoring and the door

**User Story:** As a player, I want to walk down the corridor I choose and learn whether it was the fastest, so that I understand why routes differ.

#### Acceptance Criteria

1. WHEN the Floor1_Phase is `hall` and the player enters a built Corridor, THE Floor1_Controller SHALL set the Floor1_Phase to `corridor` and SHALL record that Corridor as the chosen Corridor.
2. WHEN the player walks back into the entrance hall while the Floor1_Phase is `corridor`, THE Floor1_Controller SHALL set the Floor1_Phase to `hall` and SHALL clear the chosen Corridor.
3. WHEN the player enters `target-zone-{letter}` of a built Corridor in the phase `corridor`, THE Floor1_Controller SHALL set the Floor1_Phase to `done`, SHALL compute the score, and SHALL end the floor through the SceneManager.
4. THE Floor1_Controller SHALL compute the score as `full` when the chosen Corridor is a Fastest_Corridor, and as `pass` otherwise.
5. IF no Corridor_Model has a Final_RTT (every Corridor's last Hop timed out), THEN THE Floor1_Controller SHALL compute the score as `pass` for every Corridor, SHALL show no Doctor_Line that names a fastest probe, and SHALL show the Doctor_Line "The destination stayed silent, so no road can be judged. A silent last hop is a router that does not answer the probe, not proof of a broken road."
6. THE Floor1_Controller SHALL rank the Corridor_Models only by Final_RTT.
7. THE Floor1 SHALL show each Target_Door with the Target as text.
8. WHILE the Floor1_Phase is `loading`, THE Floor1 SHALL accept no Corridor entry and no Target_Door entry.
9. WHILE the Floor1_Phase is `done`, THE Floor1 SHALL accept no further Corridor entry and no further score.
10. THE Floor1_Controller SHALL expose the Mistake count of Floor1 as 0 for every score, because a slower corridor is a pass and not a mistake.

### Requirement 7: Provenance and fallback

**User Story:** As a network engineer, I want to know whether the traceroute is live or from a snapshot, so that I can trust what I see.

#### Acceptance Criteria

1. THE Floor1 SHALL show a Provenance_Badge in the HUD on every Floor1_Phase except `loading`, with the badge taken from the provenance of the adapter result.
2. WHEN the adapter result is a live measurement, THE Floor1 SHALL show the badge LIVE.
3. WHEN the adapter result is a cached or bundled snapshot, THE Floor1 SHALL show the badge CACHED.
4. WHEN the adapter result is a historical ghost, THE Floor1 SHALL show the badge `HISTORICAL_GHOST`.
5. IF the live measurement fails, times out or is rate limited, THEN THE Floor1_Controller SHALL use the snapshot that the adapter returns, SHALL show the badge CACHED, and SHALL build the Corridors from that snapshot.
6. IF the adapter returns no result at all, THEN THE Floor1_Controller SHALL build the Corridors from the Bundled_Snapshot of the Target, and SHALL show the badge CACHED.
7. THE Bundled_Snapshot SHALL store `source`, `capturedAt` as an ISO 8601 UTC time and the raw response, captured from the real Globalping API and never written by hand.
8. WHEN the Corridors are built from a snapshot, THE Floor1 SHALL show the capture time of the snapshot in the HUD next to the badge.
9. THE Floor1 SHALL show the Target of the Corridors and the badge together, so that a snapshot of another Target is never presented as the picked Target.
10. THE Floor1_Controller SHALL never generate a hop, an RTT, an IP address or an ASN with `Math.random()` or by hand.

### Requirement 8: Doctor lines and token guard

**User Story:** As a student, I want The Doctor to explain each moment with the real technical reason, so that each scare teaches one concept.

#### Acceptance Criteria

1. WHEN the Floor1_Phase changes to `hall` after a result arrives, THE Floor1 SHALL show the Doctor_Line "Your packet is lost. {corridorCount} roads lead to {target}. Each one is a real route, measured {secondsAgo} seconds ago." with `{corridorCount}` replaced by the number of built Corridors in words ("Three" or "Two"). WHEN exactly one Corridor is built, THE Floor1 SHALL show the singular Doctor_Line "Your packet is lost. One road leads to {target}. It is a real route, measured {secondsAgo} seconds ago."
2. WHEN the player is within `Config_Module.doctor.nearDistance` of a Lantern with the Lantern_State `strobe` for the first time in a run, THE Floor1 SHALL show the Doctor_Line "{rtt} milliseconds at hop {hop}. Congestion, or simply a long way to travel. Light does take its time." with the Hop_RTT rounded to a whole number and the hop number.
3. WHEN the player is within `Config_Module.doctor.nearDistance` of a Lantern with the Lantern_State `dark` for the first time in a run, THE Floor1 SHALL show the Doctor_Line "Silent. Don't fear it. Many routers refuse to answer a traceroute while still forwarding traffic perfectly well."
4. WHEN the player is within `Config_Module.doctor.nearDistance` of a Lantern whose Hop_RTT is lower than the Hop_RTT of the nearest earlier Hop that has a Hop_RTT, for the first time in a run, THE Floor1 SHALL show the Doctor_Line "Lower than the hop before it? Routers forward packets in fast hardware, but answering a traceroute is a low-priority chore for their CPU. A slow reply is not always a slow road."
5. WHEN the Floor1_Phase changes to `done` with the score `full`, THE Floor1 SHALL show the Doctor_Line "The swiftest road. {finalRtt} ms to {target}, through {asnPath}." with `{finalRtt}` as the Final_RTT with one decimal and `{asnPath}` as the resolved hop ASNs of the chosen Corridor in hop order, with consecutive repeats removed, each in the form `AS13335`, joined by " then ".
6. WHEN the Floor1_Phase changes to `done` with the score `pass` and a Fastest_Corridor exists, THE Floor1 SHALL show the Doctor_Line "You arrived, but {fastestProbe} got there in {fastestRtt} ms. Same target, different road. That is routing." with `{fastestProbe}` as the probe network name of the Fastest_Corridor and `{fastestRtt}` as its Final_RTT with one decimal.
7. IF the `{asnPath}` list of criterion 5 is empty, THEN THE Floor1 SHALL apply the Token_Guard and show the fallback line "The swiftest road. {finalRtt} ms to {target}." with no empty or literal `{asnPath}`.
8. IF a token of a Doctor_Line is missing and that Doctor_Line has no fallback variant, THEN THE Floor1 SHALL not show that Doctor_Line, neither through `App.subtitles` nor in the aria-live region, and SHALL show no empty or literal `{token}`.
9. THE Floor1 SHALL store every Doctor_Line in `src/floors/floor1/strings.ts` as a typed constant with its text and, where it has a token, its fallback variant.
10. THE Floor1 SHALL show every Doctor_Line through `App.subtitles` and SHALL announce the same text in the aria-live region.
11. THE Floor1 SHALL show each Doctor_Line of criteria 2, 3 and 4 at most once per run.
12. THE Floor1 SHALL describe a silent hop as a router that does not answer the probe, and SHALL never describe a silent hop as a broken link or a blackout.

### Requirement 9: Judge Tour

**User Story:** As a hackathon judge, I want Floor 1 to show its best corridor by itself, so that the 90 Second Judge Tour keeps moving without my input.

#### Acceptance Criteria

1. WHILE the Judge_Tour is on, WHEN the Floor1_Phase becomes `hall`, THE Judge_Tour_Script SHALL fly the camera down the Fastest_Corridor, lighting each Lantern as the camera passes.
2. WHILE the Judge_Tour is on, THE Judge_Tour_Script SHALL take `Config_Module.tour.seconds` (15 seconds) from the start of the camera flight to the end of the floor, with every pause value held in the Config_Module.
3. WHILE the Judge_Tour is on, WHEN the camera reaches the Target_Door, THE Judge_Tour_Script SHALL end the floor through the SceneManager.
4. WHILE the Judge_Tour is on and the Floor1_Phase is `loading` for longer than `Config_Module.tour.loadingTimeoutSeconds`, THE Judge_Tour_Script SHALL continue with the snapshot of the Bundled_Snapshot and the badge CACHED.
5. WHILE the Judge_Tour is on and several Fastest_Corridors exist, THE Judge_Tour_Script SHALL fly down the first of them in `results` order.
6. WHILE the Judge_Tour is on, THE Floor1 SHALL show the Provenance_Badge and the Hop_Card of the Lantern nearest to the camera.
7. THE Judge_Tour_Script SHALL use the injected clock only, so that the timing is testable in `node` with a tolerance of 0 ms.
8. WHILE the Judge_Tour is on, THE Floor1 SHALL record no Mistake.

### Requirement 10: Accessibility, motion and performance

**User Story:** As a player on a mid-range laptop, I want the labyrinth to be readable and smooth, so that the floor makes a good impression.

#### Acceptance Criteria

1. THE Floor1 SHALL keep a frame rate of 60 frames per second on the Mid_Range_Laptop, with all Lanterns drawn by `InstancedMesh` and no more than 4 draw calls added by the Floor1 gameplay visuals over the greybox.
2. THE Floor1 SHALL not create more than the Lantern lights that the lighting rig supports, and SHALL light the Lanterns nearest to the player.
3. THE Floor1 SHALL advance every animation with the Stop_Motion_Clock, and SHALL use the seeded `mulberry32` for any visual noise and never `Math.random()` for telemetry.
4. THE Floor1 SHALL reuse geometries and materials across Lanterns and SHALL release them on unmount.
5. THE Floor1 SHALL read the Probe_Results once when the Corridor_Models are built, and the render loop SHALL read only the Corridor_Models.
6. THE Archway_Label and the Hop_Card text SHALL use the body font of the UI kit.

### Requirement 11: Verification

**User Story:** As a maintainer, I want the RTT-to-lantern mapping and the completeness of the hops verified by tests, so that the two facts that the player reads on this floor cannot regress.

#### Acceptance Criteria

1. THE test suite SHALL include a test of the Lantern_State function that asserts `steady` for Hop_RTT values below 50 ms, `flicker` for 50 ms, 100 ms and 150 ms, `strobe` for values above 150 ms, and `dark` for a Hop with `timedOut` true.
2. THE test suite SHALL include a test that builds the Corridor_Models from the fixture `src/adapters/__fixtures__/globalping-traceroute-3probes.json` and asserts that, for every Corridor_Model, the number of Hop_Cards and Lanterns equals the number of Hops of its Probe_Result, including a Probe_Result with more Hops than the greybox Lanterns of a Corridor.
3. THE test suite SHALL run the tests of criteria 1 and 2 in `node` with no DOM and no WebGL, through `npm test`.
4. WHERE further tests of the Floor1_Controller, the Doctor_Lines, the fallback, the scoring or the Judge_Tour_Script are added, THE test suite SHALL mark those tasks as optional, because only the tests of criteria 1 and 2 are required.
