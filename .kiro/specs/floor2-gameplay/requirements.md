# Requirements Document

## Introduction

Floor 2 (the Seance Ward) becomes playable as described in section 7 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. The game picks one IODA outage event, shows three candles (BGP, Active Probing, Telescope), and the player places one of three Tarot cards on the planchette. A rules engine decides the correct card. A correct card relights the candles and unlocks the Finale door. A wrong card burns and The Doctor names the contradicting signal.

This spec replaces the earlier two-signal version. The verdict now uses three IODA signals: `bgp`, `ping-slash24` and `merit-nt` (the telescope series). Each signal is compared with its own baseline, never with absolute values. The verdict names a pattern in the signals and never a cause.

Scope: this document is a specification only. It changes no source code. Requirements 1 and 8 list the code and document changes that the later tasks will make.

Out of scope: planchette physics, 3D Tarot cards, real sound, Autopsy ledger wiring, Journal entries, RPKI checks on this floor, and any language model text.

Threshold note: the 15, 25 and 50 percent drop boundaries in Requirement 3 are the rules given by the project owner. This floor uses no other boundary and no RFC 6811 Invalid-origin clause.

## Glossary

- **Floor2**: the `floor2` floor module in `src/floors/floor2/`.
- **Floor2_Controller**: the state machine of Floor2. It has no DOM and no Three.js dependency.
- **Rules_Engine**: the pure function `decideVerdict(bgp, probing, telescope, cfg)` that returns `power-cut`, `broken-route`, `firewall` or `inconclusive`, with the reason. No other code decides a verdict.
- **IODA_Adapter**: `src/adapters/ioda.ts`.
- **BGP_Signal**: the IODA `bgp` series (visible routes).
- **Probing_Signal**: the IODA `ping-slash24` series (responding /24 blocks).
- **Telescope_Signal**: the IODA `merit-nt` series (unsolicited background traffic seen by the Merit network telescope).
- **Baseline**: the median of the non-null values of a signal in the 12 hours before the event start.
- **Sustained_Low**: the lowest level that a signal held for `k = ceil(3600 / step)` consecutive non-null points inside the event. For every run of `k` consecutive points, take the highest value in the run. The Sustained_Low is the lowest of those values. A single point never sets it.
- **Drop**: `1 - Sustained_Low / Baseline`, clamped to the range 0 to 1, for one signal. The names `bgpDrop`, `probeDrop` and `telescopeDrop` refer to the three signals.
- **Verdict**: one of Power Cut, Broken Route, Firewall or Inconclusive.
- **Outage_Case**: one round: the entity, the event start, the three series, the provenance badge, the metrics and the Verdict.
- **Clear_Verdict**: any Verdict other than Inconclusive.
- **Live_Event**: an IODA outage event that started within the last 7 days.
- **Rogers_Ghost**: the Rogers AS812 event of 2022-07-08, stored as a `HISTORICAL_GHOST` snapshot with the three series.
- **Facebook_Ghost**: the stored Facebook AS32934 event of 2021-10-04 captured from RIPEstat (`bgp-update-activity` and `routing-history`).
- **Provenance_Badge**: `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`.
- **Judge_Tour**: the 90 second scripted run of the whole game for judges.

## Requirements

### Requirement 1: Telescope signal in the IODA adapter

**User Story:** As a developer, I want the IODA adapter to accept the `merit-nt` series, so that Floor2 can read the Telescope_Signal through the same validated path as the other signals.

#### Acceptance Criteria

1. THE IODA_Adapter SHALL include `merit-nt` in the `IodaSignalDatasource` type, next to `bgp` and `ping-slash24`.
2. WHEN `parseSignals` receives a series whose datasource is `merit-nt`, THE IODA_Adapter SHALL keep the series with its `null` gaps.
3. WHEN `getSignals` receives the datasource `merit-nt`, THE IODA_Adapter SHALL request that series and return it.
4. IF `getSignals` receives a datasource other than `bgp`, `ping-slash24` or `merit-nt`, THEN THE IODA_Adapter SHALL return an invalid-input error that lists the three accepted values.
5. WHEN Floor2 requests the signals of one event, THE IODA_Adapter SHALL return the three series for the same time window.

### Requirement 2: Baseline and Sustained_Low

**User Story:** As a network engineer, I want each signal compared with its own recent normal, so that a quiet network and a busy network are judged fairly.

#### Acceptance Criteria

1. THE metrics code (`computeSignalMetrics`) SHALL compute the Baseline of each signal as the median of its non-null values before the event start, inside the Case_Window that begins 12 hours before the event, and SHALL require at least 6 non-null baseline points.
2. THE metrics code SHALL compute the Sustained_Low of each signal over the event using a hold of `k = ceil(3600 / step)` consecutive non-null points (2 points at the fixed 1800 s step).
3. THE metrics code SHALL compute the Drop of each signal from its own Baseline and its own Sustained_Low.
4. IF a signal has fewer than 6 non-null values in the baseline window, THEN THE metrics code SHALL report that signal as missing (`no-baseline`).
5. IF a signal has a Baseline of 0, THEN THE metrics code SHALL report that signal as missing (`no-baseline`).
6. IF a signal has no run of `k` consecutive non-null points inside the event, THEN THE metrics code SHALL report that signal as missing (`no-event-data`). An empty series is `no-signal` and a series step above 3600 s is `bad-step`; both also count as missing.

