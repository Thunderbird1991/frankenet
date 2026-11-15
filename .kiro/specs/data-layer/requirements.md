# Data Layer: Requirements

Spec 1 of 7 for FRANKENET. Every other spec (`frankenet-mcp`, the four floors, `possessed-utility-mode`) depends on this one.

## Introduction

The data layer is the only code in FRANKENET that talks to the network. It provides typed adapters for Globalping, RIPE RIS Live, RIPEstat RPKI validation, IODA and Cloudflare Radar, plus the shared pieces they need: a `Provenance` type, a timeout wrapper, a cache layer (localStorage plus bundled `data/cache/` JSON), a ghost fallback, and input normalizers for domains, IPv4/IPv6 CIDR and ASNs. It also contains the pure T568B validator that the Prologue puzzle will use.

The layer guarantees three things to the rest of the game: nothing ever throws to the player, every telemetry value says where it came from, and no telemetry value is invented.

## Glossary

- **Adapter**: a module in `src/adapters/` that fetches one upstream API and returns typed values.
- **Provenance badge**: one of `LIVE_STREAM`, `CACHED_SNAPSHOT`, `HISTORICAL_GHOST`.
- **Snapshot**: a JSON file or localStorage entry holding `source`, `capturedAt` (ISO 8601 UTC) and the unmodified upstream response (`raw`).
- **Ghost**: a snapshot of a real past event (for example the Oct 4, 2021 Facebook AS32934 BGP withdrawal), badged `HISTORICAL_GHOST`.
- **Fallback chain**: live fetch, then fresh or stale localStorage cache, then bundled snapshot, then ghost.
- **RPKI states** (RFC 6811): Valid, Invalid, NotFound. Game names: Sealed, Cursed, Unprotected.
- **ROA** is created at an RIR portal by the prefix holder. **ROV** is done by routers.
- **Proxy**: a Netlify Function at `/api/ioda` or `/api/radar-hijacks` that the browser calls instead of the upstream.

## Requirements

### Requirement 1: Provenance type and badges

**User story:** As a player and as a judge, I want every telemetry value to show where it came from, so that I can trust what the monster is reacting to.

#### Acceptance criteria

1. The data layer shall export a `Provenance` type with the fields `badge` (`LIVE_STREAM` | `CACHED_SNAPSHOT` | `HISTORICAL_GHOST`), `source` (URL or API name) and `capturedAt` (ISO 8601 UTC string ending in `Z`).
2. The data layer shall return every telemetry value from an adapter wrapped in `Telemetry<T>`, which holds the value and its `Provenance`.
3. When a value comes from a response received from the upstream during the current session, the adapter shall set the badge to `LIVE_STREAM` and `capturedAt` to the time the response was received.
4. When a value comes from localStorage or from a bundled snapshot that is not a ghost, the adapter shall set the badge to `CACHED_SNAPSHOT` and `capturedAt` to the time stored in the snapshot, not the time it was read.
5. When a value comes from a ghost snapshot, the adapter shall set the badge to `HISTORICAL_GHOST`, set `capturedAt` from the snapshot, and include the ghost event id, title and `occurredAt`.
6. The data layer shall not produce a `Telemetry<T>` without a badge, a `source` and a `capturedAt`.

### Requirement 2: Never throw to the player

**User story:** As a player, I want the game to keep running when an API fails, so that the experience never breaks.

#### Acceptance criteria

1. The public adapter functions shall return a `TelemetryResult<T>` and shall not throw or reject for network errors, HTTP errors, timeouts, malformed JSON, schema mismatches, storage errors or invalid input.
2. If every step of the fallback chain fails, then the adapter shall return `{ ok: false, error, attempts }`, where `error.kind` is one of `invalid-input`, `timeout`, `network`, `http`, `rate-limited`, `parse`, `schema`, `not-configured` or `unavailable`.
3. The `attempts` list shall record each step tried, its outcome and its error kind, so the HUD and the MCP server can explain why a value is not live.
4. If an adapter cannot produce a value, then it shall not substitute a default, placeholder or generated number.
5. The adapters shall not use `any`. Unknown upstream data shall enter as `unknown` and be narrowed by explicit parser functions.

### Requirement 3: Timeout wrapper

**User story:** As a player, I want slow APIs to give up quickly, so that a hung request does not freeze a floor.

#### Acceptance criteria

