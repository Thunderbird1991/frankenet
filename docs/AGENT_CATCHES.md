# Agent catches

## 2026-11-23: Rogers AS812 ghost verdict from the real code (Floor 2 spec, task 4.5)

Run with `computeSignalMetrics` (`src/floors/floor2/metrics.ts`) and `decideVerdict` (`rules.ts`) on the captured files in `data/cache/ghosts/rogers-2022-07-08/` (stamp `2026-11-23T16-25-32-940Z`), anchor start 1657269600, both series `from` 1657225800 and `step` 1800 s, `FLOOR2_CONFIG` as committed.

| Signal | Baseline | Sustained low | % of baseline | Drop |
|---|---|---|---|---|
| BGP | 21,398 | 1,101.83 | 5 | 0.9485 |
| Active probing (`ping-slash24`) | 8,486 | 91.67 | 1 | 0.9892 |

Verdict: Broken Route (`broken-route`), branch `routes-gone`, reason null.

**The real code matches the hand check** (BGP drop 0.949, probing drop 0.989, `routes-gone`, baselines 21,398 and 8,486, lows 1,101.8 and 91.7). Boundary: the BGP drop is 0.0485 above `GONE = 0.90`, so the verdict holds at 1800 s but with a thin margin, and one event is a weak test of a placeholder. A second real event (task 4.6, Optus) is still needed before the boundary is treated as checked.

## 2026-11-23: IODA retention probe and the Rogers AS812 ghost candidate (Floor 2 spec, task 1.3)

All with the web fetch tool, nothing saved, nothing hand written. Base `https://api.ioda.inetintel.cc.gatech.edu/v2`.

| Request | Result |
|---|---|
| `signals/raw/asn/13335`, `bgp`, 2021-11-15, 2021-12-15, 2022-01-15 (one day each) | HTTP 200, `data: [[]]` each time. IODA serves nothing for these dates. |
| `signals/raw/asn/812`, `bgp` and `ping-slash24`, 2022-07-07 12:00 to 2022-07-09 00:00 | Both series returned with values. So the retention starts somewhere between 2022-01-15 and 2022-07-08 (the exact boundary was not probed, it is not needed). |
| `outages/events?entityType=asn&entityCode=812&from=1657152000&until=1657411200&limit=20` | `entityCode` is accepted. Four events for AS812 (ROGERS-COMMUNICATIONS): `ping-slash24` start 1657269600 (2022-07-08T08:40:00Z), duration 92,400 s, score 87,815.8; `merit-nt` start 1657269840 (08:44:00Z), score 219,893.3; `bgp` start 1657269900 (08:45:00Z), duration 55,200 s, score 71,771.0; a short `ping-slash24` event at 1657363200 (2022-07-09T10:40:00Z), 1,800 s, score 670.8. Start times were read from the endpoint, not assumed. |

Checking the verdict on the real series, computed by hand from the fetched numbers (the capture task recomputes it with the real code and overwrites this note if it differs). The series were requested with `from=1657226640&until=1657356240` (a window anchored on the 08:44 event). IODA aligned `from` down to 1657225800, which is the same series as for the 08:40 anchor that the design uses (`from=1657226400&until=1657356000`), and the event part starts at the same point (09:00Z). Window: 12 h before the event start to 24 h after, baseline = median of the points before the start, drop = `1 - sustainedLow / baseline`, `sustainedLow` = lowest level held for 2 consecutive points.

| Series step | BGP baseline | BGP sustained low | BGP drop | Probing baseline | Probing sustained low | Probing drop | Verdict under option A (`GONE = 0.90`) |
|---|---|---|---|---|---|---|---|
| 1800 s (`maxPoints=72`) | 21,398 | 1,101.8 | 0.949 | 8,486 | 91.7 | 0.989 | Broken Route, branch "routes gone" |
| 3600 s (`maxPoints=36`) | 21,398 | 3,485.4 | 0.837 | about 8,490 | 92.2 | 0.989 | Power Cut |

