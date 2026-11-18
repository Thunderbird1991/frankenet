# Requirements Document

## Introduction

This spec turns the greybox Finale (Operating Theater) into the playable climax of FRANKENET, as described in sections 8 and 9 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. The monster breathes with real RIPE RIS Live BGP updates. The game then looks for a real route that is RPKI Invalid, shows it in a clay Grimoire, asks the player why it is invalid, and lets the player pull the Exorcism Lever. Three wrong tries end in the bad ending. A correct try leads to the dawn ending and the Autopsy Report.

The spec builds on the existing engine (`src/engine/`), the greybox floor (`src/floors/finale/`), the UI kit and screens (`src/ui/`), and the data layer (`src/adapters/risLive.ts`, `src/adapters/ripestatRpki.ts`). Network calls go only through `src/adapters/`. The RIS Live stream is created when the Finale mounts and closed when it unmounts.

Honest expectation: RPKI Invalid announcements are rare in the global routing table, and the rrc00 feed carries hundreds of updates per second but only some of them can be checked within 30 seconds at one RIPEstat call per second. The bundled real Invalid snapshot is therefore expected to be a common path, not a rare one. The game shows its badge as CACHED_SNAPSHOT whenever it is used. Nothing in this spec allows invented data.

The live search runs during the Calm_Phase, from the moment the Finale mounts. The possession starts at the later of 8 seconds after mount and the moment the search settles. A live Invalid confirmed before 8 seconds is held until 8 seconds, so the Doctor's BGP explanation line always plays. Without a confirmed Invalid, the possession starts at the 30 second deadline at the latest, with the bundled snapshot.

Two deliberate wording corrections to the storyboard, for review:

1. The storyboard says RIS updates arrive "from somewhere on Earth, {updatesPerMin} a minute". The number measured here is the update rate seen at the RIPE rrc00 collector, so the Doctor line says so.
2. The storyboard success HUD "ROUTE REJECTED. ORIGIN VALIDATED. (SEALED)" would contradict RFC 6811 naming, because the announcement stays Invalid (Cursed) and Sealed means Valid. This spec uses "ROUTE REJECTED BY ROV" and states that the announcement is still Invalid.

Out of scope: tapping the fake origin ASN or the offending prefix to mark it (storyboard section 8, step 5; a possible later addition), the SHARE button, real sound, the Prologue, Floor 1 and Floor 2 gameplay, the intro cutscene, and the real Possessed mode (the existing placeholder screen is reused).

## Glossary

- **Finale**: the `finale` floor module created by `createFinale` in `src/floors/finale/`.
- **Finale_Controller**: the pure state machine and orchestration of this spec that owns the Finale_Phase, mistakes, timers and the Data_Ledger. It has no DOM and no Three.js dependency.
- **Finale_Phase**: one of `calm`, `possession`, `exorcised`, `ending`, `bad-ending`, `unavailable`, `autopsy`.
- **FinaleDeps**: the object passed to `createFinale(deps)` that carries the RIS stream factory, the RPKI function, the snapshot loader, the clock, the subtitle port, the HUD port, the overlay ports and the Judge_Tour flag. `createFinale()` without deps stays inert (the greybox).
- **RIS_Stream**: a `RisLiveStream` from `src/adapters/risLive.ts`.
- **Pulse**: the result of `RIS_Stream.readPulse(nowMs)`: a `RisUpdate` with its `Provenance`. The adapter returns at most one Pulse per 250 ms.
- **Pulse_Pipeline**: the single place in the Finale that calls `readPulse`. Visuals, the Update_Rate_Meter and the Possession_Finder are fed from it.
- **Update_Rate_Meter**: the component that computes the updates per minute from `RIS_Stream.stats().received`.
- **Candidate**: an (announced prefix, plain origin ASN) pair taken from a Pulse.
- **Possession_Finder**: the component that confirms one Candidate as RFC 6811 Invalid.
- **Possession**: the confirmed Invalid announcement the player exorcises: prefix, announcing origin ASN, announced length, the `RpkiValidation`, the RIS update and the Provenance.
- **Possession_Snapshot**: a bundled capture of a real Invalid announcement, saved by `scripts/capture-invalid.ts`. It is a RIPE NCC RPKI test beacon (a permanent, deliberately Invalid announcement), with its origin ASN taken from a real RIPEstat looking-glass response and its validation from a real RIPEstat rpki-validation response.
- **Cause**: the `InvalidCause` of `src/adapters/ripestatRpki.ts`: `unauthorized-origin-asn`, `max-length-violation` or `unspecified`.
- **Wrong_Origin**: the player choice that matches `unauthorized-origin-asn`.
- **Too_Specific**: the player choice that matches `max-length-violation`.
- **Grimoire**: the 2D clay book overlay with the ROA page, the announcement page and the cause seals.
- **ROA_Page**: the left page of the Grimoire.
- **Announcement_Page**: the right page of the Grimoire.
- **Exorcism_Lever**: the Interactable `exorcism-lever` of the Finale.
- **Hold_Tracker**: the pure component that tracks a held interaction key against `holdSeconds`.
- **Strap**: one of three meshes `strap-1`, `strap-2`, `strap-3` on the operating table.
- **Mistake**: one completed lever try with a wrong cause.
- **Calm_Phase**: the time from the Finale mount to the start of the possession, at least `Config_Module.calm.minSeconds` (8 seconds) and at most `Config_Module.finder.deadlineSeconds` (30 seconds), except in the Judge_Tour and on a retry.
- **Candidate_Rules**: the one rule set that decides which announcements become Candidates and in what order they are checked, stated in Requirement 4.2 to 4.5 and used by both the Possession_Finder and the capture script.
- **Possession_Sequence**: the red room, the wild CRT, the open monster eyes and the HUD state, shown when the Possession starts.
- **Exorcism_Sequence**: white light, red draining from the room and the calm monster after a correct try.
- **Dawn_Ending**: the good ending of section 9.
- **Bad_Ending**: the ending after three Mistakes.
- **Autopsy_Report**: the clay clipboard results screen.
- **Data_Ledger**: the list of data sources actually used during the run, each with source, badge and `capturedAt`.
- **Stream_Badge**: a `DataModeBadge` instance in the Finale HUD, fed by `BadgeState`.
- **Judge_Tour**: the 90 Second Judge Tour, read from `ScreenState.judgeTour` and `GameHost.judgeTour`.
- **Judge_Tour_Script**: the timed sequence that plays the Finale without player input when the Judge_Tour is on.
- **Doctor_Line**: a line of The Doctor from section 8 or 9, shown through `App.subtitles` (`src/ui/subtitleBar.ts`).
- **Token_Guard**: the rule that a Doctor_Line with a missing `{token}` is replaced by its fallback variant.
- **Subtitle_Bar**, **Clay_Smear**, **Clay_Button**, **Plate_Button**, **DataModeBadge**, **BadgeState**, **DataMode**: as defined in the ui-kit-and-title spec.
- **Engine**, **Controller**, **Interactable**, **LightingRig**, **SceneManager**, **Stop_Motion_Clock**: as defined in the engine-and-greybox spec.
- **Provenance**: the data-layer object with `badge`, `source`, `capturedAt` and an optional `note`.
- **Config_Module**: `src/floors/finale/config.ts`, which holds every tuning value of this spec. The numbers in these requirements are its default values.
- **Mid_Range_Laptop**: as defined in the engine-and-greybox spec.

## Requirements

### Requirement 1: Finale session and phases

**User Story:** As a player, I want the Finale to move through clear phases from calm to ending, so that the climax is paced and nothing happens out of order.

#### Acceptance Criteria

