> **SUPERSEDED** by `.kiro/specs/possessed-mode/`. Kept for reference only.

# Requirements Document

## Introduction

This spec builds "Is your network possessed?", the real network health tool of FRANKENET, from section 10 of `docs/STORYBOARD_AND_GAME_SCRIPT.md` and the ROA vs ROV correction in `KIRO_KICKOFF_PROMPT.md` (Exorcism Scroll). The player types a domain, an IPv4 or IPv6 prefix, or an ASN. The Doctor inspects it and shows three stations on one DOM screen in the clay UI kit style:

1. **RPKI Seal Altar.** The announced prefixes with their RFC 6811 state: Sealed (Valid), Cursed (Invalid, with the reason) or Unprotected (NotFound), and a coverage percent, from RIPEstat.
2. **IODA chart.** Seven days of the `bgp` and `ping-slash24` signals of the origin ASN as a simple line chart.
3. **Exorcism Scroll.** Shown only when something is Cursed or Unprotected. It has two separate blocks: the ROA to create at the correct RIR portal (made by the prefix holder), and Route Origin Validation (ROV) templates for Cisco IOS XR and MikroTik RouterOS v7, each labelled "template, review before applying" with a COPY button.

The screen replaces the current placeholder screen behind the title button (`possessed-placeholder` in `src/ui/screenState.ts`). A deep link `?possessed=AS13335` opens straight to the result. There is no traceroute station and no 3D vault.