**Catch: the verdict depends on the series step.** Averaging over 60 minutes smears the BGP dip (it flaps: the 30 minute series goes 20,892, 14,690, 2,384, 3,683, 11,872, 4,290, 4,489, 9,911, 5,473, 1,498, 290, 1,102, 3,743, 6,699, 19,112), so the same event reads as a 0.84 drop at one step and a 0.95 drop at the other. The Floor 2 design therefore fixes the step (1800 s, `maxPoints` computed from the window) and requires the returned `step` to be at most 3600 s. The `0.90` boundary is a placeholder and this event sits 0.05 above it at the chosen step, so it is a weak check of that value. A second real event is needed to say more.

Ground truth for context, not used by any code: the Rogers outage was publicly reported as a core network change and not as a power loss. Under option A the 1800 s reading is Broken Route "routes gone", the pattern of withdrawn routes, and the Doctor's lines do not name a cause.

Optus AS4804 (2023-11-08) was not probed: the instruction was to use the first event that qualifies, and Rogers does.

## 2026-11-23: Facebook 2021-10-04 ghost, historical IODA and RIPEstat checks (P1-16, P1-18). No ghost file written.

One live request first, as required, with the web fetch tool (nothing saved, nothing hand written):

| Call | Result |
|---|---|
| IODA `signals/raw/asn/32934?from=1633348800&until=1633402800&datasource=bgp` | HTTP 200, `error: null`, `data: [[]]` (no series). |
| same, `datasource=ping-slash24` | HTTP 200, `data: [[]]`. |
| control: IODA `signals/raw/asn/13335`, same window, `bgp` | HTTP 200, `data: [[]]`. Empty for another ASN too, so the 2021 window is not served at all, not only for AS32934. |
| RIPEstat `bgp-update-activity` AS32934, 2021-10-04T12:00 to 2021-10-05T03:00 | `withdrawals: null` in every hourly bin. `announcements`: 7,343 (14:00), 101,897 (15:00), 5,182 (16:00), 64,721 (17:00), 102,481 (18:00), 97,740 (19:00), 92,488 (20:00), 268,435 (21:00), 10,911 (22:00). It shows a change in announcement volume and no withdrawal. |
| RIPEstat `bgp-updates` `2a03:2881:4009::/48`, 15:00 to 22:00 | `updates: []`, `nr_updates: 0`. |
| RIPEstat `routing-history` AS32934, same window | `time_granularity: 28800` (8 h bins). For example `2a03:2881:4009::/48` has `full_peers_seeing` 17 in 2021-10-04T16:00 to 23:59:59 and 357 in 2021-10-05T00:00 to 07:59:59. Real, but 8 h resolution, no withdrawal time. |

Outcome: P1-18 says an empty IODA response is reported and not committed, so no IODA ghost file exists. P1-16 says to stop and ask when no call shows the withdrawal, and the rules forbid filling gaps by hand. P1-16 to P1-20 are not done. Open question for the user: accept `routing-history` (coarse, 8 h) as the only ghost evidence, find an archive source, or drop the ghost.

## 2026-11-23: IODA v2 response shape, confirmed live before writing `ioda.ts` (P1-8, P1-9)

Base `https://api.ioda.inetintel.cc.gatech.edu`. The docs page fetch returned no readable text, so shapes come from real requests (fixtures `ioda-*.json`, captured by `scripts/capture-fixtures.mjs`).