1. THE Finale_Controller SHALL hold the Finale_Phase as a pure state, and SHALL accept only these transitions: `calm` to `possession`, `calm` to `unavailable`, `unavailable` to `calm` (TRY AGAIN, Requirement 5.11), `possession` to `exorcised`, `possession` to `bad-ending`, `exorcised` to `ending`, `ending` to `autopsy`, `bad-ending` to `calm` (retry), and `bad-ending` to `possession` (retry, Possession kept).
2. IF a transition request is not listed in criterion 1, THEN THE Finale_Controller SHALL leave the Finale_Phase, the Mistake count, the attempt count and the elapsed time unchanged, SHALL not throw, and SHALL report the request as rejected to the caller.
3. WHEN the Finale mounts with deps, THE Finale_Controller SHALL set the Finale_Phase to `calm`, create exactly one RIS_Stream, start it, and start the Possession_Finder in the Calm_Phase at mount, not later (except in the Judge_Tour, Requirement 13.1).
4. WHEN the Finale mounts with deps, THE Finale_Controller SHALL start the possession at the later of two moments: `Config_Module.calm.minSeconds` (8 seconds) after mount, and the moment the Possession_Finder settles (confirms a live Possession under Requirement 4.11, or settles without one because the 30 second deadline passed or because of an early give-up under Requirement 4.9 or 4.10). WHEN no live Possession was confirmed, THE Finale_Controller SHALL use the bundled Possession_Snapshot, or the `unavailable` phase when none is valid. A confirmed live Possession SHALL be held until the possession starts.
5. THE Calm_Phase SHALL last at least `Config_Module.calm.minSeconds` (8 seconds) and at most `Config_Module.finder.deadlineSeconds` (30 seconds) from mount, measured on the injected clock with a tolerance of 0 ms in the fake-port tests, and a Possession confirmed after 8 seconds SHALL start the possession on the same frame in which it is confirmed.
6. WHEN the Finale unmounts, THE Finale_Controller SHALL close the RIS_Stream, abort every in-flight RIPEstat call, remove every listener and timer, and release every geometry, material and texture the Finale created. After unmount, no callback of the Finale SHALL run and no further RIS_Stream or RIPEstat call SHALL be started.
7. THE Finale_Controller SHALL measure the run time from the first Finale mount to the moment the Autopsy_Report is shown, using the monotonic clock of the engine, SHALL keep accumulating it across a retry, and SHALL report it in milliseconds.
8. WHEN the player activates TRY THE FINALE AGAIN, THE Finale_Controller SHALL remount only the Finale floor through the SceneManager, SHALL keep the confirmed Possession, the Mistake count and the elapsed time, SHALL reset the Straps, and SHALL increase the attempt count by 1. The attempt count starts at 1 on the first mount. The retry SHALL reuse the kept Possession, SHALL skip the Calm_Phase and the `Config_Module.calm.minSeconds` minimum, and SHALL start the possession on the first frame after the remount.
9. THE Finale_Controller SHALL run with fake ports in `node`, with no DOM, no WebGL and no timers other than the injected clock.
10. IF TRY THE FINALE AGAIN is activated while the Finale_Phase is not `bad-ending`, THEN THE Finale_Controller SHALL ignore the activation, SHALL leave the attempt count unchanged, and SHALL not remount the floor.

### Requirement 2: Breathing monster and pulse pipeline

**User Story:** As a player, I want the monster to breathe with real BGP updates, so that I can see the internet moving in the room.

#### Acceptance Criteria

1. THE Pulse_Pipeline SHALL call `RIS_Stream.readPulse(nowMs)` at most once per rendered frame, SHALL call it from no other component, and SHALL not create a second reader of the RIS_Stream.
2. THE Pulse_Pipeline SHALL pass at most 4 Pulses per second to the visuals, because `readPulse` returns at most one Pulse per `PULSE_INTERVAL_MS` (250 ms).
3. WHEN the Pulse_Pipeline reads a Pulse, THE Finale SHALL set the monster chest scale to a value within 1 ± `Config_Module.pulse.amplitude` (0.06), SHALL hold that scale for `Config_Module.pulse.holdSteps` (3) Stop_Motion_Clock steps, and SHALL raise the cable glow on the rack cables above its resting level.
4. WHEN no Pulse has been read for `Config_Module.pulse.idleSeconds` (2 seconds), THE Finale SHALL return the chest to the greybox resting breath (`chestPulse`) and SHALL set the cable glow to its resting level.
5. IF `readPulse` returns no Pulse because the RIS_Stream has no update, is disconnected or has been closed, THEN THE Finale SHALL keep running without throwing an error, SHALL apply criterion 4 once the idle time elapses, and SHALL not generate a substitute Pulse.
6. THE Finale SHALL drive the cable glow through a single shared material colour or instance colour attribute, and SHALL create no new material for any Pulse.
7. WHILE `lightFlashMode()` returns `pulse`, THE Finale SHALL smooth cable glow changes so that each rise and each fall of the glow brightness takes at least 333 milliseconds, and the glow SHALL not change direction more than 3 times in any 1-second window.
8. WHILE `prefers-reduced-motion: reduce` is set, THE Finale SHALL keep the chest pulse off (engine-and-greybox requirement 15.5), SHALL keep the chest scale at 1, and SHALL still show the cable glow, smoothed as in criterion 7.
9. THE Finale SHALL advance every monster animation with the Stop_Motion_Clock, and SHALL use the seeded `mulberry32` for any visual noise and never `Math.random()`.
10. WHILE the Finale_Phase is `autopsy`, THE Finale SHALL not call `readPulse` and SHALL not otherwise access the RIS_Stream.
11. THE Pulse_Pipeline SHALL perform no `JSON.parse` of its own, and SHALL allocate no objects per frame other than the objects returned by `readPulse`.

### Requirement 3: Updates per minute and the stream badge

**User Story:** As a network engineer, I want to see whether the pulses are live and how fast the updates arrive, so that I can trust the numbers in the room.

#### Acceptance Criteria

1. WHILE the RIS_Stream status is `live`, THE Update_Rate_Meter SHALL compute updates per minute as the growth of `stats().received` between two samples at least `Config_Module.rate.windowSeconds` (5 seconds) apart, multiplied by 60 and divided by the elapsed seconds, rounded to the nearest integer (halves round up), and SHALL report a value of 0 or more.
2. WHEN the RIS_Stream status is not `live` at either end of the window, THE Update_Rate_Meter SHALL discard that window, SHALL report no number for it, and SHALL start a new window at the next sample taken while the status is `live`.
3. WHILE the RIS_Stream status is `replay`, `connecting`, `idle`, `error` or `closed`, THE Update_Rate_Meter SHALL report no number.
4. THE Update_Rate_Meter SHALL derive every reported number only from `stats().received` samples taken while the RIS_Stream status was `live`, and SHALL never derive one from a replay sample, a constant, or `Math.random()`.
5. WHEN the Calm_Phase Doctor_Line is shown and the Update_Rate_Meter has a number, THE Finale SHALL show the line "Listen to it breathe. Every breath is a real routing update. The RIPE rrc00 collector sees {updatesPerMin} a minute right now.", with `{updatesPerMin}` replaced by the reported integer. The line states that the number is the update rate seen at the RIPE rrc00 collector.
6. WHEN the Calm_Phase Doctor_Line is shown and the Update_Rate_Meter has no number, THE Finale SHALL show the variant line "Listen to it breathe. Tonight these breaths are a recorded sample of real routing updates, not the live feed." and SHALL show no rate anywhere in the Finale HUD or subtitles.
7. THE Stream_Badge SHALL map the Pulse provenance badge to DataMode as `LIVE_STREAM` to LIVE, `CACHED_SNAPSHOT` to CACHED, and `HISTORICAL_GHOST` to GHOST, using the `BadgeState` of the UI kit.
8. WHILE the Finale is mounted and no Pulse has been read yet, THE Stream_Badge SHALL show CHECKING.
9. IF the RIS_Stream status is `replay` and `readPulse` has returned no Pulse because no snapshot could be loaded, THEN THE Stream_Badge SHALL show NO DATA, SHALL carry the text returned by `lastError()` in its tooltip, and SHALL keep the Finale running without a thrown error.
10. THE Stream_Badge SHALL carry the source, the `capturedAt` time as an ISO 8601 UTC string, and the note when the Provenance has one, in both its tooltip and its accessible description.
11. THE Stream_Badge SHALL show an icon together with text for every DataMode state and for CHECKING and NO DATA, SHALL never rely on colour alone, and SHALL use the body font.