1. The data layer shall provide `withTimeout` and `fetchJson` helpers built on `AbortController`.
2. When a request exceeds its `timeoutMs`, the helper shall abort the request and return an error of kind `timeout`.
3. When the caller passes an `AbortSignal` and aborts it, the helper shall abort the request and return an error of kind `network` with `aborted: true`.
4. The helper shall clear its timer on every exit path, including success and abort.
5. Each adapter shall declare a default `timeoutMs` and accept an override. Defaults: RIPEstat 10 000 ms, IODA proxy 12 000 ms, Radar proxy 8 000 ms, Globalping create 10 000 ms, Globalping total (create plus polling) 40 000 ms, RIS Live connect 8 000 ms.
6. If the response body is not valid JSON, then `fetchJson` shall return an error of kind `parse`.
7. If the HTTP status is 429, then `fetchJson` shall return an error of kind `rate-limited` and include `retryAfterSeconds` when the `Retry-After` or `X-RateLimit-Reset` header is present.

### Requirement 4: Fallback chain

**User story:** As a judge with three minutes, I want the game to work even when the internet or an API is down, so that the demo never dies.

#### Acceptance criteria

1. When an adapter is called, the data layer shall try sources in this order: fresh localStorage entry (within the adapter's `freshTtlMs`), live upstream, stale localStorage entry, bundled snapshot, ghost.
2. When the live fetch succeeds and the payload parses, the data layer shall write the raw response to localStorage and return it with badge `LIVE_STREAM`.
3. When the live fetch fails, the data layer shall choose the newest `capturedAt` among the stale localStorage entry and the bundled snapshot for the same query and return it with badge `CACHED_SNAPSHOT`.
4. Where the caller names a ghost event, or the adapter has a default ghost event, when no cached or bundled snapshot exists, the data layer shall return the ghost with badge `HISTORICAL_GHOST`.
5. Where the caller sets `preferLive: true`, the data layer shall skip the fresh-cache step.
6. When a cached, bundled or ghost payload fails the adapter's parser, the data layer shall skip it, record the `schema` error in `attempts` and continue down the chain.
7. The data layer shall never return a snapshot for a different query than the one requested (for example a different ASN or prefix).
8. Every adapter function shall accept an `initiator` option with the values `'user'` and `'floor'`, defaulting to `'floor'`.
9. Where `initiator` is `'user'` (user-initiated checks such as `possessed-utility-mode` and the Finale live search), the data layer shall behave as if `preferLive: true`, unless the caller passes `preferLive: false` explicitly.
10. Where `initiator` is `'floor'`, the data layer shall apply the adapter's fresh TTL, so a floor that re-requests the same Globalping traceroute within 15 minutes is served from cache and does not spend the unauthenticated limit.
11. When the live fetch fails for a user-initiated call, the data layer shall continue down the chain exactly as for a floor call and shall show the resulting badge, so a user never sees a cached value labelled live.

### Requirement 5: localStorage cache

**User story:** As a player on a flaky connection, I want recent answers remembered, so that revisiting a floor is instant and survives API limits.

#### Acceptance criteria

1. The cache layer shall store entries under keys of the form `frankenet:v1:<adapterId>:<queryKey>`.
2. Each entry shall contain `source`, `capturedAt` and `raw`.
3. The cache layer shall hold these default fresh TTLs: RIPEstat RPKI 10 minutes, IP-to-ASN lookup 24 hours, IODA 60 seconds, Cloudflare Radar 5 minutes, Globalping traceroute 15 minutes.
4. Stale entries shall remain readable for fallback regardless of age.
5. If localStorage is unavailable (Node, private mode, disabled), then the cache layer shall use an in-memory map and shall not throw.
6. If a write fails with a quota error, then the cache layer shall evict the oldest `frankenet:v1:` entries and retry once, and shall then drop the write silently.
7. If a stored entry is not valid JSON or lacks `source`, `capturedAt` or `raw`, then the cache layer shall delete it and treat it as a miss.

### Requirement 6: Bundled snapshots in `data/cache/`

**User story:** As a judge opening the game offline, I want real captured data shipped with the build, so that the floors still have something true to show.

#### Acceptance criteria

1. The repository shall store bundled snapshots as JSON files under `data/cache/`, with the subfolders `ripestat/`, `globalping/`, `ioda/`, `radar/`, `ris-live/` and `ghosts/<eventId>/`.
2. Each snapshot file shall contain `source`, `capturedAt` (ISO 8601 UTC), `provenance` (`CACHED_SNAPSHOT` or `HISTORICAL_GHOST`), `name` and the unmodified upstream response in `raw`.
3. Snapshot files shall be produced by a capture script or the MCP `capture_ghost_snapshot` tool from the real API. A snapshot shall never be hand written or edited.
4. Where the app runs in the browser, the bundled loader shall load snapshots lazily (one dynamic import per file) so they do not enlarge the initial bundle.
5. Where the app runs in Node (tests, MCP server), the bundled loader shall read the same files with `node:fs`.
6. If a bundled file is missing or malformed, then the loader shall report a miss and shall not throw.
7. The loader shall resolve a query to a snapshot by `name` and, when several files share a `name`, pick the newest `capturedAt`.

### Requirement 7: Ghost fallback

**User story:** As a player, I want a replay of a real historical outage when live data is quiet, so that the horror always has real teeth.

#### Acceptance criteria

1. The repository shall ship a ghost event `facebook-2021-10-04` built from RIPEstat data calls, covering the Oct 4, 2021 withdrawal of AS32934 routes.
2. Each ghost event shall have a manifest with `id`, `title`, `occurredAt` (ISO 8601 UTC) and the list of snapshot `name`s it contains.
3. When a ghost is returned, the adapter shall return the ghost event metadata together with the value.
4. The ghost loader shall expose `listGhostEvents()` so the "Ghosts of Outages Past" mode can enumerate events without knowing file names.
5. If a RIPEstat response does not show the event (for example an empty result), then the capture task shall stop and report to the maintainer, and no file shall be committed for that response.
6. The capture task shall also capture IODA `GET /v2/signals/raw/asn/32934` for the datasources `bgp` and `ping-slash24` for the window 2021-10-04T12:00:00Z to 2021-10-05T03:00:00Z (Unix `from=1633348800`, `until=1633402800`), and shall report what each series shows (values, nulls, and any visible drop) without interpreting it as a verdict.
7. The IODA signals snapshots shall be committed only if the response is non-empty. If one is empty, the capture task shall report that and shall not commit it.
8. The data layer shall not decide which floor or mode uses a ghost event. The manifest describes the event and the floor specs choose.

### Requirement 8: ASN normalizer

**User story:** As a user, I want to type an ASN in any common form, so that I do not have to remember the exact format.

#### Acceptance criteria

1. When the input is `13335`, `as13335`, `AS13335` or a case variant (`As13335`) with optional surrounding whitespace, the normalizer shall return `{ asn: 13335, display: "AS13335", digits: "13335" }`.
2. The normalizer shall accept only integers from 1 to 4 294 967 295 (32-bit ASN space).
3. If the input is empty, contains non-digit characters after the optional `AS` prefix, is `0`, or exceeds 4 294 967 295, then the normalizer shall return `{ ok: false }` with a reason code.
4. If the input uses asdot notation (`1.10`) or has an internal space (`AS 13335`), then the normalizer shall reject it.
5. The normalizer shall strip leading zeros, so `AS0013335` becomes `AS13335`.
6. The normalizer shall not throw for any string input.
7. For any valid ASN, normalizing `display`, `digits` or `String(asn)` shall return the same result (idempotence).

### Requirement 9: CIDR parser (IPv4 and IPv6)

**User story:** As a network engineer, I want prefixes parsed the way routers parse them, so that RPKI queries use correct prefixes.

#### Acceptance criteria

1. The parser shall accept IPv4 dotted-decimal prefixes `a.b.c.d/len` with each octet 0 to 255 and `len` 0 to 32.
2. If an IPv4 octet has a leading zero (`01`), then the parser shall reject the input, because leading zeros are ambiguous (octal in some parsers).
3. The parser shall accept IPv6 prefixes in the textual forms of RFC 4291 section 2.2 (full, `::` compression, and trailing embedded IPv4 such as `::ffff:192.0.2.1`) with `len` 0 to 128.
4. The parser shall reject IPv6 zone identifiers (`fe80::1%eth0`), more than one `::`, groups longer than 4 hex digits, and more than 8 groups.
5. The parser shall return `family` (4 or 6), `address` (as `bigint`), `length`, `canonical` (network address with host bits cleared, formatted per RFC 5952 for IPv6: lowercase, longest zero run compressed, first run on a tie, no compression of a single zero group; IPv4-mapped addresses in `::ffff:0:0/96` use the RFC 5952 section 5 dotted form, such as `::ffff:192.0.2.1`, and every other address is pure hex) and `hostBitsSet` (true when the input had non-zero host bits).
6. When the input has no `/len`, the parser shall treat it as a host prefix (`/32` or `/128`) and set `implicitHost: true`.
7. The parser shall not throw for any string input.
8. For any valid parsed prefix, parsing `canonical` shall return the same `canonical` with `hostBitsSet: false` (idempotence), and the `canonical` host bits shall be zero.
9. For any valid parsed prefix, formatting then parsing shall return an equal `address` and `length` (round trip).

### Requirement 10: Domain normalizer and target classifier

**User story:** As a user of "Is Your Network Possessed?", I want one input box that understands domains, prefixes and ASNs, so that I can paste anything.

#### Acceptance criteria

1. The domain normalizer shall trim whitespace, lowercase, remove one trailing dot, and convert internationalized names to ASCII (punycode) using the platform `URL` hostname rules.
2. The domain normalizer shall remove a leading `http://` or `https://`, any path, query, fragment and port when the input is a URL, and return only the hostname.
3. The domain normalizer shall accept names of at most 253 characters, with labels of 1 to 63 characters from `a-z`, `0-9` and `-`, not starting or ending with `-`.
4. If the input has fewer than two labels, has an all-numeric last label, or contains characters outside the allowed set after conversion, then the domain normalizer shall return `{ ok: false }` with a reason code.
5. The target classifier `classifyTarget(input)` shall try, in this order: ASN, CIDR or bare IP, domain, and return `{ kind: 'asn' | 'ipv4-prefix' | 'ipv6-prefix' | 'domain', ... }` or `{ ok: false }`.
6. The classifier shall classify `1.2.3.4` as an IPv4 host prefix and not as a domain.
7. The classifier shall not throw for any string input.
8. The data layer shall provide a pure helper that returns whether an IP address is globally routable (not RFC 1918, RFC 6598 shared space, loopback, link-local, ULA, or unspecified), used to skip ASN lookups for private traceroute hops.

### Requirement 11: Globalping adapter

**User story:** As a player on Floor 1, I want a real traceroute turned into typed hops, so that every archway is a real router.

#### Acceptance criteria

1. The adapter shall create a measurement with `POST https://api.globalping.io/v1/measurements` and a JSON body with `type: "traceroute"`, `target`, optional `locations`, optional `limit` and optional `measurementOptions` (`protocol`, `port`, `ipVersion`).
2. When the API returns HTTP 202, the adapter shall read `id` and `probesCount` from the body and poll `GET /v1/measurements/{id}`.
3. The adapter shall wait 500 ms after each poll response before the next poll, and shall stop when `status` is not `in-progress`.
4. The adapter shall bound total polling by the Globalping total timeout (Requirement 3.5).
5. The adapter shall return a measurement `{ measurementId, target, status, probesCount, createdAt, results[], rateLimitRemaining }` whose `results[]` holds one `ProbeTrace` for every entry of the API's `results[]`, in the API's order, so Floor 1 can show one corridor per probe. A `ProbeTrace` is `{ probe, status, resolvedAddress, hops[], rawOutput }`, and each hop has the 1-based `index`, `address`, `hostname`, `rttMs[]`, `rttAvgMs`, `rttMinMs`, `rttMaxMs` and `timedOut`.
6. When a hop has `resolvedAddress: null` and an empty `timings` array, the adapter shall set `timedOut: true` and all RTT fields to `null` (a `* * *` hop).
7. The adapter shall not reorder, smooth or repair RTT values. RTT is reported as measured, even when a later hop is faster than an earlier one.
8. When one probe result has status `failed` or `offline`, the adapter shall keep that probe in `results[]` with its status, `rawOutput` and an empty `hops` array, and shall still return the other probes' results. The adapter shall not drop a probe because another probe failed.
9. When the API returns HTTP 429, the adapter shall return a `rate-limited` error with the `X-RateLimit-Reset` value and continue down the fallback chain.
10. When the API returns HTTP 400, 403 or 422, the adapter shall return an `http` error that includes the API error message.
11. The adapter shall expose the `X-RateLimit-Remaining` header value in the result so the Prologue prefetch can avoid wasting the unauthenticated limit (250 measurements per hour).
12. The adapter shall provide `prefetchTraceroute` that starts a measurement without blocking the caller and lets a later call join the same in-flight promise for the same query.
13. If the measurement is `finished` but `results[]` is empty, then the adapter shall return a `schema` error and shall not return an empty success.
14. The adapter shall accept `locations` and `limit` so a caller can request several probes, and shall build the query key from the target, the protocol, the `locations` and the `limit`.

### Requirement 12: Hop ASN enrichment

**User story:** As a player, I want each hallway archway to show the hop's ASN, but Globalping does not return one per hop.

#### Acceptance criteria

1. The adapter shall resolve each non-private hop address to an ASN using RIPEstat `network-info` (`GET https://stat.ripe.net/data/network-info/data.json?resource=<ip>`), reading `data.asns` and `data.prefix`.
2. When the hop address is not globally routable (Requirement 10.8), the adapter shall set `asn: null` and `asnStatus: 'private'` without calling the API.
3. When `data.asns` is empty or the call fails, the adapter shall set `asn: null` and `asnStatus: 'unresolved'`.
4. When `data.asns` has more than one entry, the adapter shall keep all of them in `asns[]` and set `asn` to the first entry.
5. The adapter shall collect the distinct routable hop addresses across all probe results of a measurement, look each one up once, limit concurrent `network-info` calls to 4, and cache each IP result for 24 hours.
6. The enrichment shall carry its own provenance per hop, because it comes from a different API than the traceroute.
7. If enrichment fails for every hop, then the traceroute result shall still be returned.
8. Where the caller sets `initiator: 'user'`, the enrichment calls shall also bypass the fresh cache (Requirement 4.9). Where `initiator` is `'floor'`, the 24 hour cache applies.

### Requirement 13: RIPEstat RPKI validation adapter

**User story:** As a network engineer, I want a correct RFC 6811 verdict with the reason, so that I know what to fix.

#### Acceptance criteria

1. The adapter shall call `GET https://stat.ripe.net/data/rpki-validation/data.json` with the query parameters `resource` (the `AS<digits>` form, which was verified live), `prefix` (canonical CIDR) and `sourceapp=frankenet`.
2. The adapter shall map `data.status` as follows: `valid` to `Valid`/Sealed; `invalid_asn` to `Invalid`/Cursed with cause `unauthorized-origin-asn`; `invalid_length` to `Invalid`/Cursed with cause `max-length-violation`; `unknown` to `NotFound`/Unprotected.
3. If `data.status` is `invalid` with no cause, then the adapter shall return `Invalid` with cause `unspecified`.
4. If `data.status` is any other value, then the adapter shall return a `schema` error and shall not guess a state.
5. The adapter shall return `data.validating_roas` as `{ origin, prefix, maxLength, verdict }[]`, converting `origin` and `max_length` to numbers, so the RPKI Grimoire can compare the announcing origin with the ROA.
6. When the response envelope `status` is `error` or HTTP status is 400, the adapter shall return an `http` error with the first `messages` entry.
7. The adapter shall validate its inputs with the ASN normalizer and CIDR parser and return `invalid-input` without a network call when either fails.
8. The adapter shall never describe router configuration as creating a ROA. Types and comments shall use "ROA at the RIR portal" and "ROV on the router".
9. The RIPEstat adapter shall be the only module in the data layer that produces an `RpkiState` (Valid, Invalid, NotFound). No other adapter shall emit or infer an RFC 6811 state.
10. Where the caller sets `initiator: 'user'`, the adapter shall query live first (Requirement 4.9).

### Requirement 14: IODA adapter

**User story:** As a player on Floor 2, I want real outage events and signals, so that the planchette points at something real.

#### Acceptance criteria

1. In the browser, the adapter shall call IODA through the proxy at `/api/ioda/...`. In Node, the adapter shall call `https://api.ioda.inetintel.cc.gatech.edu/v2/...` directly.
2. The adapter shall provide `getOutageEvents` using `GET /v2/outages/events` with `from`, `until` (Unix seconds), optional `entityType` (`continent`, `country`, `region`, `geoasn`, `asn`), optional `entityCode`, optional `limit` and `overall`.
3. The adapter shall provide `getOutageSummary` using `GET /v2/outages/summary`.
4. The adapter shall provide `getSignals` using `GET /v2/signals/raw/{entityType}/{entityCode}` with `from`, `until`, `datasource` (`bgp` or `ping-slash24`) and optional `maxPoints`.
5. The adapter shall return each signal series as `{ entityType, entityCode, entityName, datasource, from, until, step, nativeStep, values }` with `values` as `(number | null)[]`, preserving `null` gaps.
6. The adapter shall expose a helper that requests both `bgp` and `ping-slash24` over a caller-chosen window for one entity, so the rules engine can compare the recent window with the entity's own baseline.
7. The data layer shall not compute outage verdicts. The Doctor's rules engine (Floor 2 spec) owns that logic.
8. When `data` is an empty array, the adapter shall return an empty list with its provenance, not an error.
9. If the response has a non-null `error` field, then the adapter shall return an `http` error with that message.

### Requirement 15: Netlify proxies

**User story:** As the maintainer, I want the Cloudflare token to stay on the server and IODA calls to be cached, so that nothing secret ships to the browser and limits are respected.

#### Acceptance criteria

1. The repository shall provide a Netlify Function behind `/api/ioda/*` that forwards only these upstream paths: `/v2/outages/events`, `/v2/outages/summary`, `/v2/signals/raw/*`, with the query string unchanged, and returns the upstream body and status.
2. The IODA proxy shall set `Cache-Control: public, max-age=60` on successful responses.
3. If the requested path is not on the allowlist, then the IODA proxy shall return HTTP 404 without contacting the upstream.
4. The repository shall provide a Netlify Function behind `/api/radar-hijacks` that calls `GET https://api.cloudflare.com/client/v4/radar/bgp/hijacks/events` with the header `Authorization: Bearer <token>`, where the token is read from the environment variable `CLOUDFLARE_API_TOKEN`.
5. The repository shall not provide a route-leaks proxy. Only `/api/radar-hijacks` exists.
6. The Radar proxy shall forward only these query parameters: `dateRange`, `dateStart`, `dateEnd`, `per_page`, `page`, `involvedAsn`, `involvedCountry`, `hijackerAsn`, `victimAsn`, `minConfidence`, `maxConfidence`, `sortBy`, `sortOrder`, `eventId`, and shall not forward `format`.
7. The Radar proxy shall set `Cache-Control: public, max-age=300` on successful responses.
8. If `CLOUDFLARE_API_TOKEN` is not set, then the Radar proxy shall return HTTP 503 with `{ "error": "not-configured" }` and shall not call the upstream.
9. The Radar proxy shall never include the token in a response body, response header or log line.
10. The token shall not appear in any file under `src/`, `data/` or `.kiro/`, in `netlify.toml`, or in the git history.
11. During `vite dev`, the IODA calls shall work through a Vite dev server proxy. Radar calls shall work through `netlify dev` or fall back to the ghost chain.
12. The Radar proxy and the Radar adapter shall be built only after the maintainer has created the Cloudflare API token (priority P2). Until then, the data layer shall work without them.

### Requirement 16: Cloudflare Radar adapter

**User story:** As the Finale, I want recent Cloudflare hijack detections, so that a possession can be seeded from real data and shown with an honest label.

#### Acceptance criteria

1. The adapter shall call `/api/radar-hijacks` and parse `result.events[]` into `{ id, confidenceScore, durationSec, hijackerAsn, hijackerCountry, victimAsns, victimCountries, prefixes, minHijackTs, maxHijackTs, isStale, tags }`.
2. The adapter shall parse `result.asn_info[]` into `{ asn, countryCode, orgName }` and attach it to the result.
3. The adapter shall set `detectionLabel: 'Cloudflare hijack detection'` on every event and on the result, and any UI string built from it shall use that label.
4. The data layer shall not define a type for BGP route leaks and shall not call `/radar/bgp/leaks/events`.
5. If the proxy returns HTTP 503 `not-configured`, then the adapter shall return a `not-configured` error and continue down the fallback chain to cached and ghost data.
6. The adapter shall not label a Radar event as Valid, Invalid or NotFound, and shall not expose a field that a rules engine could mistake for an RFC 6811 state.
7. The adapter documentation shall state that a Radar hijack event never satisfies Doctor rule 3 on its own. Only a RIPEstat Invalid (Requirement 13.9) counts as an RFC 6811 Invalid, and the Doctor's rules engine (Floor 2 spec) is responsible for applying rule 3.
8. The Radar adapter shall be built only after the Cloudflare token exists (Requirement 15.12).

### Requirement 17: RIPE RIS Live adapter

**User story:** As the Finale, I want a throttled live BGP stream, so that the monster's chest breathes to real updates without freezing WebGL.

#### Acceptance criteria

1. The adapter shall connect to `wss://ris-live.ripe.net/v1/ws/?client=frankenet`.
2. When the socket opens, the adapter shall send `{ "type": "ris_subscribe", "data": { "host": "rrc00", "type": "UPDATE", "socketOptions": { "acknowledge": true } } }`.
3. When the adapter receives `ris_subscribe_ok`, it shall mark the stream `live`. When it receives `ris_error`, it shall mark the stream `error` and expose the message.
4. The adapter shall write incoming `ris_message` frames into a fixed-capacity ring buffer and shall overwrite the oldest entries when full, counting `received` and `dropped`.
5. The adapter shall expose `readPulse(nowMs)` that returns at most one pulse per 250 ms, so a consumer reads at most 4 pulses per second.
6. The adapter shall parse each pulse lazily, only when `readPulse` returns it.
7. The adapter shall parse `data.path` into `(number | number[])[]` (an array element is an AS_SET) and derive `originAsn` as the last path element when that element is a number, otherwise `null`.
8. The adapter shall not treat `data.origin` (the BGP ORIGIN attribute, for example `IGP`) as an ASN.
9. The adapter shall parse `peer_asn` (a string in the wire format) to a number, and `timestamp` (seconds with a fraction) to epoch milliseconds.
10. When the first connection does not become `live` within the connect timeout, or the socket closes or errors without `close()` being called, or the stream receives no update for 10 seconds while `live` (a stall), the adapter shall start replay mode immediately and shall keep reconnecting in the background with exponential backoff (1 s, 2 s, 4 s, 8 s, then every 15 s, with no attempt limit). When a background reconnect receives `ris_subscribe_ok`, the adapter shall mark the stream `live` and its pulses shall carry badge `LIVE_STREAM` again. After a `ris_error` the adapter shall fall back to replay mode without reconnecting. When the environment has no WebSocket, the adapter shall use replay mode and shall not retry.
11. While in replay mode, the adapter shall emit pulses from the newest bundled `ris-live` snapshot at the original relative timing, each with badge `CACHED_SNAPSHOT` and the snapshot's `capturedAt`. When the ghost event is selected, the badge shall be `HISTORICAL_GHOST`.
12. When `close()` is called, the adapter shall close the socket, cancel timers and reconnects, and release the ring buffer.
13. The adapter shall not use `Math.random`, and shall not synthesize pulses.
14. The adapter shall be the only code that opens a WebSocket to RIS Live.

### Requirement 18: T568B validator

**User story:** As the Prologue puzzle, I want a pure validator for the cable order, so that crimping the wires is judged by one tested function.

#### Acceptance criteria

1. The validator shall define the T568B pin order exactly: pin 1 White/Orange, 2 Orange, 3 White/Green, 4 Blue, 5 White/Blue, 6 Green, 7 White/Brown, 8 Brown.
2. The validator shall define the pairs: pair 1 Blue (pins 4, 5), pair 2 Orange (pins 1, 2), pair 3 Green (pins 3, 6), pair 4 Brown (pins 7, 8).
3. When given an array of 8 known wire colors in the exact T568B order, the validator shall return `{ valid: true, mismatches: [] }`.
4. When given an array that differs from T568B, the validator shall return `{ valid: false, mismatches }`, where each mismatch has `pin`, `expected` and `actual`.
5. If the array does not have 8 entries, has duplicate colors, or contains an unknown color, then the validator shall return `{ valid: false, problems }` with a problem code per case (`wrong-length`, `duplicate`, `unknown-color`) and shall not throw.
6. The validator shall be a pure function in `src/engine/t568b.ts` with no DOM, Three.js or network imports.
7. The module shall expose a constant stating that 1000BASE-T uses all four pairs.

### Requirement 19: Property-based tests

**User story:** As a hackathon judge reading the Kiro write-up, I want property-based tests on the parsers, so that I can see the specs drive real verification.

#### Acceptance criteria

1. The repository shall contain a fast-check test file `src/adapters/__tests__/telemetry.pbt.test.ts` that covers the CIDR parser, the ASN normalizer and the T568B validator.
2. For the ASN normalizer, the tests shall check: any integer in 1 to 4 294 967 295 round-trips through `13335`, `as13335` and `AS13335` style forms with random case and whitespace; any arbitrary string never throws; any string that is accepted yields a number in range and a `display` that normalizes to itself.
3. For the CIDR parser, the tests shall check: arbitrary strings never throw; every generated valid IPv4 and IPv6 prefix parses; `canonical` is idempotent; `canonical` has zero host bits; format then parse round-trips; prefix length above the family maximum is rejected; and the IPv6 `canonical` form equals the form produced by an independent oracle (`node:net` `isIP` for validity, and an RFC 5952 reference formatter written in the test).
4. For the T568B validator, the tests shall check: the canonical order is valid; every non-identity permutation of the 8 colors is invalid with at least 2 mismatches; swapping any two different positions of the canonical order gives exactly 2 mismatches; arrays of any other length, duplicates or unknown colors are invalid with a problem code and never throw.
5. The tests shall run with at least 200 runs per property in CI and print the seed on failure.
6. The save hook `test-adapters-on-save` shall run these tests when a file in `src/adapters/` changes.

### Requirement 20: Zero fake telemetry and module boundaries

**User story:** As the maintainer, I want the data layer to be impossible to misuse, so that no fake number can reach the HUD.

#### Acceptance criteria

1. The `src/adapters/` code shall not contain `Math.random`. A test shall scan the folder and fail if it finds it.
2. Test fixtures shall be real upstream responses saved by a capture script with `source` and `capturedAt`. No fixture shall be hand written.
3. Where a unit test needs an error response or edge case that the real API cannot be made to produce on demand, the test shall build it by mutating a real fixture in code and shall name the mutation in the test title.
4. A test shall scan `src/floors/` and `src/ui/` and fail if it finds `fetch(`, `new WebSocket(` or `XMLHttpRequest`, so that all network calls go through `src/adapters/`.
5. The public barrel `src/adapters/index.ts` shall export the adapters, the types, the normalizers and the ghost loader, and nothing else.
6. When an adapter or a cached payload returns a value of unexpected shape, the parser shall return a `schema` error that names the field path.
7. Where a test exercises generic mechanics only (the local cache, the bundled loader, `resolveTelemetry`), it may use an opaque payload that is not telemetry (for example `{ "payload": "opaque" }`), provided the snapshot `name` starts with `mechanics-` and the payload never passes through an adapter parser. Any test of an adapter shall use a real fixture (criterion 2).
8. The `engines.node` field in `package.json` shall be `>=22`, because the capture scripts use the global `WebSocket`.

## Priorities

The tasks are grouped so that the data layer is useful early and the token-dependent work comes last.

- **P0** (build first): types, timeout and `fetchJson`, local cache, bundled loader, `resolveTelemetry`, ASN, CIDR and domain normalizers, T568B validator, property tests, RIPEstat RPKI adapter, boundaries test. Covers Requirements 1 to 10, 13, 18, 19, 20.
- **P1**: Globalping with hop ASN enrichment, IODA adapter and proxy, RIS Live stream and replay, the `capture-fixtures` script, the Facebook ghost capture. Covers Requirements 7, 11, 12, 14, 15.1 to 15.3, 15.11, 17.
- **P2** (only after a Cloudflare token exists): Radar proxy and adapter. Covers Requirements 15.4 to 15.10, 15.12, 16.

## Out of scope

- The Doctor's rules engine and gothic text bank (Floor 2 spec).
- The MCP server tools (spec `frankenet-mcp`), except that its `capture_ghost_snapshot` tool must write files in the snapshot format defined here.
- Rendering of badges (HUD specs). This spec defines the data and the badge value only.
- Announced-prefix discovery for an ASN-only query (`possessed-utility-mode` will decide whether it needs RIPEstat `announced-prefixes`).
- Exorcism Scroll output (`possessed-utility-mode`).
- BGP route leak data. The Radar leaks endpoint and any leak types are dropped from this spec. If route leaks return later, they need their own requirement.
- Choosing which floor or mode uses the Facebook ghost (Floor 2 and Floor 3 specs decide).
- Applying Doctor rule 3 (Floor 2 spec). The data layer only guarantees that Radar data cannot be mistaken for an RFC 6811 state.