- **Times are epoch seconds.** `from=-7d&until=now` is accepted but ignored (the echo shows `from: 0`, empty data, and `events` returned HTTP 400). Always send integers.
- `GET /v2/outages/events?entityType=country&from&until&limit` gives `{type, metadata, requestParameters, error, perf, data[], copyright}`. Each `data[]` item: `location` (`"country/GI"`), `start`, `duration`, `uncertainty`, `method`, `datasource`, `status`, `fraction`, `score`, `location_name`, `overlaps_window`.
- `GET /v2/outages/summary?entityType=country&from&until&orderBy=score/desc&limit` gives `data[]` items `{scores{<name>: number}, event_cnt, entity{code, name, subnames, type, attrs{fqid}}}`. Score names vary per entity (`bgp.median`, `ping-slash24.median`, `gtr.sarima`, `overall`).
- `GET /v2/signals/raw/asn/13335?from&until&datasource=bgp|ping-slash24&maxPoints` gives `data` as an **array of arrays** of series: `{entityType, entityCode, entityName, entityFqid, datasource, subtype, from, until, step, nativeStep, values[]}`. `values` may hold `null` (the live bgp series ended with one). The series `from`/`until` are aligned to `step` and differ from the request.
- `error` is `null` on success. A non-null `error` is mapped to an `http` AdapterError.
- No ASN or country outage verdict is computed in `ioda.ts`.

Real findings from the `network-accuracy-reviewer` sub-agent, with what was wrong and how it was fixed.

## 2026-11-15: P0 normalizers and T568B (`cidr.ts`, `ip.ts`, `t568b.ts`)

Verdict: FAIL on first pass, 3 findings. `t568b.ts` passed (pin order, pairs, four pairs for 1000BASE-T).

| File | What was wrong | How it was fixed |
|---|---|---|
| `src/adapters/normalize/ip.ts` | `isGloballyRoutable('::ffff:10.0.0.1')` returned `true`. An IPv4-mapped IPv6 address matched no listed range, so a private or loopback IPv4 address written in IPv6 syntax would have triggered an ASN lookup. | Mapped addresses (`::ffff:0:0/96`) are unwrapped and checked against the IPv4 list. Tests added for private and public mapped addresses. |
| `src/adapters/normalize/ip.ts` | The IPv6 list lacked `100::/64` (discard-only, RFC 6666) and `3fff::/20` (documentation, RFC 9637). | Both added with boundary tests. `2001::/23` and `5f00::/16` are left out on purpose (they contain globally reachable blocks) and the reason is in a code comment. |
| `src/adapters/normalize/cidr.ts` | `formatCidr` printed IPv4-mapped addresses as `::ffff:c000:201`. RFC 5952 section 5 recommends the dotted form (`::ffff:192.0.2.1`). | Initially left as a documented deviation. **Fixed on the maintainer's decision:** mapped addresses (`::ffff:0:0/96`) now print dotted, every other address stays pure hex. Requirement 9.5, design 9.2, `formatCidr`, the RFC 5952 reference formatter in the oracle, the generator (now produces mapped addresses one time in four) and the tests were changed together. |

Reviewer limit: it checked the IANA ranges from memory, not against the live registry.

## 2026-11-15: P0-22 RIPEstat RPKI adapter (`ripestatRpki.ts` and its tests)

Verdict: PASS on all seven checks (1:1 state and game label mapping, Invalid names its cause, no "router creates a ROA" text, `AS13335` display, `RpkiState` produced only here, no `Math.random`, provenance and `capturedAt`). Two minor findings, neither needed a code change:

| File | Finding | Outcome |
|---|---|---|
| `src/adapters/__tests__/ripestatRpki.test.ts` | Said `scripts/capture-fixtures.mjs` does not exist. | **False positive.** The script exists on disk (it is untracked until committed, which is probably why the reviewer did not see it). It created the five fixtures in P0-20. |
| `src/adapters/ripestatRpki.ts` | Invalid with cause `unspecified` (a status not seen live) must never be turned into a guessed cause by the UI or the Doctor. | **Deferred to the UI and Doctor specs.** There is no UI or Doctor text yet to test. The adapter returns `unspecified`, and the design says the UI shows "cause not reported". |

Reviewer limit: the telemetry MCP tools were not available, so nothing was checked live. It did not review `cache/resolve.ts`, where badges are assigned (reviewed next, below).