### Requirement 4: Possession finder

**User Story:** As a network engineer, I want the game to look for a real RPKI Invalid route in the live feed, so that the possession is a real event whenever one can be found.

#### Acceptance Criteria

1. THE Possession_Finder SHALL take Candidates only from Pulses whose provenance badge is `LIVE_STREAM`, and SHALL ignore every Pulse whose provenance badge is `CACHED_SNAPSHOT` or `HISTORICAL_GHOST` (a replay).
2. THE Possession_Finder SHALL build Candidates from each prefix in `RisUpdate.announced` paired with `RisUpdate.originAsn`, and SHALL skip an update whose `originAsn` is null (an AS_SET path) without counting the skip as a failed call.
3. THE Possession_Finder SHALL skip a Candidate whose prefix address part is not accepted by `isGloballyRoutable`, and SHALL not call RIPEstat for it.
4. THE Possession_Finder SHALL treat two Candidates as duplicates WHEN their prefix and origin ASN are both equal, and SHALL remove the duplicate.
5. THE Possession_Finder SHALL keep a queue of at most `Config_Module.finder.queueSize` (64) Candidates, SHALL discard the oldest Candidate WHEN a 65th would be added, and SHALL take Candidates from the queue newest first, with no `Math.random()`. Criteria 4.2 to 4.5 together are the Candidate_Rules.
6. WHEN the Possession_Finder checks a Candidate, THE Possession_Finder SHALL call `getRpkiValidation({ asn, prefix }, { preferLive: true, initiator: 'floor', timeoutMs, signal })`, where `asn` and `prefix` come from that Candidate, and SHALL take each Candidate from the queue at most once.
7. THE Possession_Finder SHALL start at most 1 call per `Config_Module.finder.callIntervalSeconds` (1 second), and SHALL keep at most `Config_Module.finder.maxInFlight` (4) calls in flight at the same time.
8. WHEN `Config_Module.finder.deadlineSeconds` (30 seconds) have passed since the Possession_Finder started, THE Possession_Finder SHALL abort every in-flight call through its `signal`, SHALL make no new call, and SHALL report that it gave up unless a Possession was already accepted.
9. IF `Config_Module.finder.maxConsecutiveFailures` (5) consecutive calls fail (a rejected call, a timeout, or an aborted call that was not caused by the Possession_Finder itself stopping), THEN THE Possession_Finder SHALL abort every in-flight call, SHALL make no new call, and SHALL report that it gave up. A call that completes with a result SHALL reset the consecutive failure count to 0.
10. IF the RIS_Stream is not in the `live` state within `Config_Module.finder.liveWaitSeconds` (5 seconds) after the Possession_Finder starts, THEN THE Possession_Finder SHALL make no call, and SHALL report that it gave up.
11. WHEN a result has `state` `Invalid` (RFC 6811) AND a Provenance badge of `LIVE_STREAM`, THE Possession_Finder SHALL accept it as the Possession, SHALL abort every other in-flight call, SHALL make no new call, and SHALL report the Possession to the Finale_Controller exactly once. A Possession accepted before `Config_Module.calm.minSeconds` (8 seconds) after mount SHALL be held by the Finale_Controller and SHALL not be shown until the possession starts.
12. IF a result has `state` `Valid` or `NotFound`, or its Provenance badge is `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`, THEN THE Possession_Finder SHALL discard it, SHALL not show it as a live Possession, and SHALL not add it to the Data_Ledger.
13. WHEN the Possession_Finder gives up, THE Finale_Controller SHALL use the bundled Possession_Snapshot of Requirement 5, whose badge is `CACHED_SNAPSHOT`.
14. IF a call returns after the Possession_Finder stopped (gave up, accepted a Possession, or the Finale unmounted), THEN THE Possession_Finder SHALL ignore its result, SHALL not change the Finale_Phase because of it, and SHALL not add it to the Data_Ledger.
15. WHEN the Possession_Finder accepts a result, THE Possession_Finder SHALL add two entries to the Data_Ledger: one for the RIPEstat result and one for the RIS update that produced the Candidate. Each entry SHALL carry its `source`, its badge and its `capturedAt` (ISO 8601 UTC).
16. THE Possession_Finder SHALL start at the moment the Finale mounts, during the Calm_Phase, and SHALL not wait for any calm timer or for the possession moment.
17. WHEN the Possession_Finder is settled (a Possession accepted, or it gave up, or the deadline passed), THE Finale_Controller SHALL start the possession on the same frame at the later of that moment and `Config_Module.calm.minSeconds` (8 seconds) after mount, and no other timer SHALL delay or advance the possession.

### Requirement 5: Bundled real Invalid snapshot and capture script

**User Story:** As a maintainer, I want a real Invalid announcement captured ahead of time, so that the Finale always has a true possession when the live search finds none.

#### Acceptance Criteria