### Requirement 3: Three-signal verdict rules

**User Story:** As a student, I want a clear rule for each outage pattern, so that I can learn which signals separate a power cut, a broken route and a firewall.

#### Acceptance Criteria

1. WHEN `bgpDrop` is over 50% AND `probeDrop` is over 50% AND `telescopeDrop` is over 50%, THE Rules_Engine SHALL return Power Cut.
2. WHEN `bgpDrop` is over 50% AND `probeDrop` is over 50% AND `telescopeDrop` is 25% or less, THE Rules_Engine SHALL return Broken Route.
3. WHEN the BGP_Signal and the Probing_Signal are present AND `probeDrop` is over 50% AND `bgpDrop` is 15% or less, THE Rules_Engine SHALL return Firewall. The Telescope_Signal is not needed: Firewall is returned whether `telescopeDrop` has any value or the Telescope_Signal is missing.
4. IF no condition in criteria 1 to 3 matches, THEN THE Rules_Engine SHALL return Inconclusive, and The Doctor SHALL say the signs are unclear and SHALL name no cause. This includes a `telescopeDrop` above 25% and up to 50% (inclusive) while `bgpDrop` and `probeDrop` are over 50%: no rule claims that zone.
5. IF the BGP_Signal or the Probing_Signal is missing, THEN THE Rules_Engine SHALL return Inconclusive. IF only the Telescope_Signal is missing, THEN THE Rules_Engine SHALL return Firewall when criterion 3 matches and Inconclusive otherwise, because Power Cut and Broken Route need all three signals.
6. THE conditions of criteria 1 to 3 SHALL be mutually exclusive by construction: Firewall requires `bgpDrop` of 15% or less while Power Cut and Broken Route require `bgpDrop` over 50%, and Power Cut and Broken Route differ on `telescopeDrop` (over 50% versus 25% or less).
7. THE Rules_Engine SHALL return its Verdict from the signal metrics alone, and no language model SHALL change that Verdict.
8. THE Floor2 SHALL show a reason string that names the three Drop values used, built from the metrics that the Rules_Engine returns.

### Requirement 4: Event selection

**User Story:** As a judge, I want the floor to start from a real event with a readable answer, so that the puzzle is fair.

#### Acceptance Criteria

1. WHEN Floor2 loads, THE Floor2_Controller SHALL request recent IODA events and build an Outage_Case for each candidate Live_Event.
2. THE Floor2_Controller SHALL prefer a Live_Event whose Verdict is a Clear_Verdict, and SHALL give that Outage_Case the Provenance_Badge `LIVE_STREAM`.
3. WHERE the latest live result comes from a stored response, THE Floor2_Controller SHALL give the Outage_Case the Provenance_Badge `CACHED_SNAPSHOT`.
4. IF no Live_Event has a Clear_Verdict, THEN THE Floor2_Controller SHALL fall back to the Rogers_Ghost when its Verdict is a Clear_Verdict.
5. IF no Live_Event has a Clear_Verdict AND the Rogers_Ghost Verdict is Inconclusive, THEN THE Floor2_Controller SHALL fall back to the Facebook_Ghost as an unscored Broken Route lesson labeled "historical ghost".
6. THE Floor2_Controller SHALL show the Provenance_Badge `HISTORICAL_GHOST` on every Outage_Case taken from a ghost.
7. WHEN the Outage_Case comes from the Facebook_Ghost, THE Floor2_Controller SHALL skip the card choice, SHALL not count a Mistake, and SHALL let the player continue to the Finale door after The Doctor's lesson.
8. IF no live event and no ghost can be loaded, THEN THE Floor2_Controller SHALL enter the `unavailable` phase and SHALL unlock the Finale door so that the game stays playable.

### Requirement 5: Gameplay of section 7

**User Story:** As a player, I want to read three candles and choose a Tarot card, so that I learn how to tell outage types apart.

#### Acceptance Criteria

1. WHEN the Outage_Case is ready, THE Floor2 SHALL slide the planchette to the entity and show a label with the entity name and the event start time.
2. THE Floor2 SHALL show three candles: BGP, Active Probing and Telescope, each with a flame height equal to the Sustained_Low as a share of that signal's own Baseline.
3. THE Floor2 SHALL show three Tarot cards: The Power Cut, The Broken Route and The Firewall.
4. WHEN the player places the card that matches the Verdict, THE Floor2 SHALL relight the three candles, glow the map region and unlock the Finale door.
5. WHEN the player places a card that does not match the Verdict, THE Floor2 SHALL burn that card, SHALL let the player choose again, and SHALL count one Mistake.
6. WHEN a wrong card burns, THE Floor2 SHALL show The Doctor line that names the contradicting signal, its percent of normal and the burned card.
7. THE Floor2 SHALL show the Provenance_Badge on the label and on each candle value.
8. WHEN the correct card is placed, THE Floor2 SHALL show The Doctor line that states the Verdict and that real people lost their connection.