## 2026-11-15: Badge honesty review of `cache/resolve.ts`

Verdict: FAIL on first pass. Check 3 (HISTORICAL_GHOST only with a manifest) and check 4 (newest wins, no cross-query result) passed. Every finding below is fixed, with tests in `resolve.test.ts` under "badge honesty".

| File | What was wrong | How it was fixed |
|---|---|---|
| `resolve.ts`, live step | The adapter-supplied `receivedAt` was trusted if it was any ISO string. A time days old, or in the future, could be stored and shown under a LIVE_STREAM badge. | The claimed time is kept only when it falls inside this call's window (start minus 60 s skew, to arrival plus 60 s skew). Otherwise the local arrival time is used, for the badge and for the cache entry. |
| `resolve.ts`, stale step | A cache entry dated in the future was refused by the fresh step but accepted after a live failure, and "newest wins" let it beat a valid bundled snapshot. | A candidate dated more than 60 s ahead of the clock is dropped with a `schema` attempt. The stored time is never rewritten. |
| `resolve.ts`, bundled and ghost steps | `capturedAt` from a loader was not validated, so an unparseable one could be returned. The snapshot's own `provenance` was never checked, so a custom or Vite loader could return a ghost under a CACHED_SNAPSHOT badge, or the reverse. | Both steps require an ISO 8601 UTC `capturedAt` and the matching `provenance` (`CACHED_SNAPSHOT` for bundled, `HISTORICAL_GHOST` for ghosts). Bundled snapshots dated in the future are dropped. |
| `resolve.ts`, attempts | When the stale cache entry and the bundled snapshot both parsed, both were marked `hit`, so `attempts` did not show which one was used. | The loser is marked `superseded` (a new `Attempt` outcome in `types.ts`). |

Not changed (reviewer rated these minor): an expired fresh-cache entry is reported as `miss`, and a corrupt cache entry appears under both fresh-cache and stale-cache. Reviewer limit: it did not read `bundled.vite.ts`, so the browser loader path is covered only by the new provenance check in `resolve.ts`.

## 2026-11-15: RIS Live (`risLive.ts`, capture script, fixture, bundled sample), P1-14

Two reviewers ran: `network-accuracy-reviewer` (verdict FAIL, 12 findings, no data-honesty violation) and `threejs-perf-auditor` (hot path sound, 3 findings). All real findings are fixed. Tests added for each.

| File | What was wrong | How it was fixed |
|---|---|---|
| `scripts/capture-fixtures.mjs` (comment), `design.md` 2.5 | The comment said rrc00 sends "roughly 280 messages a second" and 60 s is about 7 MB. The captures show 540 to 620 updates a second and about 15 MB. A wrong figure could drive wrong sampling choices. | Comment and design note now state the measured range and size, and say the rate varies. |
| `risLive.ts`, replay provenance | Replay pulses are about 1 in 50 real updates, but nothing told the UI. A viewer could read the replay as the full stream. | `Provenance` gets an optional `note`. A sampled replay carries "Sampled replay: every 50th update of a recorded rrc00 capture, played in a loop." |
| `risLive.ts`, ghost fallback | When a ghost event was requested but no ghost capture existed, the replay fell back to the current sample (correctly badged CACHED_SNAPSHOT) without saying so. UI text such as "replaying <event>" would have been wrong. | `lastError()` now says "no ghost capture for X; ... replaying the bundled sample instead". |
| `risLive.ts`, path parsing | AS0 was accepted in `path` while `peer_asn` 0 was rejected. RFC 7607 forbids AS0 in an AS_PATH. | A path containing AS0 is a malformed frame (`schema` error at `data.path[i]`). |
| `risLive.ts`, `originAsn` doc | A consumer could read `originAsn` as the origin of the withdrawn prefixes of an update that has both. | Doc says it applies to `announced` only. |
| `risLive.ts`, stall | After the ack, a socket that stopped delivering without a close or error event stayed `live` forever and never fell back to replay. Both reviewers found this. | A watchdog fails the connection after 10 s with no update. The failure count resets only on the first update after a reconnect, so a server that acks but never sends keeps the backoff growing. (Later, by decision, a stall starts replay at once and the stream keeps reconnecting in the background.) |
| `risLive.ts`, hot path | The cheap check was an exact string prefix. A different key order would silently turn into one `JSON.parse` per update (300 to 650 a second). | The check looks for the type value in the first 40 characters. Frames that still miss it are counted in `stats().slowPathParses`. A test asserts 1,000 real frames cause no `JSON.parse` call. |
| `risLive.ts`, idle reads | `takeNewestUpdate` allocated a result object on every empty read, up to 60 a second. | An empty read returns one shared frozen result. |
| `risLive.parse.test.ts` | A test title promised three ORIGIN values and checked two. The AS_SET test relied on the first nested path ending the path. | Renamed. The AS_SET test now selects a path that ends in an AS_SET. Constructed (labelled) cases cover `origin: "EGP"` and an AS_SET mid-path. |
| `risLive.ts`, comments | The reconnect delay comment listed 8 s and 15 s, which are not reachable with 3 reconnects. The `replay` status said nothing about "no data". | Both comments now say so. |