1. WHEN a maintainer runs `npm run invalid:capture`, THE capture script `scripts/capture-invalid.ts` (a TypeScript file run with `tsx`, so `npm run invalid:capture` executes `npx tsx scripts/capture-invalid.ts` and `tsx` is a devDependency) SHALL use RIPEstat only and no RIS Live. It SHALL take the permanent RIPE NCC RPKI test beacon `93.175.147.0/24` (a deliberately Invalid announcement, documented at https://ris.ripe.net/docs/routing-beacons) and make two calls: (a) the RIPEstat `looking-glass` data call for the prefix, to read the origin ASN that the route collectors see in BGP at that moment, and (b) the RIPEstat `rpki-validation` data call for that observed origin ASN and the prefix. THE capture script SHALL NOT assume the origin ASN. The Possession_Finder keeps the Candidate_Rules of Requirement 4.2 to 4.5 unchanged and does not subscribe to the beacons.
2. WHEN the observed origin and the validation are both real and the validation is `invalid_asn` (state `Invalid`, Cause `unauthorized-origin-asn`), THE capture script SHALL write `data/cache/finale/<stamp>__finale-possession-beacon-invalid-asn.json`, where `<stamp>` is the UTC capture time. The file SHALL be in the existing `SnapshotFile` shape: `{ name, source, capturedAt, provenance: "CACHED_SNAPSHOT", raw }`, with `capturedAt` as the ISO 8601 UTC time of the `rpki-validation` response. Only the `invalid_asn` snapshot is bundled. A Possession with Cause `max-length-violation` comes only from a live find.
3. THE capture script SHALL set `raw` to `{ rpki, routing }`, where `rpki` is the untouched `rpki-validation` response body and `routing` is `{ source, capturedAt, response }` with `response` as the untouched `looking-glass` response body and `capturedAt` its ISO 8601 UTC time.
4. THE capture script SHALL take every value from a real API response and SHALL write no hand-written value.
5. IF the routing data shows no collector peer announcing the prefix, or the peers disagree on the origin ASN, or the validation is not `invalid_asn`, or a call fails, THEN THE capture script SHALL write no file, SHALL exit with a non-zero exit code and SHALL print the reason. THE capture script SHALL set Node's default address-family attempt timeout to 1000 ms with `net.setDefaultAutoSelectFamilyAttemptTimeout(1000)` at its top, because the 250 ms default fails on a high-latency path to stat.ripe.net.
6. WHEN the Finale loads a Possession_Snapshot, THE Finale_Controller SHALL validate it. The `rpki` part SHALL parse with `parseRpkiValidation` and its state SHALL be `Invalid`. The `routing.response` SHALL be a `looking-glass` response with status `ok` in which at least one collector peer carries the Possession prefix, every such peer has the same single origin ASN, and that origin ASN SHALL equal the Possession ASN. WHEN the prefix is a listed RIPE NCC RPKI test beacon, the Cause SHALL equal the documented Cause of that beacon. The Possession built from the snapshot SHALL be marked as a RIPE NCC RPKI test beacon.
7. IF a Possession_Snapshot fails any check of criterion 6 or cannot be read or parsed, THEN THE Finale_Controller SHALL reject it, SHALL not use any value from it, and SHALL try the next Possession_Snapshot.
8. THE Finale_Controller SHALL keep the `capturedAt` of the snapshot as the value shown in the HUD, the Doctor_Line and the Autopsy_Report, and SHALL never replace it with the read time.
9. WHEN a Possession comes from a Possession_Snapshot, THE Finale_Controller SHALL label it CACHED_SNAPSHOT in the HUD, the Doctor_Line and the Autopsy_Report, and SHALL record it in the Data_Ledger with its source, badge and `capturedAt`.
10. IF every Possession_Snapshot is rejected or none exists, THEN THE Finale_Controller SHALL enter the `unavailable` phase, SHALL show the text "No real Invalid announcement is available right now" with TRY AGAIN and TITLE buttons, and SHALL fabricate no Possession.
11. WHEN the player activates TRY AGAIN in the `unavailable` phase, THE Finale_Controller SHALL start the Possession_Finder again for another `Config_Module.finder.deadlineSeconds`, and the phase SHALL leave `unavailable` at that moment.
12. THE tests MAY use the real captured fixtures `src/adapters/__fixtures__/ripestat-rpki-invalid-asn.json` and `ripestat-rpki-invalid-length.json`, and SHALL not use a hand-written Invalid response.
13. WHEN a Possession comes from a Possession_Snapshot that is a RIPE NCC RPKI test beacon, THE Grimoire footer SHALL state that this possession is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement, and THE Doctor SHALL show a Doctor_Line with the same statement (Doctor line `possession.beacon`, with a fallback), in addition to the recorded-capture line of Requirement 6.9. This label SHALL be shown whenever the beacon snapshot is used, including the Judge_Tour and a retry, and SHALL NOT be shown for a live Possession.

### Requirement 6: Possession sequence and HUD state

**User Story:** As a player, I want the room to turn red when the monster is possessed and the HUD to name the state, so that I know the real problem has begun.

#### Acceptance Criteria

1. WHEN the phase becomes `possession`, THE Finale SHALL, within the same rendered frame as the phase change, call `LightingRig.setMood('possessed')`, open the monster eyes, flash the chest crimson, and switch the CRT to the wild trace.
2. WHEN the phase becomes `possession`, THE Finale SHALL show the HUD state `RPKI STATE: INVALID (CURSED)` followed by the Cause in words. The words are "unauthorized origin ASN" for `unauthorized-origin-asn`, "maxLength violation" for `max-length-violation`, and "cause not reported" for `unspecified`.
3. THE HUD state SHALL include an icon and text, never colour alone, and SHALL carry the provenance badge of the Possession (`LIVE_STREAM` or `CACHED_SNAPSHOT`) through the Stream_Badge.
4. WHILE `lightFlashMode()` returns `pulse`, THE Finale SHALL replace red strobes with a pulse that changes no more than 1 time per second.
5. THE Finale SHALL draw the CRT screen with a pure function into a `DataTexture` (no DOM canvas). The function SHALL step on Stop_Motion_Clock ticks and SHALL use seeded noise. The same seed and the same tick index SHALL produce identical pixels.
6. WHEN the phase becomes `exorcised`, THE Finale SHALL call `LightingRig.setMood('calm')` and drain the red linearly over `Config_Module.exorcism.seconds` (2 seconds). The drain SHALL be complete at 2 seconds after the phase change, and the HUD state SHALL no longer show `INVALID (CURSED)` once the drain is complete.
7. WHEN the phase becomes `possession`, THE Finale SHALL show the possession Doctor_Line "There! {announcedAsn} claims {announcedPrefix}. The seal says otherwise." through `App.subtitles`, with `{announcedAsn}` filled in the form `AS13335` and `{announcedPrefix}` filled from the Possession.
8. IF a token of the possession Doctor_Line is missing from the Possession, THEN THE Finale SHALL apply the Token_Guard and show the fallback variant instead of the line with an empty or literal `{token}`.
9. IF the Possession is from a Possession_Snapshot, THEN THE HUD SHALL show the text `CACHED` next to the state, and the Doctor SHALL add a Doctor_Line stating that the announcement is from a recorded capture. The Stream_Badge SHALL show `CACHED_SNAPSHOT` with the `capturedAt` of the snapshot.

### Requirement 7: Cause model and judging

**User Story:** As a student, I want the right reason for the Invalid state to be checked against real data, so that I learn the true difference between a wrong origin and a maxLength violation.

#### Acceptance Criteria

1. THE Finale_Controller SHALL map Wrong_Origin to `unauthorized-origin-asn` and Too_Specific to `max-length-violation`.
2. WHEN the player completes an Exorcism_Lever try with a chosen cause AND the Possession Cause is `unauthorized-origin-asn` or `max-length-violation`, THE Finale_Controller SHALL judge the choice correct if and only if the choice maps to the Possession Cause, and SHALL record exactly one Mistake for each choice judged incorrect.
3. WHEN the player completes an Exorcism_Lever try with a chosen cause AND the Possession Cause is `unspecified`, THE Finale_Controller SHALL accept either choice as correct and SHALL record 0 Mistakes for that try.
4. WHILE the Possession Cause is `unspecified`, THE Finale SHALL show the text "cause not reported" in the HUD and on the Grimoire.
5. IF the Possession Cause is `unspecified`, THEN THE Finale_Controller SHALL keep the Cause as `unspecified` and SHALL NOT derive a Cause by comparing prefix lengths or ASNs.
6. WHENEVER THE Finale shows an Invalid state in any Doctor_Line, HUD text or Grimoire text, THE Finale SHALL name the Cause in the same text, as "unauthorized origin ASN", "maxLength violation", or "cause not reported" for `unspecified`.
7. THE Finale SHALL name the RFC 6811 states only as Valid (Sealed), Invalid (Cursed) and NotFound (Unprotected), and SHALL NOT label an Invalid announcement as Sealed or Valid in any text.
8. WHEN THE Finale mentions ROAs or Route Origin Validation in a Doctor_Line, HUD text or Grimoire text, THE Finale SHALL state that the prefix holder creates a ROA at the RIR portal and that routers perform Route Origin Validation, and SHALL NOT state that a router, router configuration or ROV creates a ROA.
9. THE Finale SHALL write "BGP route leak" and "BGP hijack" as distinct terms, and SHALL NOT describe the Possession as a BGP route leak.
10. THE Finale SHALL display every ASN in the form `AS` followed by digits (for example `AS13335`), with no space and no bare-number form.

### Requirement 8: Grimoire overlay

**User Story:** As a player, I want a clay book that shows the seal and the announcement side by side, so that I can compare them and choose why the route is cursed.

#### Acceptance Criteria

1. WHILE the phase is `calm`, THE Interactable `grimoire` SHALL be locked, SHALL show the prompt "The book will not open yet", and SHALL NOT open the Grimoire overlay when the player interacts with it.
2. WHEN the phase is `possession` and the player interacts with the `grimoire`, THE Finale SHALL open the Grimoire overlay within 100 ms.
3. WHEN the Grimoire opens, THE Finale SHALL release pointer lock, disable the Controller so that movement and look input have no effect, and show the hand cursor.
4. WHEN the Grimoire opens, THE Grimoire SHALL be a `role="dialog"` with `aria-modal="true"` and SHALL move keyboard focus to an element inside itself.
5. WHILE the Grimoire is open, THE Grimoire SHALL keep keyboard focus inside itself, so that Tab from the last focusable element moves focus to the first and Shift+Tab from the first moves focus to the last.
6. WHEN the player presses Escape or activates the CLOSE button, THE Grimoire SHALL close.
7. WHEN the Grimoire closes, THE Finale SHALL enable the Controller, and the pointer SHALL stay unlocked until the player clicks the canvas.
8. THE ROA_Page SHALL show the ROA prefix, the authorized origin ASN in the form `AS13335`, and the max length in the form `/N`.
9. THE Announcement_Page SHALL show the announced prefix, the announcing origin ASN in the form `AS13335`, and the announced length in the form `/N`.
10. THE ROA_Page SHALL show the first ROA in the Possession's ROA list whose verdict is `invalid_asn` when the Cause is `unauthorized-origin-asn`, the first ROA whose verdict is `invalid_length` when the Cause is `max-length-violation`, and the first ROA in the list when the Cause is `unspecified`.
11. IF the Possession has no ROA, THEN THE ROA_Page SHALL show the text "ROA not reported" in place of the ROA prefix, authorized origin ASN and max length.
12. IF the Possession has more than one ROA, THEN THE ROA_Page SHALL show the text "and N more", where N is the number of ROAs in the list minus one.
13. THE Grimoire SHALL show on each page a provenance badge (`LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`) matching the Provenance of that page's data, with the source and the `capturedAt` time in ISO 8601 UTC in its tooltip.
14. THE Grimoire SHALL show every value exactly as it appears in the Possession data, with no rounding, no default and no generated number.
15. THE Grimoire SHALL offer exactly two clay seals, Wrong Origin and Too Specific, each as a `<button>` element with a visible text label and an `aria-pressed` attribute that is `true` only on the chosen seal.
16. IF the Cause is `unspecified`, THEN THE Grimoire SHALL show the text "cause not reported" and SHALL keep both seals selectable.
17. WHEN the player chooses a seal, THE Finale_Controller SHALL store the chosen cause, replacing any earlier choice, and THE Exorcism_Lever SHALL unlock.
18. THE Grimoire SHALL allow every action (choose a seal, close) to be completed with the keyboard only, using Tab and Shift+Tab to move focus, Enter or Space to activate a focused button, and Escape to close.
19. THE Grimoire SHALL render titles in the display font and every ASN, prefix, length and number in the body font.
20. IF the Possession is a RIPE NCC RPKI test beacon, THEN THE Grimoire footer SHALL also show the beacon note of Requirement 5.13 (a deliberately Invalid announcement, published for testing), taken from `grimoirePages(...).beaconNote`.

### Requirement 9: Exorcism lever, hold and straps

**User Story:** As a player, I want to pull the lever by holding a key, and to see the monster strain when I am wrong, so that my choice has weight.

#### Acceptance Criteria

1. WHILE no cause is chosen, THE Exorcism_Lever SHALL be locked, SHALL show the prompt "Choose why the route is cursed first", and SHALL ignore E presses so that the Hold_Tracker stays at 0 seconds of held time.
2. WHEN a cause is chosen and the player holds E while the pointer is locked and the crosshair targets the Exorcism_Lever, THE Hold_Tracker SHALL measure `Config_Module.lever.holdSeconds` (2 seconds) of held time and SHALL report completion on the first frame where the held time is greater than or equal to 2 seconds.
3. THE Hold_Tracker SHALL add to the held time, on each frame, the Engine frame delta clamped to `CONFIG.player.maxDelta` (0.05 seconds, the clamp the Engine already applies), so that a single stalled frame of 1 second or more adds at most 0.05 seconds and cannot complete the hold.
4. WHEN the player releases E, the crosshair no longer targets the Exorcism_Lever, or the pointer lock is lost, THE Hold_Tracker SHALL reset the held time to 0 on the same frame, and no try SHALL be counted.
5. WHILE the hold is running, THE Finale SHALL show a progress bar in the HUD with a text percentage from 0% to 100%, rounded down to a whole number and updated on every progress event of the Hold_Tracker, and SHALL hide the bar when the hold resets or completes.
6. WHEN the hold completes with a chosen cause, THE Finale_Controller SHALL count exactly one try and judge it as in Requirement 7, and the Hold_Tracker SHALL reset to 0 seconds so that one continuous key press cannot count a second try.
7. WHEN the try is wrong, THE Finale SHALL break one Strap in order (`strap-1`, then `strap-2`, then `strap-3`), increase the Mistake count by exactly 1, reset the chosen cause to none, and lock the lever again as in criterion 1.
8. WHEN the try is wrong, THE Doctor SHALL say "No! You've cut the wrong strap. Read the seal again." followed by one hint, shown through the Subtitle_Bar and subject to the Token_Guard. For Wrong_Origin the hint is "Compare the names. The seal blesses {roaAsn}. Who is speaking now?", where {roaAsn} is displayed in the form `AS13335`. For Too_Specific the hint is "The seal allows nothing longer than /{maxLength}. This announcement is /{announcedLength}."
9. WHEN the try is correct, THE Finale_Controller SHALL move the phase to `exorcised`, play the Exorcism_Sequence, and show the HUD text "ROUTE REJECTED BY ROV", and THE Finale SHALL keep the Exorcism_Lever locked and SHALL NOT count further tries or break further Straps.
10. WHEN the try is correct, THE Doctor SHALL say "Rejected! Any router that checks the seals will now refuse this route. That is Route Origin Validation. That is the exorcism." and SHALL add a sentence stating that the announcement itself is still Invalid (Cursed).
11. WHEN the Mistake count reaches 3, THE Finale_Controller SHALL move the phase to `bad-ending` after the Doctor_Line of criterion 8 has been issued, and THE Finale SHALL accept no further lever input.
12. THE Exorcism_Lever SHALL NOT call `completeGame`, and the lever SHALL only complete the hold of this requirement.

### Requirement 10: Bad ending

**User Story:** As a player who failed three times, I want a clear ending with a way to try again, so that failing is part of the story and not a dead end.

#### Acceptance Criteria

1. WHEN the Finale_Phase becomes `bad-ending`, THE Finale SHALL break all Straps that are not already broken, open the monster eyes, switch off the room lights over `Config_Module.badEnding.lightsOutSeconds` (2 seconds), and show a CRT panel with a bad route spreading.
2. THE CRT panel SHALL be a CSS stand-in for a world map, because no clay world-map asset exists yet. THE Finale SHALL allow the asset to replace the stand-in without any change to the Finale_Controller.
3. WHEN the Finale_Phase becomes `bad-ending`, THE Subtitle_Bar SHALL show the Doctor_Line "It spreads. Every router that trusts it, believes it. Without seals, lies travel at the speed of light." exactly once.
4. WHEN the lights-out transition of criterion 1 completes, THE Finale SHALL show a TRY THE FINALE AGAIN Plate_Button and a TITLE Plate_Button, and both SHALL remain visible and activatable until the player activates one of them.
5. WHEN the player activates TRY THE FINALE AGAIN, THE Finale_Controller SHALL retry as in Requirement 1.8.
6. WHEN the player activates TITLE, THE Finale SHALL close the RIS_Stream and return the player to the title screen.
7. WHILE `lightFlashMode()` returns `pulse`, THE Bad_Ending SHALL avoid any strobe, meaning that no light or CRT element changes brightness more than 3 times in any 1 second.
8. WHEN the Finale_Phase becomes `bad-ending`, THE Finale_Controller SHALL record the failed attempt, with its 3 Mistakes, in the Autopsy_Report Mistake count exactly once.

### Requirement 11: Good ending (dawn)

**User Story:** As a player who exorcised the monster, I want a short calm ending that closes the story, so that the run feels complete.

#### Acceptance Criteria

1. WHEN the Exorcism_Sequence ends, THE Finale_Controller SHALL move the Finale_Phase to `ending` and start the Dawn_Ending timeline at 0:00.
2. WHEN the Dawn_Ending timeline is at 0:00, THE Dawn_Ending SHALL slow the monster's breathing, close the monster's eyes, turn the cable glow green, and THE Doctor SHALL say "It sleeps. For now."
3. WHEN the Dawn_Ending timeline reaches 0:06, THE Dawn_Ending SHALL cut to a 2D scene that uses the `title-mansion` backdrop, with the cables glowing green and the letters of the FRANKENET sign lighting one by one, one letter per `Config_Module.dawn.letterSeconds` (0.5 seconds), and THE Doctor SHALL say "Somewhere out there, a real network is still announcing what it should not. Tonight, you learned how to stop it."
4. WHEN the Dawn_Ending timeline reaches 0:15, THE Dawn_Ending SHALL raise the camera, start scrolling the ticker, and THE Doctor SHALL say "The internet is never finished. It is stitched together, every day, by people like you."
5. WHILE the ticker is visible, THE ticker SHALL show only prefixes taken from real Pulses of the RIS_Stream received during the current run, each labelled with its Provenance badge (`LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`).
6. IF the RIS_Stream has produced no Pulse during the current run when the timeline reaches 0:15, THEN THE Dawn_Ending SHALL hide the ticker and SHALL not show any placeholder or invented prefix.
7. WHEN the Dawn_Ending timeline reaches 0:22, THE Doctor SHALL say "Now... shall we examine your network?" and THE App SHALL move to the Autopsy_Report through the Clay_Smear.
8. WHEN the player activates the SKIP button during the Dawn_Ending, THE Finale_Controller SHALL stop the Dawn_Ending, and THE App SHALL move to the Autopsy_Report through the Clay_Smear without waiting for the 0:22 mark.
9. THE Dawn_Ending SHALL show the SKIP button from timeline 0:00 until the transition to the Autopsy_Report starts.
10. THE Dawn_Ending SHALL step its animation with the Stop_Motion_Clock and SHALL never flash more than 3 times in any one-second window.
11. WHILE `prefers-reduced-motion: reduce` is set, THE Dawn_Ending SHALL keep the camera still at 0:15 and SHALL light all letters of the FRANKENET sign at 0:06 at once.

### Requirement 12: Autopsy Report and navigation

**User Story:** As a player, I want a results screen that shows my time, mistakes, rank and the real data I used, so that I leave with proof the data was real.

#### Acceptance Criteria

1. WHEN the Autopsy_Report opens, THE Finale SHALL call `ctx.completeGame` exactly once and the SceneManager SHALL emit `game-complete` exactly once, replacing the lever stub in `src/floors/finale/index.ts`.
2. THE Autopsy_Report SHALL show the total run time as `m:ss`, with minutes unpadded, seconds padded to 2 digits and seconds in the range 00 to 59. A run time of 3600 seconds or more SHALL show the minutes as a number above 59 (for example `61:05`).
3. THE Autopsy_Report SHALL show one mistakes row for each of the Prologue, Floor 1, Floor 2 and the Finale. The Finale row SHALL show the Mistake count from the Finale_Controller as an integer (cumulative across retries). Each other row SHALL show the text "not recorded yet".
4. THE Autopsy_Report SHALL show exactly one rank (Intern, Resident, Surgeon or Exorcist), chosen from the run time and the Finale Mistake count by the thresholds in the Config_Module. IF the run time and Mistake count match more than one rank threshold, THEN THE Autopsy_Report SHALL show the highest matching rank.
5. WHILE the Judge_Tour is on, THE Autopsy_Report SHALL show the text "Judge Tour, not ranked" and SHALL NOT show any of the four rank names.
6. THE Autopsy_Report SHALL show a section titled "Tonight's real data" that lists every entry of the Data_Ledger. Each entry SHALL show its source, its badge as text and icon (LIVE, CACHED or GHOST) and its `capturedAt` time in UTC in ISO 8601 form.
7. THE Data_Ledger SHALL contain only sources that were actually used during the run, and SHALL contain at most one entry per source, keeping the entry with the newest `capturedAt`. IF the Data_Ledger has no entries, THEN THE Autopsy_Report SHALL show a line stating that no data sources were used, and SHALL NOT show invented entries.
8. THE Autopsy_Report SHALL show exactly two Plate_Buttons: CHECK YOUR OWN NETWORK and TITLE. WHEN the player activates CHECK YOUR OWN NETWORK, THE App SHALL dispatch the `open-possessed` action and show the existing `possessed-placeholder` screen.
9. WHEN the player activates TITLE, THE App SHALL dispatch the `return-to-title` action. WHEN `GameHost.returnToTitle` runs, it SHALL stop the Engine loop, unmount the floor, close the RIS_Stream, release pointer lock and discard the run time, Mistake count and Data_Ledger, so that a later START EXORCISM begins a fresh run with a run time of 0:00, 0 Mistakes and an empty Data_Ledger.
10. THE Screen_State SHALL accept the actions `return-to-title` and `open-possessed` from the `game` state, and SHALL leave the state unchanged and raise no error IF either action is dispatched from any other state.
11. THE Autopsy_Report SHALL contain no SHARE button.
12. WHEN the Autopsy_Report opens, THE Autopsy_Report SHALL place keyboard focus on CHECK YOUR OWN NETWORK within 100 ms. THE Autopsy_Report SHALL let the player reach and activate both Plate_Buttons using only Tab, Shift+Tab, Enter and Space.

### Requirement 13: Judge Tour

**User Story:** As a judge with three minutes, I want the Finale to play itself in about 25 seconds, so that I see the climax without playing it.

#### Acceptance Criteria

1. WHEN the Finale mounts with the Judge_Tour on, THE Finale_Controller SHALL skip the live search, the Calm_Phase and the `Config_Module.calm.minSeconds` minimum, SHALL start the possession at 0 seconds from the bundled Possession_Snapshot, and SHALL make no RIPEstat call during the Judge_Tour. THE RIS_Stream SHALL still run, so that the breathing, the Stream_Badge and the ticker use real pulses (live or replay).
2. WHILE the Judge_Tour is on, THE Judge_Tour_Script SHALL run on the injected clock with these times measured from the start of the possession, each event occurring within 100 ms of its time: possession at 0 s; the Grimoire opens at 3 s with the correct seal highlighted by an outline, a text label "Correct answer" and an icon; the cause is selected at 8 s; the lever hold starts at 9 s and lasts 2 s through the same Hold_Tracker; the Exorcism_Sequence at 11 s; the compressed Dawn_Ending from 11 s to 22 s; the Autopsy_Report open by 25 s.
3. THE Judge_Tour_Script SHALL call the same Finale_Controller methods as a real player (choose cause, complete hold, advance phase), so that it cannot drift from the real code path.
4. THE Judge_Tour_Script SHALL select the Cause that the Possession_Snapshot records, so that the selection counts as a correct try and the run records 0 Mistakes.
5. WHEN the Autopsy_Report opens in the Judge_Tour, THE Autopsy_Report SHALL state that the Possession came from the CACHED_SNAPSHOT and SHALL list the Possession_Snapshot in the Data_Ledger with its source and `capturedAt`.
6. IF the Possession_Snapshot is unavailable in the Judge_Tour, THEN THE Finale SHALL enter the `unavailable` phase of Requirement 5.10, SHALL NOT run the Judge_Tour_Script, and SHALL show no invented data.
7. WHEN the player presses Escape or clicks SKIP during the Judge_Tour_Script, THE Judge_Tour_Script SHALL stop all its pending timed events and jump to the Autopsy_Report within 500 ms, and the Autopsy_Report SHALL show the same content as an uninterrupted run.
8. THE Judge_Tour_Script SHALL use the injected clock and no real-time timer, so that a test advancing the fake clock to 25 s reaches the Autopsy_Report without waiting in real time.

### Requirement 14: Doctor lines

**User Story:** As a student, I want every Doctor line to carry the real technical reason with real values, so that each scare teaches one concept.

#### Acceptance Criteria

1. WHEN the Finale reaches the moment of a Doctor_Line of section 8 or section 9, THE Finale SHALL show that line in the Subtitle_Bar through `App.subtitles`.
2. THE Finale SHALL fill the tokens `{updatesPerMin}`, `{announcedAsn}`, `{announcedPrefix}`, `{roaAsn}`, `{maxLength}` and `{announcedLength}` only from the Update_Rate_Meter, the Possession and its `RpkiValidation`, and SHALL NOT fill any of them from a literal, a default or `Math.random()`.
3. THE Finale SHALL format `{announcedAsn}` and `{roaAsn}` as `AS` followed by the decimal ASN (for example `AS13335`), `{maxLength}` and `{announcedLength}` as base-10 integers, and `{updatesPerMin}` as a base-10 integer rounded to the nearest whole number.
4. THE Finale SHALL keep the text of every Doctor_Line and every fallback variant in one strings module, `src/floors/finale/strings.ts`, and SHALL NOT define Doctor_Line text in any other file.
5. IF a token of a Doctor_Line is missing, is `undefined`, `null`, `NaN` or an empty string, or is not a finite number where a number is required, THEN THE Token_Guard SHALL show the fallback variant of that line, which contains no digit and no `{` or `}` character, and SHALL NOT show a raw token or any substituted value.
6. WHEN the Calm_Phase starts, THE Finale SHALL show the line "Networks tell each other which addresses they own. That is BGP. It runs on trust. And trust, my friend, can be possessed." exactly as written, and SHALL allow the line to play in full before the possession starts, because the Calm_Phase lasts at least `Config_Module.calm.minSeconds` (8 seconds).
7. WHEN the Grimoire opens, THE Doctor SHALL show the line "The Holy Seal is a ROA, signed by the true owner at their registry. It names who may announce these addresses, and how specific they may be." exactly as written, once per opening.
8. THE Finale SHALL NOT contain, in any Doctor_Line or fallback variant, the phrases "BGP hijack" or "BGP route leak" applied to the Possession, because the data does not establish intent or scope.
9. THE Finale SHALL show every Doctor_Line in the Subtitle_Bar by default, with no sound required, and SHALL show it in the same way when sound is absent.
10. WHEN the possession starts, THE Finale SHALL cancel any Calm_Phase Doctor_Line still waiting to be shown and SHALL not show a Calm_Phase line after the possession line. A live Invalid confirmed before 8 seconds is held until 8 seconds (Requirement 1.4), so the BGP explanation line of criterion 6 is not cut off by an early possession.
11. WHEN the possession starts from the beacon snapshot, THE Finale SHALL show the Doctor_Line `possession.beacon` after the possession line and the recorded-capture line (Requirement 5.13), with the Token_Guard fallback when a token is missing.

### Requirement 15: Accessibility

**User Story:** As a player with different needs, I want the Finale to be readable, operable without a mouse in the overlays, and free of harmful flashing, so that everyone can finish it.

#### Acceptance Criteria

1. THE Finale SHALL give every colour-coded state (INVALID, CURSED, SEALED, each DataMode of the Stream_Badge, and the correct-answer highlight) a visible text label or an icon, so that the state is identifiable without perceiving colour.
2. WHERE the subtitles setting is on, THE Finale SHALL show every Doctor_Line through the Subtitle_Bar, and WHERE the subtitles setting is off, THE Finale SHALL show no Doctor_Line in the Subtitle_Bar. THE subtitles setting SHALL default to on.
3. WHILE the reduce flashing setting is on, THE Finale SHALL replace every strobe with a pulse of at most 1 brightness or colour change per second.
4. THE Finale SHALL cause no element to change between light and dark, or flash, more than 3 times in any 1-second window, in any setting.
5. WHEN the Grimoire, the Autopsy_Report, the Bad_Ending buttons or the unavailable state is shown, THE Finale SHALL allow every control in it to be reached with the Tab key, to be activated with the Enter key or the Space key, and to be dismissed or backed out of with the Escape key where the control set has a close or back action, with a visible focus indicator on the focused control.
6. IF keyboard focus is inside the Grimoire, the Autopsy_Report, the Bad_Ending buttons or the unavailable state, THEN THE Finale SHALL keep Tab and Shift+Tab focus inside that overlay until it is closed.
7. THE Grimoire and the HUD text SHALL reach a contrast ratio of at least 7:1 between text and its plate, measured against the plate colour behind the text.
8. WHEN the Finale_Phase changes, THE Finale SHALL write a plain-text description of the new phase into a region with `aria-live="polite"` within 500 ms of the change.
9. IF the same Finale_Phase is entered twice in a row, THEN THE Finale SHALL NOT write a second announcement for it.

### Requirement 16: Engine and UI seams

**User Story:** As a maintainer, I want the Finale to use small, named seams in the engine and UI, so that the other floors can reuse them.

#### Acceptance Criteria

1. THE Interactable SHALL accept an optional `holdSeconds` value that is a number greater than 0 and at most 10.
2. WHERE an Interactable has `holdSeconds` set, THE Engine SHALL NOT emit `interact` for it, and WHEN the player presses the interaction key on it, THE Engine SHALL emit `hold-start` once through the Hold_Tracker.
3. WHILE the interaction key is held on an Interactable with `holdSeconds` set, THE Engine SHALL emit `hold-progress` on every frame with a value from 0 to 1 that equals elapsed held seconds divided by `holdSeconds`, clamped to 1.
4. IF the interaction key is released, or the player looks away from the Interactable, or the Interactable leaves reach before the held time reaches `holdSeconds`, THEN THE Engine SHALL emit `hold-cancel` once and reset progress to 0.
5. WHEN the held time reaches `holdSeconds`, THE Engine SHALL emit `hold-complete` once, and SHALL NOT emit `hold-cancel` for the same hold.
6. WHERE an Interactable has no `holdSeconds`, THE Engine SHALL emit a single `interact` event per press and SHALL NOT emit any `hold-*` event, and the existing engine tests SHALL pass unchanged.
7. THE LightingRig SHALL provide `setMood('calm' | 'possessed')`. WHEN `setMood('possessed')` is called, THE LightingRig SHALL apply a red tint, and WHEN `setMood('calm')` is called, THE LightingRig SHALL remove the tint and restore the calm light values.
8. WHILE `lightFlashMode()` returns `pulse`, THE LightingRig SHALL replace every strobe with a pulse of at most 1 cycle per second and SHALL emit no more than 3 brightness flashes in any 1 second.
9. THE Engine SHALL provide `pause()`, `resume()` and `unmountFloor()`. WHEN `pause()` is called, THE Engine SHALL stop advancing floor updates and rendering new frames. WHEN `resume()` is called, THE Engine SHALL continue from the paused state with no jump in elapsed time. WHEN `unmountFloor()` is called, THE Engine SHALL dispose the floor's meshes, materials and textures and remove its event listeners.
10. WHEN `GameHost.returnToTitle` is called, THE GameHost SHALL call `pause()` and `unmountFloor()` before the title screen is shown.
11. THE Controller SHALL provide `unlock()` and `setEnabled(boolean)`. WHEN `setEnabled(false)` is called, THE Controller SHALL ignore movement, look and interaction input until `setEnabled(true)` is called. WHEN `unlock()` is called, THE Controller SHALL release pointer lock. THE Grimoire SHALL use both.
12. WHILE the Screen_State is `game`, THE Screen_State SHALL accept the actions `return-to-title` and `open-possessed`. IF either action is received in any other state, THEN THE Screen_State SHALL leave its state unchanged.
13. THE `createFinale(deps)` function SHALL accept FinaleDeps. WHERE `createFinale()` is called without deps, THE Finale SHALL stay inert, with no network call, no RIS_Stream and no timer, as in the greybox.
14. THE Finale floor SHALL contain the meshes `strap-1`, `strap-2`, `strap-3`, two monster eye meshes, and a CRT screen texture. THE Finale floor SHALL use no more than 3 textures in total.
15. THE Finale layout and budget tests SHALL be updated to the new props. THE tests of every other floor SHALL give the same results as before this change.
16. THE Finale SHALL create every surface material with `createClayMaterial()` and SHALL NOT use `MeshStandardMaterial` directly.
17. THE Finale SHALL include no real brand logo and no copyrighted material.

### Requirement 17: Performance and robustness

**User Story:** As a player on a mid-range laptop, I want the Finale to run smoothly and never get stuck, so that the demo always works.

#### Acceptance Criteria

1. WHILE the Finale is mounted on a Mid_Range_Laptop, THE Finale SHALL render at an average of at least 58 frames per second over 10 seconds (the same target as engine-and-greybox requirement 14.5), with shadows enabled only on hero props, a pixel ratio of at most 2, and the racks and cables drawn as `InstancedMesh`.
2. WHILE the Finale is mounted, THE Finale SHALL allocate no new object per frame in the Pulse_Pipeline, the Hold_Tracker and the CRT drawing, other than reused scratch objects and the objects `readPulse` returns.
3. IF the RIS_Stream fails, THEN THE Finale SHALL continue with the replay of the adapter, THE Stream_Badge SHALL show CACHED within 1 second of the failure, and the Data_Ledger SHALL record the replay source with the CACHED_SNAPSHOT badge and its `capturedAt`.
4. IF an RPKI call fails, THEN THE Possession_Finder SHALL count the failure and continue as in Requirement 4.9.
5. IF no Possession_Snapshot is available, THEN THE Finale SHALL enter the `unavailable` phase, SHALL show a Doctor_Line stating that no real Invalid announcement could be loaded, and SHALL never fabricate a Possession.
6. THE Finale SHALL never reach a phase from which none of the following can be reached: a Possession, the `unavailable` phase, or an ending (Dawn_Ending or Bad_Ending).
7. WHEN the Finale unmounts during a search, THE Finale SHALL abort every in-flight call, SHALL close the RIS_Stream, and SHALL ignore any result that arrives after the unmount.
8. THE Finale SHALL call RIPEstat and RIS Live only through `src/adapters/`.
9. THE Finale SHALL contain no `Math.random()`, no `any`, and no user-visible string outside the strings modules.

### Requirement 18: Testing and verification

**User Story:** As a maintainer, I want the network-accuracy and RPKI logic proven by tests, so that the Finale never teaches a wrong fact, while the other tests stay optional to keep the schedule.

#### Acceptance Criteria

1. THE project SHALL run the tests of this spec with Vitest and fast-check in the `node` environment, with no browser, DOM or WebGL dependency.
2. THE project SHALL treat as required only the network-accuracy and RPKI tests (a) to (m) listed in criterion 3, and every other test of this spec SHALL be optional.
3. THE project SHALL include these required tests, each as at least one Vitest case that fails when the stated behavior is broken:
   - (a) The provenance badge mapping and the Data_Ledger: each data source used shows exactly one of `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`, and each ledger entry has `source`, badge and `capturedAt` (Requirements 3.7, 12.6, 12.7).
   - (b) Honest updates per minute: the Update_Rate_Meter returns a number only while the RIS_Stream status is `live`, returns no number during replay, and equals the formula of Requirement 3.1 (Requirements 3.1 to 3.4).
   - (c) Candidate extraction: a Pulse with an AS_SET origin yields no Candidate, a non-routable prefix yields no Candidate, a repeated (prefix, origin ASN) pair yields one Candidate, the queue never exceeds its Config_Module bound, and the same input always gives the same order (the Candidate_Rules, Requirements 4.2 to 4.5).
   - (d) The Possession_Finder rate limit of 1 RIPEstat call per second and its 30 second deadline, and the possession-start time being the later of 8 seconds after mount and the moment the finder settles, tested with an injected clock and no real waiting. The cases are: an Invalid confirmed before 8 seconds starts the possession at exactly 8 seconds; an Invalid confirmed after 8 seconds starts it on the confirmation frame; no confirmation starts it exactly at the deadline (30 seconds) with the snapshot; an early give-up before 8 seconds starts it at 8 seconds with the snapshot (Requirements 1.4, 1.5, 4.7, 4.8, 4.16, 4.17).
   - (e) The Possession_Finder accepts a result only when it is RFC 6811 Invalid and carries LIVE_STREAM provenance, and rejects Valid, NotFound, errors and results with any other provenance (Requirements 4.11, 4.12).
   - (f) Possession_Snapshot validation: a snapshot whose `rpki` part is not Invalid, whose looking-glass response does not show the Possession prefix with the Possession ASN as the single origin, or that lacks `source`, `capturedAt`, `provenance: "CACHED_SNAPSHOT"` or the raw response, is rejected; the bundled files in `data/cache/finale/` all pass the validation and keep their own `capturedAt` (Requirements 5.6 to 5.9).
   - (m) The beacon label: whenever the Possession comes from the beacon snapshot, the Grimoire footer note and the Doctor_Line `possession.beacon` state that it is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement, in the pure helpers and in the Finale_Controller output (including the Judge_Tour and a retry), and neither is shown for a live Possession (Requirement 5.13).
   - (g) Cause judging for all three Cause values, including `unspecified`, against both Wrong_Origin and Too_Specific (Requirements 7.1 to 7.5).
   - (h) Grimoire page content: every value on the ROA_Page and the Announcement_Page equals a value in the Possession data, no value is invented, and the ROA choice rule holds (Requirements 8.8 to 8.14).
   - (i) The Doctor_Line Token_Guard: a Doctor_Line with a missing `{token}` is replaced by its fallback variant, and the output never contains a literal `{` or `}` token (Requirement 14.5).
   - (j) The Autopsy_Report source list equals the Data_Ledger entry for entry (Requirements 12.6, 12.7).
   - (k) Terminology and wording: "Sealed" never appears for an Invalid announcement, the Cause is named as unauthorized origin ASN or maxLength violation, and no text says router behavior "creates a ROA" (Requirements 7.6 to 7.9, 9.9, 9.10).
   - (l) A scan finds no `Math.random()` in `src/floors/finale/` and in the finale modules of `src/ui/` (Requirement 17.9).
4. THE project MAY include optional tests for: the Finale_Phase transitions, the Hold_Tracker, the Judge_Tour_Script timeline, the pulse smoothing, the rank thresholds, the Screen_State actions, the layout and budget of the new props, and the CRT texture function.
5. THE required tests SHALL use only the real fixtures of Requirement 5.12 and the real bundled captures as telemetry input, and no required test SHALL use hand-written or `Math.random()`-generated telemetry. Fast-check generators MAY vary structure (for example ordering, duplicates and timing), and every telemetry value in a generated input SHALL be taken from those fixtures and captures.
6. THE required tests SHALL read tuning values from the Config_Module, except the tests that check the requirement values themselves, which SHALL assert these literals: 8 seconds (minimum calm), 30 seconds (finder deadline), 1 call per second (finder rate), 2 second hold, 4 Pulses per second, and 3 Mistakes.
7. WHEN the spec is implemented, THE project SHALL describe in `docs/PROGRESS.md` each of these manual checks with its steps and expected result: a live run with a found Possession (if one appears within 30 seconds), a run with the Possession_Snapshot, three wrong tries leading to the Bad_Ending, a correct try leading to the Exorcism_Sequence, the Dawn_Ending, the Autopsy_Report, return to TITLE followed by a fresh START, the Judge Tour completing the Finale in 25 seconds (±5 seconds), the reduce flashing setting, and keyboard-only operation of the Grimoire.
8. IF a required test fails, THEN THE project SHALL report the spec as not complete, and the failure of an optional test SHALL NOT block completion.
