# Requirements Document

## Introduction

This spec builds "IS YOUR NETWORK POSSESSED?", the real network health tool of FRANKENET, from section 10 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. It supersedes `.kiro/specs/possessed-utility-mode/` (kept, marked superseded). The player types a domain, a prefix or an ASN. The Doctor inspects it and shows four stations on one DOM screen: the RPKI Seal Altar, the IODA chart, the Lantern Path (a live traceroute from a region the player picks) and the Exorcism Scroll.

The spec reuses what the superseded spec already designed or built: the DOM screen in the clay UI kit style, the pure controller with ports and no DOM, the screen id `possessed` that replaces the placeholder screen, and the `?possessed=` deep-link plumbing in `screenState.ts` and `bootPlan.ts`. It adds: the Lantern Path, domain resolution through DNS over HTTPS, a 20-prefix cap, and a leaner scope (see "Out of scope").

How the input becomes prefixes (corrected 2026-12-01, see `docs/AGENT_CATCHES.md`): only an ASN lists announced prefixes. An ASN is used as given and its announced prefixes come from RIPEstat `announced-prefixes`, at most the first 20 are validated. A typed prefix is validated exactly as typed, once per origin ASN that announces it, with the origins from RIPEstat `prefix-overview`. A bare IP is validated as its covering announced prefix (RIPEstat `network-info`) with that prefix's origin ASN(s). A domain is resolved to addresses through DoH, and each address follows the bare-IP rule. A prefix, bare IP or domain never expands into the origin ASN's other prefixes (the earlier text did, and a check of the RIPE test beacon 93.175.147.0/24 showed 18 Sealed rows of AS12654's other prefixes while the typed prefix itself was never checked).

**Checked while writing this spec.** The Cloudflare DNS JSON documentation (`cloudflare-dns.com/dns-query` with `Accept: application/dns-json`) describes the request and response format but says nothing about CORS. The Google DoH JSON page returned no CORS text either. The RIPEstat `announced-prefixes` documentation page timed out. A CORS-friendly resolver and the `announced-prefixes` response shape are therefore not yet verified, and requirement 3 makes that verification a condition of the build. The superseded spec recorded on 2026-11-23 that `announced-prefixes` for AS13335 is a large answer (thousands of prefixes, about 3.8 s of server time), which is why the cap exists.

Network facts that this spec keeps correct:

1. RPKI states follow RFC 6811: Valid = Sealed, Invalid = Cursed, NotFound = Unprotected, 1:1. An Invalid names its cause (unauthorized origin ASN or maxLength violation) or says "cause not reported, check the ROA at your RIR".
2. A ROA is created at the RIR portal by the prefix holder. A router does Route Origin Validation (ROV). No text describes router configuration as creating a ROA.
3. ASNs display as `AS13335` and are accepted as `13335`, `as13335` or `AS13335`.
4. IODA shows signals. This screen computes no outage verdict and names no cause.
5. Every telemetry value carries a provenance badge. Nothing is invented or hand written.

Out of scope: the 3D Inspection Vault, Cloudflare Radar, an IODA verdict, a country input, the social share image, sound, any language model text, a Share link block beyond the deep link itself.

## Glossary

- **Possessed_Screen**: the DOM screen of this spec, `ScreenId` `possessed`, in `src/ui/possessed/`.
- **Possessed_Controller**: the pure state machine of this spec in `src/possessed/`. It has no DOM and reaches the network only through ports.
- **Possessed_Ports**: the injected ports of the controller: DoH resolve, origin lookup, announced prefixes, RPKI validate, RIR lookup, IODA signals, traceroute, clock.
- **Target**: the result of `classifyTarget`: `asn`, `ipv4-prefix`, `ipv6-prefix` or `domain`. A bare IP address is an `ipv4-prefix` or `ipv6-prefix` host route.
- **Route_Path**: the input-handling path chosen from the Target: `asn-direct` (ASN, the only path that lists announced prefixes), `prefix-validate` (typed prefix: validate that prefix once per origin ASN from `prefix-overview`), `ip-covering` (bare IP: validate its covering announced prefix from `network-info`) or `domain-resolve` (domain: DoH, then each address follows `ip-covering`).
- **DoH_Resolver**: a DNS over HTTPS JSON endpoint called from the browser, used to resolve a domain to A and AAAA addresses.
- **Origin_ASN**: the ASN that announces the Target's prefix, or the ASN given. When a Target maps to several origin ASNs, every origin ASN is listed and validated, and the lowest number is the one the IODA chart is drawn for.
- **Announced_Set**: for an ASN input only, the prefixes RIPEstat `announced-prefixes` reports for the Origin_ASN, in the order returned.
- **Seal_Row**: one validated (origin ASN, prefix) pair, with state, label, cause, badge and `capturedAt`. For an ASN input these are the first 20 of the Announced_Set. For any other input they are the typed prefix, or the covering prefix of the bare IP or of each resolved address, once per origin ASN.
- **Seal_State**: `Valid`, `Invalid` or `NotFound`, from the adapter. **Seal_Label**: `Sealed`, `Cursed` or `Unprotected`, from the mapping.
- **Unchecked_Row**: a prefix whose validation failed. It has no state and is left out of the Coverage denominator.
- **Coverage**: Sealed rows divided by Seal_Rows with a state, as a whole percent with the counts. It covers the shown prefixes only.
- **Seal_Verdict**: `cursed` (at least one Cursed row), `unprotected` (no Cursed row, at least one Unprotected row), `clean` (every checked row Sealed) or `none` (no checked row).
- **Lantern_Path**: station 3, a Globalping traceroute from one probe region.
- **Lantern_Address**: the first usable host address of the first prefix of the Announced_Set, used as the traceroute target for an ASN or prefix Target. It is a probe of one address, not of the prefix.
- **Probe_Region**: a country code chosen in the region picker. The default is `SG`.
- **IODA_Chart**: the inline SVG chart of the 7-day `bgp` and `ping-slash24` series of the Origin_ASN.
- **Exorcism_Scroll**: station 4, with the **ROA_Block** and the **ROV_Block**.
- **ROV_Template**: a router configuration text for Cisco IOS XR or MikroTik RouterOS v7.
- **Provenance_Badge**: `LIVE_STREAM`, `CACHED_SNAPSHOT` or `HISTORICAL_GHOST`.
- **Deep_Link**: the query `?possessed=<value>`.
- **Doctor_Line**: a line of The Doctor, shown on screen and announced through one aria-live region.

## Requirements

### Requirement 1: Screen, navigation and failure handling

**User Story:** As a player, I want the "IS YOUR NETWORK POSSESSED?" button to open a working inspection screen, so that the game also gives me a real tool.

#### Acceptance Criteria

1. THE App SHALL show the Possessed_Screen for the screen id `possessed`. The placeholder screen, its text constant and its test no longer exist.
2. WHEN the player activates IS YOUR NETWORK POSSESSED? on the title, or the existing `open-possessed` action runs from the game, THE App SHALL open the Possessed_Screen through the clay smear.
3. THE Possessed_Screen SHALL use the existing clay UI kit: `ClayButton` for INSPECT, BACK and COPY, the display font for titles only, and a plain font for prefixes, ASNs and numbers.
4. WHEN the player activates BACK, THE App SHALL return to the title through the smear and THE Possessed_Controller SHALL abort every pending request.
5. THE Possessed_Controller SHALL run with fake ports in `node` and SHALL never throw to the caller. A rejected port call or malformed result SHALL become a message for that station only.
6. IF one station fails, THEN THE Possessed_Screen SHALL show that station's message with a Try again button that repeats only that station, and SHALL keep showing the other stations.
7. WHEN a result arrives after the player started a new inspection or left the screen, THE Possessed_Controller SHALL ignore the result.
8. THE Possessed_Screen SHALL show the four stations as keyboard-operable tabs with a visible focus outline and an accessible name.
9. THE Possessed_Screen SHALL write user text into the DOM only with `textContent`.

### Requirement 2: Input and routing

**User Story:** As a network engineer, I want to type a domain, a prefix or an ASN in any common spelling, so that I can check my own network.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show an input plate labelled "Enter a domain, prefix or ASN" and an INSPECT button, and pressing Enter in the field SHALL do the same as INSPECT.
2. THE Possessed_Controller SHALL classify the trimmed input with `classifyTarget` and SHALL use no other parser.
3. THE Possessed_Controller SHALL select the Route_Path `asn-direct` for an ASN Target, `prefix-origin` for a prefix or bare IP Target, and `domain-resolve` for a domain Target.
4. THE Possessed_Controller SHALL treat `13335`, `as13335`, `AS13335` and `As13335` as the same ASN and SHALL display it as `AS13335`.
5. THE Possessed_Controller SHALL display an IPv6 prefix in its canonical form from `parseCidr`.
6. IF the input is not recognized, THEN THE Possessed_Screen SHALL show a bad-input message with `role="alert"`, SHALL make no request and SHALL keep the typed text.
7. IF the input is an address that is not globally routable, THEN THE Possessed_Controller SHALL show a message that private and special-use addresses are not announced on the internet, and SHALL make no request.
8. THE Possessed_Controller SHALL pass only normalized values (canonical prefixes, integer ASNs, a normalized domain) to the Possessed_Ports.

### Requirement 3: Resolution and announced prefixes

**User Story:** As a student, I want the tool to find the prefixes that are announced for my network, so that the seals I see belong to real routes.

#### Acceptance Criteria

1. WHEN the Route_Path is `domain-resolve`, THE Possessed_Controller SHALL resolve A and AAAA records through the DoH_Resolver port, SHALL keep only globally routable addresses, and SHALL look up the origin ASN(s) and covering announced prefix of each address (the bare-IP rule of criterion 13). It SHALL NOT request the announced prefixes of those origin ASNs.
2. THE DoH_Resolver SHALL be an endpoint whose recorded response carries an `Access-Control-Allow-Origin` header that permits a browser call from the app origin. THE project SHALL record the endpoint, the date and that header in `docs/AGENT_CATCHES.md` before the adapter is written.
3. IF no verified CORS-friendly DoH_Resolver is found, THEN THE project SHALL stop and ask the maintainer instead of routing resolution through an unreviewed proxy.
4. THE project SHALL verify the RIPEstat `announced-prefixes` response shape and the `rir` response shape on real answers, and SHALL record both in `docs/AGENT_CATCHES.md` before the adapters are written.
5. WHEN the Route_Path is `asn-direct`, THE Possessed_Controller SHALL request the Announced_Set of the ASN and SHALL validate the first 20 prefixes in the order returned. No other Route_Path SHALL request an Announced_Set.
6. WHEN the Route_Path is `asn-direct` and the Announced_Set holds more than 20 prefixes, THE Possessed_Screen SHALL show "showing 20 of N" with N equal to the size of the Announced_Set. No other Route_Path SHALL show that text.
7. WHEN the Announced_Set holds 20 or fewer prefixes, THE Possessed_Screen SHALL show every prefix without the "showing" text.
8. WHEN several origin ASNs are found, THE Possessed_Screen SHALL list each as `AS<number>`, SHALL validate the target once per origin ASN, and SHALL draw the IODA chart for the lowest.
9. IF no origin ASN is found for a prefix, bare IP or domain, or the Announced_Set of an ASN is empty, THEN THE Possessed_Screen SHALL say that nothing is announced (or no origin was found) for the Target now and SHALL show no Seal_Row.
10. THE Possessed_Controller SHALL validate at most 4 prefixes at the same time and SHALL use no `Math.random()`.
11. IF a (origin ASN, prefix) pair fails to validate, THEN THE Possessed_Controller SHALL mark it an Unchecked_Row carrying the short reason and the adapter's own error text, SHALL continue with the others, and THE Possessed_Screen SHALL show that row as "check failed: {reason}" and SHALL keep the count of Unchecked_Rows next to the Coverage line. A failed validation SHALL never be dropped silently.
12. WHEN the Route_Path is `prefix-validate` or `ip-covering` and the origin came from a covering announced prefix that differs from the typed prefix or IP, THE Possessed_Screen SHALL show "origin of covering prefix {X}" next to the origin, with X the covering prefix in canonical form and with its Provenance_Badge. WHEN the covering prefix equals the typed prefix, or none is reported, THE Possessed_Screen SHALL show no such text. The lookups SHALL go through the origin ports, with no fetch outside `src/adapters/`.
13. WHEN the Route_Path is `prefix-validate`, THE Possessed_Controller SHALL request the origin ASNs of the typed prefix through the `prefixOrigins` port (RIPEstat `prefix-overview`, which lists every origin ASN the route collectors see) and SHALL validate exactly the typed prefix, once per origin ASN. WHEN the Route_Path is `ip-covering`, THE Possessed_Controller SHALL request the covering announced prefix and its origin ASN(s) through the `originOf` port (RIPEstat `network-info`) and SHALL validate that covering prefix once per origin ASN. Example: `93.175.147.0/24` (the RIPE NCC RPKI test beacon) validates only `93.175.147.0/24` for AS12654 and is Cursed, cause unauthorized origin ASN, with the ROA naming AS196615.

### Requirement 4: Station 1, the RPKI Seal Altar

**User Story:** As a network engineer, I want each announced prefix shown with its RPKI state and the reason, so that I can see what to fix.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show, for each Seal_Row, the prefix, the origin ASN as `AS13335`, the Seal_Label, the Seal_State name and the Provenance_Badge.
2. THE Possessed_Controller SHALL map Valid to Sealed, Invalid to Cursed and NotFound to Unprotected, and SHALL take the Seal_State from the RPKI validation adapter without deriving it.
3. WHERE a Seal_Row is Cursed, THE Possessed_Screen SHALL name the cause as "unauthorized origin ASN" or "maxLength violation", and SHALL show exactly "cause not reported, check the ROA at your RIR" when the adapter does not say, and the Exorcism_Scroll SHALL show the same sentence for that prefix.
4. THE Possessed_Screen SHALL show the Coverage as "{sealed} of {checked} checked prefixes are Sealed ({percent}%)" and the count of Unchecked_Rows when it is not 0.
5. THE Possessed_Screen SHALL show every state as text and an icon in addition to colour: gold for Sealed, red cracked for Cursed, bare stone for Unprotected.
6. THE Possessed_Controller SHALL compute the Seal_Verdict by the priority `cursed`, `unprotected`, `clean`, `none`.
7. THE Possessed_Screen SHALL show the Doctor_Line of the Seal_Verdict (requirement 9).

### Requirement 5: Station 2, the IODA chart

**User Story:** As a student, I want to see a week of BGP and probing signals for the network, so that I can see what normal and abnormal look like.

#### Acceptance Criteria

1. WHEN the Origin_ASN is known, THE Possessed_Controller SHALL request the `bgp` and `ping-slash24` series of the Origin_ASN for the last 7 days with one shared window, without waiting for the Seal Altar.
2. THE IODA_Chart SHALL draw each series as an inline SVG polyline in its own panel with a UTC time axis.
3. THE IODA_Chart SHALL break the line at every `null` and SHALL not interpolate, smooth or fill a missing point.
4. THE IODA_Chart SHALL show the minimum, maximum, latest value and point count of each series as text.
5. THE IODA_Chart SHALL show no threshold line and no verdict, and THE Possessed_Screen SHALL state that IODA shows signals and does not say what caused a change.
6. IF IODA returns no series, only `null` values, or an error for a signal, THEN THE Possessed_Screen SHALL show "IODA unavailable" for that signal with the reason, SHALL draw no line for it and SHALL keep the other signal.
7. THE Possessed_Screen SHALL show the Provenance_Badge of each signal and, for cached data, its `capturedAt`.

### Requirement 6: Station 3, the Lantern Path

**User Story:** As a network engineer, I want a live traceroute from a region I pick, so that I can see the path real packets take.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show a region picker whose default Probe_Region is `SG`.
2. WHEN the Target is a domain or a bare IP address, THE Possessed_Controller SHALL request a Globalping traceroute to that domain or address from the selected Probe_Region through the existing Globalping adapter.
3. WHEN the player selects another Probe_Region, THE Possessed_Controller SHALL abort the pending traceroute and request a new one for that region.
4. WHEN the Target is a typed prefix that is not a host route, THE Possessed_Controller SHALL derive the Lantern_Address from that prefix itself, without waiting for any origin lookup, and request a Globalping traceroute to it. WHEN the Target is an ASN, THE Possessed_Controller SHALL wait for the Announced_Set, SHALL take the first prefix of the Announced_Set in the order returned (the first of the prefixes submitted for validation, whatever its Seal_State or whether it is an Unchecked_Row), SHALL derive its Lantern_Address, and SHALL request a Globalping traceroute to that address from the selected Probe_Region.
5. THE Lantern_Address of a prefix SHALL be its first usable host address: for IPv4 the network address plus 1, except that a /31 or /32 uses the network address; for IPv6 the network address plus 1, except that a /128 uses the network address. IF the Lantern_Address is not globally routable, THEN THE Possessed_Screen SHALL say that no traceable address was found for the prefix and SHALL make no traceroute request.
6. WHEN the Lantern_Path traces a Lantern_Address, THE Possessed_Screen SHALL label it "probe of {address}, the first usable address of {prefix}" and SHALL state that one address was probed and the result makes no claim about the rest of the prefix.
7. IF the Announced_Set is empty or could not be fetched, THEN THE Possessed_Screen SHALL say that no prefix is available to trace and SHALL make no traceroute request.
8. THE Possessed_Screen SHALL list each hop with its index, address, round-trip time and ASN when the adapter provides them, and SHALL show `*` for a hop that did not answer.
9. THE Possessed_Screen SHALL show the Provenance_Badge, the probe region and the `capturedAt` of the traceroute.
10. IF the traceroute is unavailable, THEN THE Possessed_Screen SHALL show the adapter's fallback result with its badge, or "no data" when none exists, and SHALL show no invented hop.

### Requirement 7: Station 4, the Exorcism Scroll

**User Story:** As a network operator, I want to know what to create at my RIR and what to configure on my routers, so that I can fix what the Doctor found.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL enable the Exorcism_Scroll only when at least one Seal_Row is Cursed or Unprotected, and WHILE it is disabled SHALL show text that nothing needs exorcising.
2. THE Exorcism_Scroll SHALL show the ROA_Block and the ROV_Block as two separate blocks with their own headings.
3. THE ROA_Block SHALL state that a ROA is created at the RIR portal by the prefix holder.
4. FOR each listed Unprotected prefix, THE ROA_Block SHALL show the prefix, the origin ASN as `AS13335` and a maxLength that defaults to the announced prefix length.
5. FOR each listed Cursed prefix, THE ROA_Block SHALL show what the cause allows and SHALL leave the decision to the user: for an unauthorized origin ASN, that the holder adds a ROA for that ASN if it may announce the prefix, otherwise the announcement should be stopped; for a maxLength violation, that the holder raises maxLength or adds a ROA if the longer prefix is intended, otherwise the longer announcement should be stopped.
6. THE ROA_Block SHALL show the RIR name from the RIPEstat `rir` lookup of each listed prefix, and SHALL show the portal name only for APNIC ("MyAPNIC"), RIPE NCC ("RPKI Dashboard in the RIPE NCC LIR Portal"), ARIN ("ARIN Online"), LACNIC ("MiLACNIC") and AFRINIC ("MyAFRINIC").
7. IF the `rir` lookup returns no registry or an unknown name, THEN THE ROA_Block SHALL show the name as returned, or say that no registry was returned, and SHALL show no portal.
8. THE ROV_Block SHALL state that Route Origin Validation is done by a router that rejects Invalid routes and that it is not how a ROA is created.
9. THE ROV_Block SHALL show one ROV_Template for Cisco IOS XR and one for MikroTik RouterOS v7, each labelled "template, review before applying", each with a COPY button. The templates use documentation-only values: ASN 64500 (RFC 5398) and the addresses 192.0.2.10 and 203.0.113.1 (RFC 5737), and a comment says so and that the user replaces them.
10. THE MikroTik template SHALL follow the official MikroTik RPKI manual (`/routing/rpki`, `/routing/filter/rule` with `rpki-verify` and `if (rpki invalid) { reject } else { accept }`, `/routing/bgp/connection` with `input.filter`), and SHALL comment that the filter chain rejects by default so the final accept is required, that routes are "unverified" while no validator session is synced, that port 3323 is common while the RouterOS default is 323, that PEER-NAME is replaced with the user's BGP connection name, and that `refresh-interval=20` is the MikroTik manual's example and the validator may advertise its own intervals. THE Cisco template SHALL be one `router bgp` block (rpki server, then neighbor, address family and route-policy attachment, with the route-policy defined before it), SHALL comment that whether origin validation needs enabling under the address family depends on the IOS XR release and the user checks the release documentation, and SHALL comment that remote-as is added if the neighbor does not exist yet.
11a. WHEN the registry is APNIC, THE ROA_Block SHALL also show: "In some economies (for example JPNIC, KRNIC, TWNIC) ROAs are made through the national registry."
11b. THE ROA_Block SHALL show the provenance badge of its Seal_Row next to each Cursed and Unprotected item, in addition to the badge of the registry lookup.
11. THE Exorcism_Scroll SHALL interpolate only canonical prefixes, integer ASNs and registry names, and SHALL never put raw input text into a template.
12. WHEN the player activates COPY, THE Possessed_Screen SHALL copy the template through the Clipboard API and announce "Copied", and WHEN copying fails SHALL announce that it failed and keep the text selectable.
13. THE Exorcism_Scroll SHALL show the share link `<origin><path>?possessed=<canonical value>` with a COPY button.

### Requirement 8: Deep link

**User Story:** As a user, I want a link that opens the result directly, so that I can share a check.

#### Acceptance Criteria

1. WHEN the page loads with `?possessed=<value>`, THE App SHALL open the Possessed_Screen without the title, fill the input with the value and start the inspection.
2. WHEN the page loads with `?possessed=`, THE App SHALL skip the boot reveal and the "Click to enter" screen as it does for `?tour=1`.
3. THE App SHALL parse the query with `URLSearchParams` and SHALL never throw on a malformed query.
4. IF the value is not recognized, THEN THE Possessed_Screen SHALL open with the value in the input and the bad-input message.
5. WHEN BACK is activated on a screen opened by a Deep_Link, THE App SHALL go to the title.
6. WHEN `?tour=1` and `?possessed=` are both present, THE App SHALL keep the Judge Tour flag and open the Possessed_Screen.

### Requirement 9: The Doctor's lines

**User Story:** As a student, I want each Doctor line to carry the real reason in plain words, so that every result teaches one idea.

#### Acceptance Criteria

1. WHEN the Seal_Verdict is `clean`, THE Possessed_Screen SHALL show: "Clean. Every route carries its seal. Whoever runs {asn} knows what they're doing."
2. WHEN the Seal_Verdict is `unprotected`, THE Possessed_Screen SHALL show: "{pct} percent of your routes carry no seal. Anyone could claim them, and many routers would believe it. Here is your scroll."
3. WHEN the Seal_Verdict is `cursed`, THE Possessed_Screen SHALL show one line chosen by the cause of the first Cursed row (the first Cursed prefix in row order):
   - `unauthorized-origin-asn`: "Cursed. {prefix} is announced by {asn}, but its ROA names a different origin. Either the ROA is out of date, or someone else is announcing your space. Check it now."
   - `max-length-violation`: "Cursed. {prefix} is more specific than its ROA allows (max length /{maxLength}). Raise the ROA max length or stop announcing the more specific route."
   - `unspecified` (or no cause): "Cursed. {prefix} is announced in a way its ROA does not allow; the cause was not reported. Check the ROA at your RIR."
4. THE Possessed_Controller SHALL fill `{asn}` with the announcing ASN of that row (or, for the clean line, the Origin_ASN) as `AS<number>`, `{pct}` with the whole percent of checked rows that are Unprotected, `{prefix}` with the first Cursed prefix, and `{maxLength}` with the largest `maxLength` among the ROAs of that same row (`SealRow.roas`) whose origin is the announcing ASN. IF the row has no such ROA, THEN the max-length-violation line SHALL not be shown and no number SHALL be invented.
5. WHEN the Announced_Set is larger than 20, THE Possessed_Screen SHALL show "showing 20 of N" next to the verdict line so that the line is read as covering the shown prefixes.
6. THE Doctor_Lines SHALL live in typed constants in `src/possessed/strings.ts`, SHALL be deterministic and SHALL use no language model.
7. WHERE a line has a missing token value, THE Possessed_Screen SHALL not show the line.

### Requirement 10: Provenance and fallback

**User Story:** As a network engineer, I want to know whether each number is live, cached or historical, so that I can trust it.

#### Acceptance Criteria

1. THE Possessed_Screen SHALL show a Provenance_Badge on every telemetry value group: the resolved addresses, the Seal_Rows, the Coverage, each IODA signal, the traceroute, the registry of each listed prefix and the covering-prefix origin text.
2. THE Coverage badge SHALL be the weakest badge of its rows, in the order LIVE_STREAM, CACHED_SNAPSHOT, HISTORICAL_GHOST, and its `capturedAt` SHALL be the oldest of its rows.
3. THE Possessed_Screen SHALL show the source and `capturedAt` for CACHED_SNAPSHOT and HISTORICAL_GHOST values.
4. THE project SHALL reach every upstream call through the data layer's `resolveTelemetry`, and THE new adapters SHALL store `source`, `capturedAt` and the raw response in their snapshots, captured from the real API.
5. IF no data exists for a part, THEN THE Possessed_Screen SHALL show "no data" for that part and SHALL never show an invented or hand-written value.
6. THE `src/possessed/` and `src/ui/possessed/` code SHALL contain no `fetch(`, no `new WebSocket(`, no `Math.random()` and no `any`.

### Requirement 11: Autopsy link

**User Story:** As a player who finished the game, I want to check my own network from the Autopsy Report, so that the game leads to the real tool.

#### Acceptance Criteria

1. WHEN the player activates CHECK YOUR OWN NETWORK on the Autopsy Report, THE App SHALL open the Possessed_Screen through the existing `open-possessed` action, with an empty input.

### Requirement 12: Required tests

**User Story:** As a maintainer, I want only the most valuable tests required, so that the mode ships on time.

#### Acceptance Criteria

1. THE project SHALL include a required test of classification and routing: `13335`, `as13335`, `AS13335`, an IPv4 prefix, an IPv6 prefix, a bare IP and a domain select the expected Target and Route_Path, and an unrecognized or non-routable input selects no path.
2. THE project SHALL include a required test of the seal mapping: Valid, Invalid and NotFound map 1:1 to Sealed, Cursed and Unprotected, Coverage counts and percent exclude Unchecked_Rows, and the Seal_Verdict follows the priority `cursed`, `unprotected`, `clean`, `none`.
3. THE project SHALL include a required test of the ROA and ROV template content: a ROA entry carries the prefix, `AS<number>` and a default maxLength equal to the prefix length; each ROV_Template carries the label "template, review before applying" and its vendor keywords; and no generated text says that a router creates a ROA.
4. THE project SHALL include a required test of the Lantern_Address: IPv4 /24, /30, /31 and /32 and IPv6 /48, /127 and /128 give the expected address, and a non-routable result gives none.
5. Every other test SHALL be optional.
6. No test SHALL use `Math.random()` for telemetry, and a test case built from made-up rows SHALL have "constructed" in its name.