Not changed:
- **Real ghosts for RIS Live.** RIS Live only streams the present, so a historical ghost cannot be recorded from it later. A ghost named `ghost-<eventId>-ris-live` must be converted by a script from a real archive (RIPE RIS MRT or RIPEstat bgp-updates), with that archive as `source`. A code comment says this. The test ghost reuses live-sample frames under a made-up event and is labelled constructed.
- **Unparseable frames** in a capture are always kept and are not counted in `sampling.keptUpdates`. None occurred in three captures.
- **Buffer capacity** stays 512 (about 230 KB at most). The perf auditor notes 16 to 32 would do, because only the newest frame is read.

Reviewer limits: neither reviewer had a shell or live telemetry, and the accuracy reviewer could not recompute the summary counts or confirm EGP occurs in the kept frames. The perf auditor did not profile in a browser.

## 2026-11-18: Failed RIPEstat calls in the Possession capture run (Node happy-eyeballs timeout)

Found while the finale capture (`npm run invalid:capture`, 900 s) ended with 56 failed RIPEstat calls out of 872 and no Invalid result. A plain `node -e "fetch(...)"` to stat.ripe.net failed with `ETIMEDOUT` (IPv4 attempt timed out, IPv6 `ENETUNREACH`), although the web fetch tool reached the same host.

| Where | What was wrong | How it was fixed |
|---|---|---|
| `scripts/capture-invalid.ts`, `capture-fixtures.mjs`, `capture-ghosts.mjs` | Node's address-family auto-selection ("happy eyeballs") gives each connection attempt 250 ms by default. On a high-latency path to stat.ripe.net (Singapore) that is too short, so fetch fails with `ETIMEDOUT`. The 56 failed calls in the capture run are traced to this. | Found by the maintainer: `--network-family-autoselection-attempt-timeout=1000` returns 200. Each script now calls `setDefaultAutoSelectFamilyAttemptTimeout(1000)` from `node:net` at the top, with a comment. |

Not changed: the in-browser game is not affected (browsers do their own connection racing). The agent had stopped on the timeout and did not work around it, as instructed.

## 2026-11-22: Prologue gameplay, T568B description in the storyboard itself

`network-accuracy-reviewer` reviewed the Prologue implementation and failed the Doctor `board` line, which had been copied word for word from `docs/STORYBOARD_AND_GAME_SCRIPT.md` section 5. The error was in the storyboard, not in the new code.