### Requirement 6: Rogers merit-nt recapture

**User Story:** As a maintainer, I want the Rogers ghost to include the telescope series, so that the ghost can be scored with the three-signal rules.

#### Acceptance Criteria

1. WHEN the maintainer runs the capture, THE capture script SHALL download the `merit-nt` series for Rogers AS812 for 2022-07-08 and its 12 hour baseline from the IODA API.
2. THE capture script SHALL store the `source`, `capturedAt` as ISO 8601 UTC, and the raw response beside the existing `bgp` and `ping-slash24` ghost files.
3. IF the IODA API returns no `merit-nt` series for that date, THEN THE capture script SHALL record the empty response in `docs/AGENT_CATCHES.md`, and THE Rules_Engine SHALL score the Rogers_Ghost from `bgp` and `ping-slash24` only: Firewall if criterion 3 of Requirement 3 matches, Inconclusive otherwise.
4. WHEN the three Rogers series are stored, THE Rules_Engine SHALL compute the Rogers_Ghost Verdict, and THE maintainer SHALL record that Verdict and the three Drop values in `docs/AGENT_CATCHES.md`.
5. WHILE the Rogers_Ghost Verdict is a Clear_Verdict, THE Floor2 SHALL treat the Rogers_Ghost as a scored round.

### Requirement 7: Doctor voice and accuracy

**User Story:** As a network engineer, I want The Doctor to state facts the signals prove, so that I can trust what the game says.

#### Acceptance Criteria

1. THE Floor2 SHALL write every Doctor line so that it contains the technical reason in plain words.
2. THE Floor2 SHALL keep every Doctor line free of any claim about who or what caused the outage.
3. THE Floor2 SHALL show every percent value with a Provenance_Badge.
4. THE Floor2 SHALL display ASNs in the form `AS812`.
5. THE Floor2 SHALL use the real values of the Outage_Case in Doctor lines, and no invented number.
6. WHEN the Outage_Case comes from the Facebook_Ghost, THE Floor2 SHALL describe it as a BGP withdrawal observed in RIPEstat data, labeled "historical ghost".

### Requirement 8: Steering and storyboard updates

**User Story:** As a maintainer, I want the written rules to match the engine, so that the docs, the agent and the code agree.

#### Acceptance Criteria

1. THE maintainer SHALL update rules 1 to 4 of "The Doctor's signal correlation rules" in `.kiro/steering/network-accuracy.md` to the three-signal conditions of Requirement 3, with the baseline and hold time of Requirement 2.
2. THE maintainer SHALL update section 7 of `docs/STORYBOARD_AND_GAME_SCRIPT.md` so that it names the Power Cut, Broken Route, Firewall and Inconclusive verdicts, the three candles, the Rogers merit-nt ghost and the Facebook fallback.
3. THE maintainer SHALL keep the section 7 Judge Tour line at 12 seconds.

### Requirement 9: Judge Tour

**User Story:** As a judge with 3 minutes, I want Floor 2 to finish fast, so that I can see the whole game.

#### Acceptance Criteria

1. WHILE the Judge_Tour runs, THE Floor2 SHALL slide the planchette, place the correct card and unlock the Finale door in about 12 seconds.
2. WHILE the Judge_Tour runs, THE Floor2 SHALL show the Provenance_Badge on the label and the candles.
3. WHILE the Judge_Tour runs AND no live event has a Clear_Verdict, THE Floor2 SHALL use the Rogers_Ghost if its Verdict is clear, and otherwise SHALL play the Facebook_Ghost lesson within the same 12 seconds.

### Requirement 10: Required tests

**User Story:** As a maintainer, I want a small set of tests on the one piece that decides the answer, so that the verdict stays correct.

#### Acceptance Criteria

1. THE test suite SHALL include a Rules_Engine test that checks one input for each of Power Cut, Broken Route, Firewall and Inconclusive.
2. THE test suite SHALL include Rules_Engine tests in which a missing BGP_Signal returns Inconclusive, a missing Probing_Signal returns Inconclusive, and a missing Telescope_Signal returns Inconclusive for Power Cut and Broken Route inputs but still returns Firewall for a Firewall input.
3. THE test suite SHALL include a Rules_Engine property test that shows no Verdict other than Inconclusive is returned unless the signals that verdict needs are present: all three for Power Cut and Broken Route, BGP and Probing for Firewall.
4. THE test suite SHALL treat every other Floor2 test as optional.