The spec builds on the UI kit (`src/ui/`: `AppFlow`, `ScreenState`, `ClayButton`, `createBackdrop`, the Finale's `modeMark` badge, `focusTrap` and `announcer`), the data layer (`src/adapters/`: `classifyTarget`, `getRpkiValidation`, `lookupAsnForIp`, `mapWithConcurrency`, `getSignals`, `resolveTelemetry`) and the patterns of the Floor 1 and Finale specs: a pure controller with no DOM, ports for everything else, DOM in `src/ui/`, and every network call in `src/adapters/`.

Network facts that this spec must keep correct:

1. RPKI states follow RFC 6811: Valid = Sealed, Invalid = Cursed, NotFound = Unprotected, 1:1. An Invalid names its cause: an unauthorized origin ASN or a maxLength violation. When the upstream does not say, the screen says "cause not reported" and never guesses.
2. A ROA is created at the RIR portal by the prefix holder. A router does Route Origin Validation (ROV). No text describes router configuration as creating a ROA.
3. An Invalid announcement is not called a BGP hijack. A hijack is an unauthorized origin or path, and an Invalid can also be a legitimate origin with a missing or wrong ROA. The screen states what the data shows.
4. ASNs display as `AS13335` and are accepted as `13335`, `as13335` or `AS13335`.
5. IODA shows signals. It does not say what caused a change, and this screen computes no outage verdict. The Doctor's correlation rules belong to Floor 2.
6. Router templates use real vendor syntax. Where the exact syntax is not confirmed, the template says so in a comment and does not invent a command.

Decisions taken in the request that created this spec:

1. A DOM screen, not a 3D vault. It replaces the placeholder.
2. Input is a domain, an IPv4 or IPv6 prefix, or an ASN, through the existing normalizers.
3. Three stations (Seal Altar, IODA chart, Exorcism Scroll). No traceroute station.
4. Every value carries its provenance badge. Nothing throws to the player.
5. Only 2 tests are required. Every other test is optional and marked with `*` in the task list.

**Checked while writing this spec (2026-11-23, RIPEstat, web fetch).** `announced-prefixes` for AS13335 is a large, slow answer (about 3.8 s of server time, thousands of prefixes), so the screen cannot validate every prefix. `rir` returns the registry name for a prefix (`APNIC` for `1.1.1.0/24`). `network-info` accepts a prefix and returns its origin ASNs. `dns-chain` returns the addresses of a domain. The ASN-wide coverage number that the storyboard implies is therefore not available. This spec shows coverage of a fixed, disclosed sample (requirement 3.5 and 4.4).

Out of scope: the 3D Inspection Vault, the Lantern Path traceroute station and Globalping, a country input and a country IODA chart (see the open question in `design.md`), any outage verdict, Cloudflare Radar, the social share card and SHARE image, sound, the Autopsy button wiring (the existing `open-possessed` action is reused unchanged), and any language model text.

## Glossary

- **Possessed_Screen**: the DOM screen of this spec, `ScreenId` `possessed`, in `src/ui/possessed/`.
- **Possessed_Controller**: the pure state machine and orchestration of this spec in `src/possessed/`. It has no DOM, no Three.js and no timers other than the injected clock.
- **Inspection_Phase**: one of `idle`, `resolving`, `inspecting`, `done`, `failed`.
- **Possessed_Deps**: the ports of the controller: the inspect port (wrapping the adapters), the clock and the UI port.
- **Target**: the result of `classifyTarget`: `asn`, `ipv4-prefix`, `ipv6-prefix` or `domain`.
- **Origin_Pair**: one announced prefix with one origin ASN (`{ asn, prefix }`). A prefix with several origins (MOAS) gives several Origin_Pairs.
- **Announced_Prefix**: a prefix that RIPEstat `announced-prefixes` (or `network-info`) reports as announced now by the origin.
- **Sample**: the fixed subset of Origin_Pairs that the screen validates, at most `Config_Module.sample.max` (12), chosen by the sampling rule of requirement 3.5.
- **Seal_Row**: one validated Origin_Pair with its state, label, cause, ROAs, badge and `capturedAt`.
- **Seal_State**: `Valid`, `Invalid` or `NotFound`, from the adapter. **Seal_Label**: `Sealed`, `Cursed` or `Unprotected`, from the adapter.
- **Invalid_Cause**: `unauthorized-origin-asn`, `max-length-violation` or `unspecified` (shown as "cause not reported").
- **Unchecked_Row**: an Origin_Pair whose validation failed. It has no state and is excluded from the coverage denominator.
- **Coverage**: the number of Sealed rows divided by the number of Seal_Rows with a state, as a whole percent, together with the counts. It is the coverage of the Sample, never of the whole ASN.
- **Seal_Verdict**: the Doctor's reading of the Sample: `cursed` (at least one Cursed row), `unprotected` (no Cursed row, at least one Unprotected row), `clean` (every checked row Sealed), or `none` (no checked row).
- **Signal_Chart**: the inline SVG line chart of the IODA station: one panel for `bgp` and one for `ping-slash24`.
- **Exorcism_Scroll**: station 3. It has the **ROA_Block** (the ROA to create at the RIR portal) and the **ROV_Block** (the router templates).
- **RIR_Portal**: the member portal of the registry that holds the prefix (APNIC, RIPE NCC, ARIN, LACNIC or AFRINIC), named from the RIPEstat `rir` answer.
- **ROV_Template**: a router configuration text for Cisco IOS XR or MikroTik RouterOS v7, labelled "template, review before applying".
- **Provenance_Badge**: `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST` from the adapter provenance. The UI shows `LIVE_STREAM` as LIVE and `CACHED_SNAPSHOT` as CACHED.
- **Deep_Link**: the query `?possessed=<value>`.
- **Doctor_Line**: a line of The Doctor, shown on the screen and announced through the aria-live region. **Token_Guard**: a line with a missing `{token}` uses its fallback variant, or is not shown when it has none.
- **Config_Module**: `src/possessed/config.ts`, which holds every tuning value of this spec. The numbers in these requirements are its default values.
- **UI_Kit**, **ClayButton**, **Smear**, **Mode_Mark**: as defined in the ui-kit-and-title and finale-gameplay specs.

## Requirements

### Requirement 1: The screen, navigation and failure handling

**User Story:** As a player, I want the "Is your network possessed?" button to open a working inspection screen, so that the game also gives me a real tool.

#### Acceptance Criteria

1. THE App SHALL show the Possessed_Screen for the screen id `possessed`, in place of the placeholder screen, and SHALL remove `PlaceholderScreen` and its text constant.
2. WHEN the player activates IS YOUR NETWORK POSSESSED? on the title, or the existing `open-possessed` action runs from the game, THE App SHALL open the Possessed_Screen through the clay smear, as it opened the placeholder.
3. THE Possessed_Screen SHALL use the clay UI kit look: the loading backdrop, a dark clay panel, the display font for titles and the plain font for numbers, prefixes and ASNs, and `ClayButton` for INSPECT, BACK and COPY.
4. WHEN the player activates BACK, THE App SHALL return to the title through the smear, and SHALL cancel every pending request of the Possessed_Controller.
5. THE Possessed_Controller SHALL run with fake ports in `node`, with no DOM and no WebGL. No Possessed_Controller path SHALL throw to the caller. A rejected port call, a thrown error and a malformed result SHALL become a Doctor_Line and an Inspection_Phase of `failed` for that part.
6. IF one station fails, THEN THE Possessed_Screen SHALL show that station's message and SHALL keep showing the other stations.
7. WHEN the screen is disposed, THE Possessed_Controller SHALL abort pending requests, remove listeners and timers, and no later callback SHALL run.
8. THE Possessed_Screen SHALL show the three stations as keyboard-operable tabs with a visible focus outline and an accessible name for each. WHILE no row is Cursed or Unprotected, THE Scroll tab SHALL be disabled and SHALL show the text that nothing needs exorcising, so that the state never depends on colour alone.
9. THE Possessed_Screen SHALL start no 3D engine, no game floor and no pointer lock.

### Requirement 2: Input and normalizing

**User Story:** As a network engineer, I want to type an ASN, a prefix or a domain in any common spelling, so that I can check my own network.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show a clay input plate labelled "Enter a domain, prefix or ASN" with an INSPECT button. Pressing Enter in the field SHALL do the same as INSPECT.
2. THE Possessed_Controller SHALL classify the trimmed input with `classifyTarget` and SHALL use no other parser.
3. THE Possessed_Controller SHALL accept `13335`, `as13335`, `AS13335` and `As13335` as the same ASN and SHALL display it as `AS13335`.
4. THE Possessed_Controller SHALL display an IPv6 prefix in RFC 5952 form (the `canonical` value of `parseCidr`).
5. IF the input is not recognized, THEN THE Possessed_Screen SHALL show the Doctor_Line for a bad input in an element with `role="alert"`, SHALL make no request, and SHALL keep the typed text.
6. WHEN the input is a bare IP address, THE Possessed_Controller SHALL treat it as a host prefix and SHALL inspect the announced prefix that covers it.
7. IF the input is an address that is not globally routable (`isGloballyRoutable` is false), THEN THE Possessed_Controller SHALL show a Doctor_Line saying that private and special-use addresses are not announced on the internet, and SHALL make no request.
8. THE Possessed_Screen SHALL write user text into the DOM only with `textContent`. THE Possessed_Controller SHALL pass only normalized values (canonical prefixes, integer ASNs, a normalized domain) to the ports.

### Requirement 3: From the input to announced prefixes

**User Story:** As a student, I want the tool to find the prefixes that really are announced, so that the seals I see belong to real routes.

#### Acceptance Criteria

1. WHEN the Target is an ASN, THE Possessed_Controller SHALL request the announced prefixes of that ASN through the inspect port, SHALL keep only prefixes that are announced now, and SHALL form one Origin_Pair per prefix with that ASN.
2. WHEN the Target is a prefix or an address, THE Possessed_Controller SHALL ask for the covering announced prefix and its origin ASNs through the inspect port, and SHALL form one Origin_Pair per origin ASN. IF the input is more specific than the announced prefix, THEN THE screen SHALL show that the input is inside the announced prefix and SHALL validate the announced prefix.
3. WHEN the Target is a domain, THE Possessed_Controller SHALL ask for the addresses of the domain through the inspect port, SHALL take at most `Config_Module.domain.maxAddresses` (4) distinct globally routable addresses in the order returned, SHALL treat each as in criterion 2, and SHALL drop duplicate Origin_Pairs.
4. THE Possessed_Controller SHALL treat a prefix with several origin ASNs (MOAS) as several Origin_Pairs and SHALL show each.
5. THE Possessed_Controller SHALL validate at most `Config_Module.sample.max` (12) Origin_Pairs. WHEN more exist, it SHALL take the Sample in this fixed order: IPv4 and IPv6 each up to half of the maximum (the other family fills the remainder), each family ordered by prefix length ascending then by network address ascending. No `Math.random()` SHALL be used.
6. THE Possessed_Screen SHALL show "Checked {checked} of {announced} announced prefixes" whenever the Sample is smaller than the announced set, and SHALL state that broad prefixes are checked first.
7. THE Possessed_Controller SHALL run the validations with at most `Config_Module.sample.concurrency` (4) calls in flight.
8. IF no announced prefix exists for the Target, THEN THE Possessed_Screen SHALL show the Doctor_Line that nothing is announced for it now, SHALL show no Seal_Row, and SHALL keep the IODA station for an ASN Target.
9. IF an Origin_Pair fails to validate, THEN THE Possessed_Controller SHALL mark it an Unchecked_Row with a short reason and SHALL continue with the others.

### Requirement 4: Station 1, the RPKI Seal Altar

**User Story:** As a network engineer, I want each announced prefix shown with its RPKI state and the reason, so that I can see what to fix.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show, for each Seal_Row, the prefix, the origin ASN as `AS13335`, the Seal_Label, the Seal_State name (Valid, Invalid, NotFound) and the Provenance_Badge.
2. THE Possessed_Controller SHALL take the Seal_State and Seal_Label from the adapter result and SHALL derive no state itself.
3. WHERE a Seal_Row is Cursed, THE Possessed_Screen SHALL name the cause: "unauthorized origin ASN" or "maxLength violation". IF the cause is `unspecified`, THEN THE screen SHALL show "cause not reported" and SHALL not guess.
4. WHERE the cause is an unauthorized origin ASN, THE Possessed_Screen SHALL show the origin ASN of the validating ROA and the announcing ASN. WHERE the cause is a maxLength violation, THE Possessed_Screen SHALL show the ROA maxLength and the announced prefix length. These values SHALL come from `validating_roas` and the prefix.
5. THE Possessed_Screen SHALL show the Coverage as "{sealed} of {checked} checked prefixes are Sealed ({percent}%)", with the Unchecked_Row count when it is not 0, and SHALL show no ASN-wide coverage claim.
6. THE Possessed_Controller SHALL compute the Seal_Verdict by this priority: `cursed`, then `unprotected`, then `clean`, and `none` when no row has a state.
7. THE Possessed_Screen SHALL show the Doctor_Line of the Seal_Verdict (requirement 9).
8. THE Possessed_Screen SHALL show every state also as text and an icon, never as colour alone: gold for Sealed, red cracked for Cursed, bare stone for Unprotected.
9. THE Possessed_Screen SHALL show no row before it has a result, and SHALL show a loading state that is announced through the aria-live region while rows arrive.

### Requirement 5: Station 2, the IODA chart

**User Story:** As a student, I want to see a week of BGP and probing signals of the network, so that I can see what normal and abnormal look like.

#### Acceptance Criteria

1. THE Possessed_Controller SHALL chart the signals of the origin ASN: the ASN of an ASN Target, otherwise the lowest origin ASN of the Origin_Pairs. THE screen SHALL show which ASN is charted.
2. THE Possessed_Controller SHALL request the `bgp` and `ping-slash24` series through the IODA adapter for the last 7 days ending now (rounded down to 5 minutes), with `maxPoints` equal to `Config_Module.chart.maxPoints` (168), and SHALL request both with the same window.
3. THE Possessed_Screen SHALL draw each series as an inline SVG polyline in its own panel, with the time axis in UTC and the value range labelled.
4. THE Signal_Chart SHALL keep every `null` as a gap: the line breaks at a `null` and no value is interpolated, smoothed or filled.
5. THE Signal_Chart SHALL scale each panel from 0 to the maximum of its own series and SHALL show the minimum, the maximum, the latest value and the point count of each series as text.
6. THE Possessed_Screen SHALL draw no threshold line, show no verdict and call no change an outage. It SHALL show the sentence that IODA shows signals and does not say what caused a change.
7. IF IODA returns no series, or only `null` values, for the ASN, THEN THE Possessed_Screen SHALL show that IODA has no series for that ASN in this window, and SHALL draw no line. A failure of one signal SHALL not hide the other.
8. THE Possessed_Screen SHALL show the Provenance_Badge and, for cached data, the `capturedAt` of each signal.
9. THE chart station SHALL not wait for the Seal Altar: it SHALL start as soon as the origin ASN is known and SHALL render when its data arrives.

### Requirement 6: Station 3, the Exorcism Scroll

**User Story:** As a network operator, I want to know exactly what to create at my RIR and what to configure on my routers, so that I can fix what the Doctor found.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL enable the Exorcism_Scroll only when at least one Seal_Row is Cursed or Unprotected.
2. THE Exorcism_Scroll SHALL show two separate blocks with their own headings: the ROA_Block and the ROV_Block.
3. THE ROA_Block SHALL state that a ROA is created at the RIR portal by the prefix holder, and that a router cannot create one.
4. FOR each Unprotected Seal_Row, THE ROA_Block SHALL show the ROA to create: the prefix, the origin ASN as `AS13335`, and the maxLength, which defaults to the length of the announced prefix. IT SHALL say in plain words that a longer maxLength lets the origin announce more-specific prefixes under the same ROA.
5. FOR each Cursed Seal_Row, THE ROA_Block SHALL show what the cause allows and SHALL not decide for the user: for an unauthorized origin ASN, "if AS{n} may announce this prefix, the holder adds a ROA for AS{n}, and if not, the announcement should be stopped"; for a maxLength violation, "if the longer prefix is intended, the holder raises maxLength or adds a ROA for it, and if not, the longer announcement should be stopped"; for an unspecified cause, only that the registry data should be checked.
6. THE ROA_Block SHALL show the RIR_Portal of each listed prefix: the registry name from the adapter `rir` answer and the member portal of that registry. IF the registry name is not one of the five known names, THEN THE ROA_Block SHALL show the name as returned and no portal. IF no registry is returned, THEN THE ROA_Block SHALL say so.
7. THE ROA_Block SHALL list at most `Config_Module.scroll.maxRoaItems` (5) prefixes and SHALL show "and {n} more" for the rest.
8. THE ROV_Block SHALL state that Route Origin Validation is done by a router that rejects Invalid routes, that it protects the router's network from other networks' Invalid routes, and that it is not how a ROA is created.
9. THE ROV_Block SHALL show one ROV_Template for Cisco IOS XR (an RPKI cache server under `router bgp` and a route policy that drops `validation-state is invalid`) and one for MikroTik RouterOS v7 (the `/routing/rpki` entry and a routing filter on `rpki invalid`).
10. EACH ROV_Template SHALL be labelled "template, review before applying", SHALL use placeholders for the values the tool cannot know (the RPKI cache address, the user's own ASN, the neighbor), and SHALL have a COPY button.
11. WHERE the exact syntax of a template line is not confirmed against the vendor documentation, THE template SHALL carry a comment line that says so and SHALL not invent a command.
12. THE Exorcism_Scroll SHALL interpolate only normalized values (canonical prefixes, integer ASNs, registry names from the known list) and SHALL never put the raw input text into a template.
13. WHEN the player activates COPY, THE Possessed_Screen SHALL copy the template text through the Clipboard API, SHALL announce "Copied" through the aria-live region and show it as text, and SHALL, when copying fails, announce that copying failed and keep the text selectable. COPY SHALL not throw.
14. THE Exorcism_Scroll SHALL show the Provenance_Badge on the values it takes from telemetry (the prefix, origin and registry), and SHALL show no badge on the static template text.
15. THE Exorcism_Scroll SHALL describe no router configuration as "creating a ROA" and SHALL not call an Invalid announcement a BGP hijack.

### Requirement 7: Deep link and share link

**User Story:** As a user, I want a link that opens the result directly, so that I can share a check.

#### Acceptance Criteria

1. WHEN the page loads with `?possessed=<value>`, THE App SHALL open the Possessed_Screen directly (without the title), SHALL fill the input with the value and SHALL start the inspection.
2. WHEN the page loads with `?possessed=`, THE App SHALL skip the boot reveal and the "Click to enter" screen, as it does for `?tour=1`, and SHALL show the plain loading screen while the assets load.
3. THE App SHALL parse the query with `URLSearchParams` and SHALL never throw on a malformed query.
4. IF the value is not recognized, THEN THE Possessed_Screen SHALL open with the value in the input and the inline message of requirement 2.5.
5. WHEN BACK is activated on a screen opened by a Deep_Link, THE App SHALL go to the title.
6. THE result SHALL show the share link `<origin><path>?possessed=<value>` with a COPY button, where the value is the canonical form: `AS13335` for an ASN, the canonical prefix (URL-encoded) for a prefix, the normalized domain for a domain.
7. WHEN `?tour=1` and `?possessed=` are both present, THE App SHALL keep the Judge Tour flag and SHALL open the Possessed_Screen.

### Requirement 8: Provenance and fallback

**User Story:** As a network engineer, I want to know whether each number is live, cached or historical, so that I can trust it.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show a Provenance_Badge on every telemetry value group: the Seal_Rows, the Coverage, the charted signals, the resolved addresses of a domain and the registry of each listed prefix.
2. THE Coverage badge SHALL be the weakest badge of its rows (LIVE_STREAM, then CACHED_SNAPSHOT, then HISTORICAL_GHOST) and its `capturedAt` SHALL be the oldest of its rows.
3. THE Possessed_Screen SHALL show the `capturedAt` and the source for CACHED and HISTORICAL_GHOST values.
4. THE inspect port SHALL reach every upstream call through `resolveTelemetry`, so that the order is fresh cache, live, stale cache or bundled snapshot, then unavailable, with the badge the adapter reports.
5. IF the announced prefixes of an ASN are unavailable and a bundled `ripestat-rpki-<ASN>` snapshot exists for that ASN, THEN THE Possessed_Controller SHALL show that snapshot's single prefix with its CACHED badge and a notice that only the saved check is shown.
6. IF no data exists for a part, THEN THE Possessed_Screen SHALL show "no data" for that part and a Doctor_Line, and SHALL never show an invented, hand-written or smoothed value.
7. WHEN a result arrives after the player started a new inspection or left the screen, THE Possessed_Controller SHALL ignore it.
8. WHEN a part has failed, THE Possessed_Screen SHALL offer a Try again button that repeats only that part.

### Requirement 9: The Doctor's lines

**User Story:** As a student, I want each Doctor line to carry the real reason in plain words, so that every result teaches one idea.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show these Doctor_Lines: the loading line ("Let me look inside."), one verdict line per Seal_Verdict, one cause line per Invalid_Cause, the bad-input line, the nothing-announced line and the failure line.
2. THE `clean` line SHALL say that every route the Doctor checked carries its seal, not that every route of the network does, because the Sample may be smaller than the announced set.
3. THE `unprotected` line SHALL fill the percent of checked rows that are Unprotected. THE `cursed` line SHALL fill the first Cursed prefix.
4. THE cause lines SHALL state only the values of the ROA and the announcement (requirement 4.4) and, for `unspecified`, that the cause is not reported.
5. THE Doctor_Lines SHALL live in typed constants in `src/possessed/strings.ts`, with no sentence-like literal in the controller.
6. THE Possessed_Screen SHALL apply the Token_Guard to every Doctor_Line.
7. WHERE a line names several origin ASNs, THE Possessed_Screen SHALL write each as `AS<number>` and join them with "and".
8. THE Doctor_Lines SHALL be deterministic. No language model SHALL be used.

### Requirement 10: Accessibility, performance and boundaries

**User Story:** As any user, I want the screen to be readable and fast, so that I can use it on any laptop.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL be operable by keyboard only, SHALL move focus to the first useful element when it opens, and SHALL return focus sensibly on BACK.
2. THE Possessed_Screen SHALL announce progress and results through one aria-live region.
3. THE Possessed_Screen SHALL show no motion beyond a loading indicator. WHILE `prefers-reduced-motion: reduce` is set, THE loading indicator SHALL be static.
4. THE Possessed_Screen SHALL render at most `Config_Module.sample.max` Seal_Rows and SHALL redraw the chart only when its data changes.
5. THE `src/possessed/` and `src/ui/possessed/` code SHALL contain no `fetch(`, no `new WebSocket(`, no `XMLHttpRequest`, no `Math.random()` and no `any`. The boundaries test SHALL scan `src/possessed/**` as it scans `src/floors/**` and `src/ui/**`.
6. THE Possessed_Screen SHALL show the Doctor text with at least 20 px type and SHALL not use the display font for telemetry values.

### Requirement 11: Data layer additions

**User Story:** As a maintainer, I want the new upstream calls to follow the data-layer rules, so that the badges and fallbacks stay honest.

#### Acceptance Criteria

1. THE project SHALL add one adapter for RIPEstat `announced-prefixes`, one for `rir`, one for `dns-chain`, and a prefix variant of the `network-info` lookup, each through `resolveTelemetry` with its own adapter id, a timeout from `TIMEOUTS.RIPESTAT`, a parser that rejects a payload for a different resource than requested, and no `Math.random()`.
2. THE project SHALL capture one real fixture for each new call with `scripts/capture-fixtures.mjs` (`source`, `capturedAt`, `httpStatus`, `raw`), and SHALL never edit a fixture by hand.
3. THE project SHALL export the new adapters and the IODA adapter from `src/adapters/index.ts`.
4. THE new adapters SHALL be reviewed by `network-accuracy-reviewer` and every FAIL fixed.
5. THE adapters SHALL decide no RPKI state and no verdict. `getRpkiValidation` stays the only producer of `RpkiState`.

### Requirement 12: Tests

**User Story:** As a maintainer, I want only the most valuable tests required, so that the mode ships on time.

#### Acceptance Criteria

1. THE project SHALL include a required test of the seal summary: for generated lists of Seal_Rows, the Seal_Label always equals the 1:1 mapping of the Seal_State, the Coverage counts and percent are exact and exclude Unchecked_Rows, the Seal_Verdict follows the priority `cursed`, `unprotected`, `clean`, `none`, and a Cursed row always has a cause text (with "cause not reported" for `unspecified`).
2. THE project SHALL include a required test of the Exorcism Scroll builder: it is empty when every row is Sealed or unchecked; it lists each Unprotected row with the prefix, the origin as `AS<number>` and a default maxLength equal to the prefix length; it never uses the raw input text; the RIR portal is named from the registry and unknown names have no portal; the ROV templates carry the label "template, review before applying" and the vendor keywords; and no generated text says that a router creates a ROA or calls an Invalid a hijack.
3. Every other test SHALL be optional and marked with `*` in the task list.
4. No test SHALL use `Math.random()` for telemetry. A test case built from made-up rows SHALL be labelled "constructed" in its name.