| Where | What was wrong | How it was fixed |
|---|---|---|
| Storyboard section 5, "Board opens" line (copied into the prologue-gameplay requirements, design and `strings.ts`) | The line said "blue split in the middle". In T568B the green pair is the split one (pins 1 and 2 orange, 3 and 6 green, 4 and 5 blue, 7 and 8 brown). The blue pair sits together on pins 4 and 5. | `strings.ts`, the spec and the storyboard now describe the green pair split around the blue pair, so the board line agrees with the second-wrong hint ("the blue pair sits in the middle on pins 4 and 5, and the green pair is split around it on 3 and 6"). |

Same review, left as a finding and then fixed on the maintainer's decision: the door-open fun fact ended with "The old rituals still matter for the B order, though." That gave no technical reason, which the Doctor's voice rules require. It now ends with "What still matters is keeping each pair on its own twist, or crosstalk kills the link."

Reviewer limit: it checked pin order and pairs against the T568B rules in the steering file, not against the TIA-568 standard text.

## 2026-11-22: Floor 1 Globalping location `{ magic: "SG" }` (floor1-gameplay task 1.1)

Verdict: `SG` is correct. No change to `src/floors/floor1/config.ts`.

- Documented: the "magic" field is the API's location input, accepts countries, cities, ASNs, ISP names and tags, and its `limit` is global for the whole location, not per location. Source: https://github.com/jsdelivr/globalping (README, "Test with magic" and "Define multiple locations"). The REST reference page https://globalping.io/docs/api.globalping.io could not be read as text by the fetch tool (no content returned), and the OpenAPI spec at https://api.globalping.io/v1/spec.yaml is served as YAML, which the tool does not read.
- Not documented in text: how a bare two-letter value is parsed. Checked with real requests instead (`npm run traceroute:capture`, 2026-11-22): `{ locations: [{ magic: "SG" }], limit: 3 }` returned `probesCount` 3 for each of 1.1.1.1, 8.8.8.8 and 9.9.9.9, and every `probe.country` was `SG` (city Singapore). Networks: AS59253 LeaseWeb, AS31898 Oracle, AS16276 OVH (1.1.1.1); AS59253 LeaseWeb, AS8888 xTom, AS31898 Oracle (8.8.8.8 and 9.9.9.9, in different order). Three distinct networks each time, so three different corridors.

## 2026-11-29: Possessed Mode upstream checks (possessed-mode task 1.1 to 1.3)

All with `node -e "fetch(...)"` and an `Origin: https://frankenet.netlify.app` header (the task asked for this, so CORS headers could be read). Nothing saved, nothing hand written. Times are one observation each.

**1.1 DoH resolver and CORS.**
- `https://cloudflare-dns.com/dns-query?name=example.com&type=A` with `Accept: application/dns-json`: HTTP 200, `access-control-allow-origin: *`, `content-type: application/dns-json`. Same for `type=AAAA`. QUALIFIES, chosen resolver.
- `https://dns.google/resolve?name=example.com&type=A`: HTTP 200, `access-control-allow-origin: *`, `content-type: application/json; charset=UTF-8`. Also qualifies, kept as the next candidate.
- Shape (Cloudflare A): `{ Status:0, TC, RD, RA, AD, CD, Question:[{name:"example.com",type:1}], Answer:[{name:"example.com",type:1,TTL:9,data:"104.20.23.154"}, ...] }`. AAAA answers have `type:28` and `data:"2606:4700:10::ac42:93f3"`. Cloudflare echoes the name without a trailing dot, Google echoes `example.com.` (trailing dot), so the adapter's name check must ignore a trailing dot. `Answer` is absent when there are no records of that type (not verified here, handle it as empty). `Status` is the DNS RCODE (0 = NOERROR, 3 = NXDOMAIN).

**1.2 RIPEstat `announced-prefixes`.** `https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS13335`: HTTP 200 in 2639 ms, `access-control-allow-origin: *`, 5958 prefixes. `AS3333`: 8 prefixes in 1514 ms.
- Envelope: `status:"ok"`, `data_call_name:"announced-prefixes"`, `version:"1.2"`, `data`.
- `data`: `{ prefixes:[{ prefix:"104.16.192.0/20", timelines:[{starttime,endtime}] }, ...], resource:"13335", query_starttime, query_endtime, earliest_time, latest_time }`.
- `data.resource` echoes the ASN as `13335`, without the `AS` prefix, so the resource check compares numbers.
- The order is not sorted by prefix or by family (an IPv4 /20, then an IPv4 /24, then an IPv6 /48 in the first three). The cap takes "the first 20 in the order returned", which is a stable but arbitrary slice. The notice "showing 20 of N" already says so.

**1.3 RIPEstat `rir`.** `https://stat.ripe.net/data/rir/data.json?resource=<prefix>`, HTTP 200, `access-control-allow-origin: *`, 424 to 1309 ms.
- `data`: `{ resource:"1.1.1.0/24", latest, query_starttime, query_endtime, lod:1, rirs:[{ rir:"APNIC", first_time, last_time }] }`.
- Real `rir` strings seen: `APNIC` (1.1.1.0/24), `RIPE NCC` (193.0.0.0/21), `ARIN` (8.8.8.0/24), `LACNIC` (200.160.0.0/20), `AFRINIC` (41.0.0.0/22). These are the five names `rirPortals.ts` matches. Note `RIPE NCC` has a space.
- `data.resource` echoes the prefix as sent.

## 2026-12-01: Possessed Mode bug, a typed prefix expanded into its origin ASN's other prefixes (93.175.147.0/24)

**Bug.** Input `93.175.147.0/24` (RIPE NCC RPKI test beacon) showed "showing 20 of 82" and 18 Sealed rows from AS12654's other prefixes. The typed prefix was never validated. Root cause: `controller.ts` ran `announcedPrefixes(origin)` for every input kind, so a prefix, bare IP or domain became "the origin ASN's first 20 prefixes". The old origin lookup was `network-info` for the prefix's network address.

**Endpoint check** (web fetch tool, 2026-12-01 about 14:25 UTC, nothing hand written):
- `prefix-overview?resource=93.175.147.0/24`: `data.asns:[{asn:12654, holder:"RIPE-NCC-RIS-AS ..."}]`, `announced:true`, `is_less_specific:false`, `resource:"93.175.147.0/24"`. 134 ms. Small (778 bytes). Lists every origin ASN seen for that exact prefix.
- `prefix-overview?resource=93.175.147.0/25` (not announced as such): `is_less_specific:true`, `resource:"93.175.147.0/24"`, same ASN, plus a warning message that the result was aligned to the first-level less-specific. So `data.resource` is the covering prefix.
- `looking-glass?resource=93.175.147.0/24`: 19 KB, 30 RIS peers across 15 RRCs, every `asn_origin` 12654. It also shows all origins, but the origin set has to be aggregated from per-peer rows and the payload is large.
- `network-info?resource=93.175.147.0`: `asns:["12654"]`, `prefix:"93.175.147.0/24"`. Fine for a bare IP, but it describes the covering prefix of an address and is not asked about the typed prefix itself.
- `rpki-validation?resource=AS12654&prefix=93.175.147.0/24`: `status:"invalid_asn"`, `validating_roas:[{origin:"196615", prefix:"93.175.147.0/24", validity:"invalid_asn", max_length:24}]`, validator routinator.

**Choice: `prefix-overview`** for a typed prefix (small, lists all origins, aligns a non-announced prefix to its covering prefix). `network-info` stays for a bare IP. `looking-glass` stays in the Finale capture script only. Not verified: `prefix-overview` for a true multi-origin prefix (MOAS) was not seen live, so the several-origins case is covered by a mutated-fixture test only. Two other prefix-overview requests (1.1.1.0/25, 1.1.0.0/16) timed out at 30 s with the fetch tool and were not retried.
