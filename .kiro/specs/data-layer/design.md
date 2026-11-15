# Data Layer: Design

## 1. Overview

`src/adapters/` is the only place that calls the network. Floors and UI call adapter functions and get a `TelemetryResult<T>`. Each result carries a `Provenance` so the HUD can render a badge without knowing how the data was obtained.

Design priorities, in order (from `product.md`): it always runs, network facts are correct, then speed. That gives four rules:

1. Adapters return a result object. They never throw.
2. Every upstream payload is parsed by a hand-written narrowing function from `unknown`. No `any`, no runtime schema library.
3. Cache and snapshots store the unmodified upstream response (`raw`). Parsing happens on every read, so a stale or hand-edited file that no longer matches the parser is rejected, not trusted.
4. Nothing is invented. When every source fails the adapter says so.

## 2. Verified API facts

Checked on 2026-11-15 against the official docs and by live calls (server `Date` headers confirm the day). Anything marked **not verified live** must be re-checked in the task that builds that adapter.

### 2.1 Globalping (verified: OpenAPI spec at `https://api.globalping.io/v1/spec.yaml`, plus a live traceroute)

| Item | Fact |
|---|---|
| Create | `POST https://api.globalping.io/v1/measurements`, body `{ type, target, locations?, limit?, inProgressUpdates?, timeout?, measurementOptions? }`. Success is **HTTP 202** with `{ id, probesCount }` and a `Location` header. |
| Errors | 400, 403, 422, 429 documented. Error body is `{ error: { type, message }, links }`. |
| Poll | `GET /v1/measurements/{id}`. Docs: wait 500 ms **after** each response, stop when `status` is not `in-progress`. More than 2 requests/s per measurement can trigger a rate limit. |
| Limits | Unauthenticated: 250 tests/hour, 50 probes/measurement. Headers on create (seen live): `X-RateLimit-Limit: 250`, `X-RateLimit-Consumed`, `X-RateLimit-Remaining`, `X-RateLimit-Reset: 3600`. |
| Timeout | Per-test probe timeout is 5 to 30 s. Docs say to allow at least 10 extra seconds client side. This is why the Globalping total budget is 40 s. |
| CORS | `OPTIONS` returns `Access-Control-Allow-Origin: *`, allows `Content-Type` and `Authorization`, and exposes `Location`, `Retry-After` and `X-RateLimit-*`. Direct browser calls work. |
| Traceroute result | `results[].probe` = `{ continent, region, country, state, city, asn, network, latitude, longitude, tags, resolvers }` (this is the **probe's** ASN). `results[].result` = `{ status, rawOutput, resolvedAddress, resolvedHostname, hops[] }`. |
| Hop | `{ resolvedAddress: string \| null, resolvedHostname: string \| null, timings: { rtt: number }[] }`. **There is no ASN per hop.** |
| `* * *` hop | Seen live: `resolvedAddress: null`, `resolvedHostname: null`, `timings: []`. |
| Result `status` | `finished`, `in-progress`, `failed`, `offline`. Failed results carry `failureSource` (experimental). |
| RTT note | Seen live: 2 timings per hop with default options, and non-monotonic RTT (hop 3 at 15 ms, hop 4 at 1.3 ms). The adapter reports what was measured. |

### 2.2 RIPEstat `rpki-validation` (verified live, 4 calls)

`GET https://stat.ripe.net/data/rpki-validation/data.json?resource=<ASN>&prefix=<CIDR>&sourceapp=frankenet`

Response headers include `Access-Control-Allow-Origin: *`. Envelope: `{ messages, see_also, version, data_call_name, data_call_status, cached, query_id, process_time, server_id, build_version, status, status_code, time, data }`.

Real `data` payloads:

```jsonc
// Valid: AS13335, 1.1.1.0/24
{ "resource": "13335", "prefix": "1.1.1.0/24",
  "validating_roas": [{ "origin": "13335", "prefix": "1.1.1.0/24", "validity": "valid", "max_length": 24 }],
  "status": "valid", "validator": "routinator" }

// Invalid, unauthorized origin: AS12345 announcing 1.1.1.0/24
{ "resource": "12345", "prefix": "1.1.1.0/24",
  "validating_roas": [{ "origin": "13335", "prefix": "1.1.1.0/24", "validity": "invalid_asn", "max_length": 24 }],
  "status": "invalid_asn", "validator": "routinator" }

// Invalid, maxLength: AS13335 announcing 1.1.1.0/25 (ROA max_length is 24)
{ "resource": "13335", "prefix": "1.1.1.0/25",
  "validating_roas": [{ "origin": "13335", "prefix": "1.1.1.0/24", "validity": "invalid_length", "max_length": 24 }],
  "status": "invalid_length", "validator": "routinator" }

// NotFound: AS64500, 192.0.2.0/24
{ "resource": "64500", "prefix": "192.0.2.0/24", "validating_roas": [], "status": "unknown", "validator": "routinator" }
```

Facts to note:

- `data.status` is **not** the RFC 6811 word. It is `valid`, `invalid_asn`, `invalid_length` or `unknown`. The adapter maps them (Requirement 13.2).
- `invalid_asn` and `invalid_length` tell us which cause applies (rule 2 of the steering file).
- `data.resource` is digits without `AS`. `origin` and `max_length` types: `origin` is a string, `max_length` is a number. The adapter converts both to numbers.
- Bad input returns **HTTP 400**, envelope `status: "error"`, `messages: [["error", "<text>"]]`, `data: {}`.
- An uncached query took about 6.5 s (`process_time: 6554`). That is why the default timeout is 10 s, not 5 s.

### 2.3 RIPEstat `network-info` (verified live)

`GET https://stat.ripe.net/data/network-info/data.json?resource=154.54.164.233&sourceapp=frankenet` returned `data: { "asns": ["174"], "prefix": "154.48.0.0/12" }`. Used for hop ASN enrichment. `asns` are strings. Same CORS header as above (same service).

### 2.4 IODA v2 (verified: OpenAPI JSON embedded in `https://api.ioda.inetintel.cc.gatech.edu/v2/`, plus live calls)

Paths: `/v2/outages/events`, `/v2/outages/summary`, `/v2/outages/alerts`, `/v2/signals/raw/{entityType}/{entityCode}`, `/v2/signals/events/{entityType}/{entityCode}`, `/v2/entities/query`, `/v2/datasources/`, `/v2/topo/{entityType}`.

- `entityType` enum: `continent`, `country`, `region`, `geoasn`, `asn`. `entityCode` is `US` for a country and `3307` (digits) for an ASN. Comma separates multiple codes.
- `from` and `until` are Unix seconds and required on events, summary and signals.
- Signals `datasource` enum includes `bgp`, `ping-slash24`, `merit-nt`, `gtr`, `gtr-norm`, `gtr-sarima`, `mozilla`, `ping-slash24-latency`, `ping-slash24-loss`. The Doctor needs `bgp` (BGP visibility) and `ping-slash24` (Active Probing).
- **Events response** (live): `{ type: "outages.events", metadata, requestParameters, error, perf, data: [...], copyright }`. An event in `data` is `{ location: "country/CN", start, duration, uncertainty, method: "sarima", datasource: "gtr", status, fraction, score, location_name, overlaps_window }`.
- **Summary response** (live): `data: [{ scores: { overall, "gtr.sarima": n }, event_cnt, entity: { code, name, subnames, type, attrs: { fqid } } }]`. Query `orderBy=score/desc` worked.
- **Signals response** (live): `{ type: "signals", metadata, requestParameters, error, perf, data: [[ series, ... ]] }`. `data` is an array of arrays. A series is `{ entityType, entityCode, entityName, entityFqid, datasource, subtype, from, until, step, nativeStep, values }`. `values` for `bgp` and `ping-slash24` are numbers (AS13335 over 6 h: `bgp` about 5760, `ping-slash24` about 3560 per step). `maxPoints` controls `step` (3600 s with `maxPoints=6` over 6 h; `nativeStep` is 300 s for `bgp` and 600 s for `ping-slash24`). Other datasources nest objects inside `values` (for example `gtr-sarima`). The adapter only parses `bgp` and `ping-slash24`.
- **CORS** (live): a request carrying `Origin: https://example.com` got `Access-Control-Allow-Origin: https://example.com`, so direct browser calls work today. We still proxy (kickoff correction 6) because the bible records flaky headers on errors and heavy queries stall for seconds, and the proxy gives a 60 s edge cache.
- **Empty result warning** (live): `outages/events` for `entityType=asn&entityCode=32934` between 1633340000 and 1633400000 (Oct 4, 2021) returned `data: []`. IODA may not have an event for Facebook in that window. That is why the ghost is built from RIPEstat, and why task P1-18 captures the raw `bgp` and `ping-slash24` signals for `asn/32934` and reports what they show. The `signals/raw` call for that old window has not been tried yet.

### 2.5 RIPE RIS Live (verified live with a Node WebSocket; the manual URL returned a 404 page in this session, so the manual itself was **not** read)

- URL: `wss://ris-live.ripe.net/v1/ws/?client=<name>`.
- Subscribe: `{"type":"ris_subscribe","data":{"host":"rrc00","type":"UPDATE","socketOptions":{"acknowledge":true}}}`.
- Ack (live): `{"type":"ris_subscribe_ok","data":{"subscription":{"host":"rrc00","type":"UPDATE"},"socketOptions":{"includeRaw":false,"acknowledge":true}}}`.
- Update (live):
  `{"type":"ris_message","data":{"timestamp":1794747237.26,"peer":"198.58.198.252","peer_asn":"1403","id":"198.58.198.252-01a1df45838c0001","host":"rrc00.ripe.net","type":"UPDATE","path":[1403,577,1299,24785,198692],"community":[[1403,142]],"origin":"IGP","announcements":[{"next_hop":"198.58.198.252","prefixes":["91.238.154.0/23"]}],"withdrawals":[]}}`
- Withdrawal-only update (live): `"path":[]`, `"announcements":[]`, `"withdrawals":["185.130.103.0/24"]`, no `origin` field.
- Gotchas: `peer_asn` is a **string**. `origin` is the BGP ORIGIN attribute (`IGP`), **not** the origin ASN. The origin ASN is the last element of `path`. The filter value is `rrc00` but messages report `host: "rrc00.ripe.net"`. `timestamp` is float seconds. In one 6 s sample, only the ack had been counted when the counter was printed, so the connect timeout keys on `ris_subscribe_ok`, not on the first update.
- **Verified in task P1-11** (fixture `src/adapters/__fixtures__/ris-live-rrc00-60s.json`, 65 s after the ack on 2026-11-15, 34,925 frames):
  - **AS_SET seen.** 9 of 34,923 updates had a nested array in `path`, and all 9 ended with it (for example `[34927,56655,39647,[16131]]` and `[50628,6453,15412,[1299,3257]]`). The fixture keeps all 9, so tests may claim AS_SET coverage. A path whose last element is an array has `originAsn: null`. An earlier 65 s run (not kept) had 40,365 updates and no nested array, so AS_SET is rare and a short capture can miss it.
  - **`pong` seen.** After a client `{"type":"ping"}` the server answered `{"type":"pong","data":null}` about 250 ms later. The ping was our own test, so the server sends no unsolicited pong.
  - **`ris_error` not seen** in either run. Its shape is still unverified.
  - **Rate:** about 540 updates per second on rrc00 in the kept run (34,923 in 65 s), 619 per second in the earlier run. The 15 s probe before that saw 280 per second. The rate varies a lot, so the ring buffer and throttle must not assume a rate.
  - **Withdrawal-only** updates were 1,381 of 34,923 (4.0%). All have `path: []` and no `origin` field. 65 updates carried both announcements and withdrawals.
  - **`origin` attribute values seen:** `IGP`, `INCOMPLETE`, `EGP` (and absent on withdrawal-only). It is never the origin ASN.
  - **Size:** the full capture is about 15 MB (35,000 updates at about 450 bytes), so the fixture keeps every 40th update, the first 50 withdrawal-only and every nested-path update seen (all 9). The `summary` counts cover every frame. Offsets are the real receive offsets.

### 2.6 Cloudflare Radar (verified from official docs; **not verified live** because it needs a token)

- Base: `https://api.cloudflare.com/client/v4`. Auth: `Authorization: Bearer <token>`. An unauthenticated call returned HTTP 400 `{"success":false,"errors":[{"code":9106,"message":"Missing X-Auth-Key, X-Auth-Email or Authorization headers"}],...}`. No browser CORS use, token stays server side.
- `GET /radar/bgp/hijacks/events`. Query: `dateRange` (`7d`, up to `364d`), `dateStart`, `dateEnd`, `eventId`, `format`, `hijackerAsn`, `involvedAsn`, `involvedCountry`, `maxConfidence`, `minConfidence` (1-4 low, 5-7 mid, 8+ high), `page`, `per_page`, `prefix`, `sortBy` (`ID`, `TIME`, `CONFIDENCE`), `sortOrder`, `victimAsn`.
- Hijack response: `{ result: { asn_info: [{ asn, country_code, org_name }], events: [{ id, confidence_score, duration, event_type, hijack_msgs_count, hijacker_asn, hijacker_country, is_stale, max_hijack_ts, max_msg_ts, min_hijack_ts, on_going_count, peer_asns, peer_ip_count, prefixes, tags: [{ name, score }], victim_asns, victim_countries }], total_monitors }, result_info: { count, page, per_page, total_count }, success }`.
- Route leaks (`/radar/bgp/leaks/events`) are out of scope by decision. No leak types, proxy route or adapter exist in this spec.
- The doc page lists the accepted token permissions as `User Details Read` or `User Details Write`. That looks odd for Radar. Confirm the exact token scope when creating the token (task P2-1).
- Status: P2. Nothing in this section is built until the token exists.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser
    F[Floors / UI] -->|calls| A[Adapters<br/>src/adapters]
    A --> R[resolveTelemetry<br/>fallback chain]
    R --> LS[(localStorage<br/>frankenet:v1:*)]
    R --> BS[Bundled snapshots<br/>data/cache/**/*.json<br/>lazy import.meta.glob]
    R --> GH[Ghost events<br/>data/cache/ghosts/**]
    A -->|direct| GP[Globalping]
    A -->|direct| RS[RIPEstat]
    A -->|wss| RIS[RIS Live]
    A -->|/api/ioda| P1[Netlify fn: ioda]
    A -.->|P2: /api/radar-hijacks| P2[Netlify fn: radar]
  end
  P1 --> IODA[IODA v2]
  P2 -->|Bearer env token| CF[Cloudflare Radar]
  N[normalizers<br/>ASN / CIDR / domain] --> A
  T[t568b.ts<br/>src/engine] -.pure.-> F
```

`resolveTelemetry` is generic and owns the fallback order. Each adapter supplies four things: a `queryKey`, a live fetcher, a `parse(raw)` function and its TTL. RIS Live is a stream, so it has its own small state machine (section 7.6) but reuses the snapshot loader for replay.

## 4. Module layout

```
src/adapters/
  index.ts                  public barrel (adapters, types, normalizers, ghost loader)
  types.ts                  Provenance, Telemetry, TelemetryResult, AdapterError, Result, Attempt
  http/
    timeout.ts              withTimeout(), createDeadline()
    fetchJson.ts            fetchJson() built on withTimeout + AbortController
  cache/
    snapshot.ts             SnapshotFile type, parseSnapshotFile(), snapshotKey()
    localCache.ts           LocalCache over a StorageLike (localStorage or memory)
    bundled.ts              BundledLoader interface
    bundled.vite.ts         browser loader (import.meta.glob, lazy)
    bundled.node.ts         Node loader (node:fs)
    ghosts.ts               listGhostEvents(), loadGhost()
    resolve.ts              resolveTelemetry(): the fallback chain
  normalize/
    asn.ts                  normalizeAsn()
    cidr.ts                 parseCidr(), formatCidr()
    domain.ts               normalizeDomain()
    target.ts               classifyTarget()
    ip.ts                   isGloballyRoutable()
  ripestatRpki.ts           getRpkiValidation()
  ripestatNetworkInfo.ts    lookupAsnForIp()
  globalping.ts             getTraceroute(), prefetchTraceroute()
  ioda.ts                   getOutageEvents(), getOutageSummary(), getSignals(), getOutageSignalPair()
  radar.ts                  getHijackEvents()  (P2, after the token exists)
  risLive.ts                createRisLiveStream()
  context.ts                AdapterContext, createDefaultContext()
  __tests__/
    telemetry.pbt.test.ts   fast-check: CIDR, ASN, T568B
    *.test.ts               unit tests per module
    boundaries.test.ts      no Math.random, no network outside adapters
  __fixtures__/             real captured responses (see 9.3)
src/engine/
  t568b.ts                  pure T568B validator
netlify/functions/
  ioda.ts                   /api/ioda/*
  radar.ts                  /api/radar-hijacks only (P2)
data/cache/                 snapshots (see 6.2)
scripts/
  capture-fixtures.mjs      writes real fixtures for tests (RPKI cases in P0, the rest in P1)
  capture-ghosts.mjs        existing; extended for ghost events (task P1-17)
```

The T568B validator lives in `src/engine/` because it is game logic, not network code (decision confirmed). Its property tests live in `src/adapters/__tests__/telemetry.pbt.test.ts` so the existing `test-adapters-on-save` hook and the bible's file path both work.

## 5. Core types

```ts
// src/adapters/types.ts
export type ProvenanceBadge = 'LIVE_STREAM' | 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';

export interface GhostEventRef {
  readonly id: string;           // 'facebook-2021-10-04'
  readonly title: string;
  readonly occurredAt: string;   // ISO 8601 UTC
}

export interface Provenance {
  readonly badge: ProvenanceBadge;
  readonly source: string;       // URL or API name
  readonly capturedAt: string;   // ISO 8601 UTC, ends with 'Z'
  readonly ghostEvent?: GhostEventRef;   // present iff badge === 'HISTORICAL_GHOST'
}

export interface Telemetry<T> {
  readonly value: T;
  readonly provenance: Provenance;
}

export type AdapterErrorKind =
  | 'invalid-input' | 'timeout' | 'network' | 'http' | 'rate-limited'
  | 'parse' | 'schema' | 'not-configured' | 'unavailable';

export interface AdapterError {
  readonly kind: AdapterErrorKind;
  readonly message: string;
  readonly source?: string;
  readonly status?: number;
  readonly retryAfterSeconds?: number;
  readonly path?: string;        // field path for 'schema' errors, e.g. 'data.validating_roas[0].origin'
  readonly aborted?: boolean;
}

/** Who asked. 'user' means a person typed or clicked (possessed-utility-mode, Finale live search). */
export type Initiator = 'user' | 'floor';

/** Options every adapter function accepts. */
export interface CommonOptions {
  readonly initiator?: Initiator;      // default 'floor'
  readonly preferLive?: boolean;       // default: true when initiator === 'user', else false
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly ghostEvent?: string;
}

export type AttemptStep = 'fresh-cache' | 'live' | 'stale-cache' | 'bundled' | 'ghost';
export interface Attempt {
  readonly step: AttemptStep;
  readonly outcome: 'hit' | 'miss' | 'error' | 'skipped';
  readonly error?: AdapterError;
}

export type TelemetryResult<T> =
  | { readonly ok: true;  readonly telemetry: Telemetry<T>; readonly attempts: readonly Attempt[] }
  | { readonly ok: false; readonly error: AdapterError;     readonly attempts: readonly Attempt[] };

// For pure parsers and normalizers
export type Result<T, E = { code: string; message: string }> =
  | { readonly ok: true;  readonly value: T }
  | { readonly ok: false; readonly error: E };
```

`TelemetryResult` is a discriminated union, so a caller cannot read `telemetry` without checking `ok`.

## 6. Cache layer

### 6.1 localStorage

- Key: `frankenet:v1:<adapterId>:<queryKey>`. `queryKey` is a stable string built from normalized inputs, for example `AS13335|1.1.1.0/24`.
- Value: `{ source, capturedAt, raw }`.
- `StorageLike` is the minimal interface (`getItem`, `setItem`, `removeItem`, `key`, `length`). `createLocalCache()` uses `globalThis.localStorage` inside a try/catch (access itself can throw in private mode) and falls back to a `Map`-backed implementation.
- Quota: on `setItem` failure, collect `frankenet:v1:` keys, sort by `capturedAt` ascending, remove up to 10, retry once, then drop the write.
- Corrupt entry: delete and count as a miss.

| Adapter id | Fresh TTL | Notes |
|---|---|---|
| `ripestat-rpki` | 10 min | RPKI changes slowly. RIPEstat also caches server side. |
| `ripestat-network-info` | 24 h | IP to ASN changes slowly. |
| `ioda` | 60 s | Matches the proxy edge cache. |
| `radar` | 5 min | Matches the proxy edge cache. |
| `globalping` | 15 min | Protects the 250 tests/hour limit. |

A fresh hit is served as `CACHED_SNAPSHOT` with the original `capturedAt`. The badge stays honest even when the network was up.

**Who skips the fresh cache (decision confirmed):**

- `initiator: 'user'` (possessed-utility-mode checks, the Finale live search) implies `preferLive: true`. The caller can still pass `preferLive: false` explicitly.
- `initiator: 'floor'` (the default) uses the fresh TTL above. Globalping on floors therefore keeps its 15 minute cache, and the Prologue prefetch plus Floor 1 entry make one measurement.
- A user-initiated Globalping call costs one of the 250 unauthenticated measurements per hour. The result exposes `rateLimitRemaining` so the UI can warn before it runs out. When the live call fails or is rate limited, the chain continues as normal and the badge shows what the user actually got.

### 6.2 Bundled snapshots (`data/cache/`)

```
data/cache/
  ripestat/       2026-11-15T12-00-00Z__ripestat-rpki-AS13335.json
  globalping/     ...__globalping-traceroute-one.one.one.one.json
  ioda/           ...__ioda-outage-events-24h.json
  radar/          ...__radar-hijacks-7d.json
  ris-live/       ...__ris-live-rrc00-sample.json
  ghosts/
    nightly/                       (existing script output, CACHED_SNAPSHOT)
    facebook-2021-10-04/
      manifest.json                { id, title, occurredAt, snapshots: [name, ...] }
      ...__ghost-facebook-2021-10-04-ripestat-routing-history-AS32934.json   (RIPEstat, required)
      ...__ghost-facebook-2021-10-04-ioda-signals-asn-32934-bgp.json         (IODA, only if non-empty)
      ...__ghost-facebook-2021-10-04-ioda-signals-asn-32934-ping-slash24.json (IODA, only if non-empty)
```

The exact RIPEstat data calls are chosen in task P1-16 after looking at what the API returns (the `routing-history` call returned a large payload on 2026-11-15, and the `bgp-updates` probe I tried returned almost nothing). The IODA signals use `from=1633348800` and `until=1633402800` (2021-10-04T12:00:00Z to 2021-10-05T03:00:00Z). The manifest describes the event. It does not say which floor uses it.

Snapshot file:

```ts
export interface SnapshotFile {
  readonly name: string;                         // adapter-defined, e.g. 'ripestat-rpki-AS13335'
  readonly source: string;                       // exact URL requested
  readonly capturedAt: string;                   // ISO 8601 UTC
  readonly provenance: 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';
  readonly raw: unknown;                         // untouched upstream body
  readonly schemaVersion?: 1;
  readonly httpStatus?: number;
}
```

This matches the shape `scripts/capture-ghosts.mjs` already writes (`source`, `capturedAt`, `provenance`, `raw`), plus `name`. The existing script puts the name in the file name (`<stamp>__<name>.json`), so the loader reads `name` from the file if present and otherwise from the part after `__` in the file name. Existing nightly files therefore load without edits.

Each adapter defines how its `queryKey` maps to a snapshot `name`, for example `ripestat-rpki-${asnDigitsWithAS}` for RPKI. A query with no snapshot of that exact name is a miss. The loader never returns "the closest" snapshot (Requirement 4.7).

**BundledLoader interface**

```ts
export interface BundledLoader {
  find(name: string): Promise<SnapshotFile | null>;                 // newest capturedAt wins
  listGhostEvents(): Promise<readonly GhostManifest[]>;
  findGhost(eventId: string, name: string): Promise<SnapshotFile | null>;
}
```

- `bundled.vite.ts` uses `import.meta.glob('../../../data/cache/**/*.json')` (lazy, one chunk per file) and picks files by name. Vite 8 supports `import.meta.glob`; confirm in task P0-7.
- `bundled.node.ts` walks `data/cache` with `node:fs/promises`.
- Both parse with `parseSnapshotFile` and return `null` on any problem.

### 6.3 `resolveTelemetry`

```ts
export interface ResolveSpec<T> {
  adapterId: string;
  queryKey: string;
  snapshotName: string;                         // for bundled lookup
  ghost?: { eventId: string; snapshotName: string };
  freshTtlMs: number;
  source: string;                               // URL shown in provenance when live
  fetchLive(signal: AbortSignal): Promise<Result<{ raw: unknown; receivedAt: string }, AdapterError>>;
  parse(raw: unknown): Result<T, AdapterError>;
  timeoutMs: number;
  initiator?: Initiator;                        // 'user' implies preferLive unless preferLive === false
  preferLive?: boolean;
}
export function resolveTelemetry<T>(spec: ResolveSpec<T>, ctx: AdapterContext): Promise<TelemetryResult<T>>;
```

Algorithm:

1. Unless `preferLive`, read localStorage. If present, fresh (`now - capturedAt < freshTtlMs`) and `parse` succeeds, return it as `CACHED_SNAPSHOT`. Record the attempt.
2. `fetchLive` with `withTimeout`. If it succeeds and `parse` succeeds, write `{source, capturedAt: receivedAt, raw}` to localStorage and return `LIVE_STREAM`. A parse failure is recorded as a `schema` attempt and the chain continues. A payload that fails to parse is **not** cached.
3. Candidates: the stale localStorage entry and `bundled.find(snapshotName)`. Parse each, drop failures, pick the newest `capturedAt`, return as `CACHED_SNAPSHOT`.
4. If `spec.ghost` is set, `bundled.findGhost(...)`. Parse and return as `HISTORICAL_GHOST` with the event reference from the manifest.
5. Return `{ ok: false, error: { kind: 'unavailable', ... }, attempts }`. The `error` for the whole call is `unavailable`, and the per-step errors are in `attempts`. If the only failure was invalid input, the adapter returns `invalid-input` before calling `resolveTelemetry`.

Each step is wrapped in `try/catch` that converts an unexpected exception into an `AdapterError`, so a bug inside one step still cannot reach the player.

### 6.4 Context and test seams

```ts
export interface AdapterContext {
  fetch: typeof fetch;
  now: () => Date;
  cache: LocalCache;
  bundled: BundledLoader;
  webSocket?: (url: string) => WebSocketLike;
  env: 'browser' | 'node';
  iodaBase: string;       // '/api/ioda' in browser, 'https://api.ioda...' in node
  radarBase: string;      // '/api/radar-hijacks' base in browser; node uses the proxy URL from env or reports not-configured
}
export function createDefaultContext(): AdapterContext;
```

Tests build a context with a fake `fetch`, a fixed clock, a memory cache and an in-memory `BundledLoader`. The fake `fetch` serves **real fixtures** for adapter tests (section 9.5). Mechanics tests use opaque payloads (requirement 20.7).

## 7. Adapters

### 7.1 Timeout wrapper

```ts
export async function withTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  parent?: AbortSignal,
): Promise<Result<T, AdapterError>>
```

- One `AbortController`. A `setTimeout` aborts it with a `timeout` marker. A listener on `parent` aborts with an `aborted` marker. A `finally` clears the timer and removes the listener.
- `AbortError` thrown by `fetch` is mapped using the marker: `timeout` or `network` + `aborted: true`.
- Any other thrown error maps to `network` (browsers hide CORS and DNS failures behind a generic `TypeError`, so we cannot tell them apart and do not pretend to).

`fetchJson(url, init, { timeoutMs, signal })` calls `fetch` inside `withTimeout`, then:

- HTTP 429 returns `rate-limited` with `retryAfterSeconds` from `Retry-After`, else `X-RateLimit-Reset`.
- Other non-2xx returns `http` with `status`, keeping the parsed JSON body when there is one so the adapter can read upstream messages.
- Invalid JSON returns `parse`.
- Success returns `{ json: unknown, status, headers }` (headers as a lowercase map of the few we use).

### 7.2 RIPEstat RPKI

```ts
export type RpkiState = 'Valid' | 'Invalid' | 'NotFound';
export type RpkiGameLabel = 'Sealed' | 'Cursed' | 'Unprotected';
export type InvalidCause = 'unauthorized-origin-asn' | 'max-length-violation' | 'unspecified';

export interface RoaRecord {
  readonly origin: number;
  readonly prefix: string;
  readonly maxLength: number;
  readonly verdict: 'valid' | 'invalid_asn' | 'invalid_length';
}
export interface RpkiValidation {
  readonly asn: number;
  readonly prefix: string;             // canonical, as queried
  readonly state: RpkiState;
  readonly gameLabel: RpkiGameLabel;   // 1:1 with state
  readonly invalidCause?: InvalidCause;
  readonly roas: readonly RoaRecord[];
  readonly validator: string;
}
export function getRpkiValidation(
  input: { asn: string | number; prefix: string },
  opts?: CommonOptions,
  ctx?: AdapterContext,
): Promise<TelemetryResult<RpkiValidation>>;
```

`getRpkiValidation` is the only function in the data layer that returns an `RpkiState`. Nothing else (Radar included) may emit Valid, Invalid or NotFound.

Status mapping table (one place, one test):

| `data.status` | `state` | `gameLabel` | `invalidCause` |
|---|---|---|---|
| `valid` | Valid | Sealed | none |
| `invalid_asn` | Invalid | Cursed | `unauthorized-origin-asn` |
| `invalid_length` | Invalid | Cursed | `max-length-violation` |
| `invalid` | Invalid | Cursed | `unspecified` |
| `unknown` | NotFound | Unprotected | none |
| anything else | schema error | | |

`invalid` with `unspecified` is defensive: it was not seen live. The UI must show "cause not reported" for it, not a guess.

For `invalid_asn`, `validating_roas` lists the ROA(s) that cover the prefix, with the ROA's authorized `origin`. The queried origin is `data.resource`. The Grimoire compares the two.

Query key: `AS<digits>|<canonical prefix>`. Snapshot name: `ripestat-rpki-AS<digits>` (matches the existing nightly script, which keys by ASN only; the loader additionally checks that the snapshot's `data.prefix` equals the requested prefix, otherwise it is a miss, per Requirement 4.7). The `parse` function receives the requested ASN and prefix and rejects a payload whose `resource` or `prefix` differs.

### 7.3 Hop ASN lookup

`lookupAsnForIp(ip)` calls `network-info` through `resolveTelemetry` (adapter id `ripestat-network-info`, TTL 24 h) and returns `{ asns: number[], prefix: string | null }`. `getTraceroute` collects the distinct, globally routable hop addresses across **all** probe results of the measurement (probes in the same region share many transit hops, so this saves calls), and runs a pool of 4 workers over them. Each hop gets `asn`, `asns`, `asnStatus` (`resolved`, `private`, `unresolved`) and `asnProvenance`.

### 7.4 Globalping

```ts
export interface TraceHop {
  readonly index: number;                  // 1-based, equals the TTL
  readonly address: string | null;
  readonly hostname: string | null;
  readonly rttMs: readonly number[];
  readonly rttAvgMs: number | null;
  readonly rttMinMs: number | null;
  readonly rttMaxMs: number | null;
  readonly timedOut: boolean;              // '* * *'
  readonly asn: number | null;
  readonly asns: readonly number[];
  readonly asnStatus: 'resolved' | 'private' | 'unresolved';
  readonly asnProvenance?: Provenance;
}
export interface ProbeInfo {
  readonly continent: string;
  readonly country: string;
  readonly state: string | null;
  readonly city: string;
  readonly asn: number;                     // the PROBE's ASN, not a hop's
  readonly network: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly tags: readonly string[];
}
/** One probe's traceroute. Floor 1 renders one corridor per ProbeTrace. */
export interface ProbeTrace {
  readonly probe: ProbeInfo;
  readonly status: 'finished' | 'failed' | 'offline' | 'in-progress';
  readonly resolvedAddress: string | null;
  readonly hops: readonly TraceHop[];       // empty when status is not 'finished'
  readonly rawOutput: string;
}
export interface TracerouteMeasurement {
  readonly measurementId: string;
  readonly target: string;
  readonly status: 'finished' | 'in-progress';
  readonly probesCount: number;
  readonly createdAt: string;
  readonly results: readonly ProbeTrace[];  // ALL probes, in the API's order
  readonly rateLimitRemaining: number | null;
}
export interface TracerouteQuery {
  readonly target: string;                  // domain or IP, via classifyTarget
  readonly locations?: readonly { country?: string; asn?: number; city?: string; magic?: string }[];
  readonly limit?: number;                  // probes, 1..50 unauthenticated
  readonly protocol?: 'ICMP' | 'TCP' | 'UDP';
  readonly ipVersion?: 4 | 6;
}
export function getTraceroute(q: TracerouteQuery, opts?: CommonOptions, ctx?: AdapterContext):
  Promise<TelemetryResult<TracerouteMeasurement>>;
export function prefetchTraceroute(q: TracerouteQuery, opts?: CommonOptions, ctx?: AdapterContext): void;
```

The query key is `target|protocol|ipVersion|limit|<locations sorted and JSON-encoded>`, so a prefetch with the same query is joined and a different probe set is not.

Every entry of the API's `results[]` becomes a `ProbeTrace`. A probe that failed or is offline stays in `results[]` with its status, an empty `hops` array and its `rawOutput`. The adapter returns an `ok` result as long as the measurement itself is well formed, because the other probes still have usable corridors. A `finished` measurement with an empty `results[]` is a `schema` error.

Flow inside `fetchLive`:

1. Validate `target` with `classifyTarget` (domain or IP).
2. `POST` create. 202 gives `{ id, probesCount }`.
3. Loop: `GET /v1/measurements/{id}`; if `status === 'in-progress'`, `await sleep(500)` **after** the response, repeat; otherwise stop. Total time is bounded by the Globalping total timeout through the same `AbortSignal`.
4. Return the final measurement body as `raw`.

`parse(raw)` maps **every** entry of `results[]` to a `ProbeTrace` (the earlier draft read only the first). Hop mapping: `timings.length === 0` implies `timedOut: true` and null RTTs. Otherwise `rttAvgMs` is the mean of the timings rounded to 0.1 ms, and min and max are exact. The mean is a display summary, and `rttMs[]` keeps every packet.

For the cached form, `raw` is the final measurement body, so enrichment is **not** part of `raw`. Enrichment runs after `resolveTelemetry` returns, on every path (live, cached, bundled, ghost), and the enrichment result has its own provenance. This keeps snapshots equal to what the API returned.

`prefetchTraceroute(query)` stores the in-flight promise in a module-level `Map<queryKey, Promise<TelemetryResult<TracerouteMeasurement>>>`. A later `getTraceroute` with the same query returns the same promise. The entry is deleted when it settles with failure, so a retry is possible.

Default target for the Floor 1 prefetch is chosen by the Floor 1 spec. The data layer takes the target as input.

### 7.5 IODA

```ts
export interface IodaEvent {
  readonly entityType: string;           // from location 'country/CN'
  readonly entityCode: string;
  readonly locationName: string;
  readonly startUnix: number;
  readonly durationSec: number;
  readonly datasource: string;
  readonly method: string;
  readonly score: number;
  readonly status: number;
  readonly fraction: number | null;
  readonly overlapsWindow: boolean;
}
export interface IodaSeries {
  readonly entityType: string;
  readonly entityCode: string;
  readonly entityName: string;
  readonly datasource: 'bgp' | 'ping-slash24';
  readonly fromUnix: number;
  readonly untilUnix: number;
  readonly stepSec: number;
  readonly nativeStepSec: number;
  readonly values: readonly (number | null)[];
}
```

- `getOutageEvents`, `getOutageSummary`, `getSignals(entityType, entityCode, { from, until, datasource, maxPoints })`.
- `getOutageSignalPair(entity, window)` runs two `getSignals` calls (`bgp`, `ping-slash24`) and returns both series. It is a convenience for the rules engine and applies no thresholds.
- The signal series carries the entity's own history, so the rules engine can compare a recent window with the entity's baseline (steering rule: baseline, not absolute values). A caller asks for a window longer than the recent slice (for example 7 days with `maxPoints`) and splits it. That split is the rules engine's job.
- URL building: `${ctx.iodaBase}/v2/outages/events?from=..&until=..`. In the browser `iodaBase` is `/api/ioda`, so the full path is `/api/ioda/v2/outages/events`. The proxy strips the `/api/ioda` prefix.
- Error handling: HTTP errors, then a non-null `error` field in the body, then shape checks.
- Snapshot names: `ioda-outage-events-24h` (existing script), `ioda-signals-<entityType>-<entityCode>-<datasource>`.

### 7.6 RIS Live

```ts
export interface RisUpdate {
  readonly timestampMs: number;
  readonly peerIp: string;
  readonly peerAsn: number;
  readonly host: string;                       // 'rrc00.ripe.net'
  readonly id: string;
  readonly path: readonly (number | readonly number[])[];
  readonly originAsn: number | null;           // last path element when it is a plain number
  readonly announced: readonly string[];       // flattened announcements[].prefixes
  readonly withdrawn: readonly string[];
  readonly communities: readonly (readonly number[])[];
}
export type RisStatus = 'idle' | 'connecting' | 'live' | 'error' | 'replay' | 'closed';
export interface RisPulse { readonly update: RisUpdate; readonly provenance: Provenance }
export interface RisLiveStream {
  start(): void;
  readPulse(nowMs: number): RisPulse | null;   // at most one per 250 ms
  status(): RisStatus;
  lastError(): string | null;                  // ris_error message, why replay has no data, or a ghost fallback notice
  stats(): { received: number; dropped: number; replayed: number; reconnects: number; malformed: number; slowPathParses: number };
  close(): void;
}
export function createRisLiveStream(opts?: { ghostEvent?: string; capacity?: number }, ctx?: AdapterContext): RisLiveStream;
// A stream is not a one-shot query, so 'initiator' and the fresh cache do not apply to it.
```

State machine:

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> connecting: start()
  connecting --> live: ris_subscribe_ok
  connecting --> replay: first failure (close, error or 8 s without an ack)
  live --> replay: unexpected close or stall (10 s without an update)
  replay --> live: ris_subscribe_ok on a background reconnect
  replay --> replay: reconnect attempt fails (backoff 1, 2, 4, 8 s, then every 15 s)
  live --> error: ris_error
  connecting --> error: ris_error
  error --> replay: next tick, no reconnect
  connecting --> closed: close()
  live --> closed: close()
  replay --> closed: close()
```

**Failover.** The first failed connect, an unexpected close, or a stall starts replay immediately. Pulses are then `CACHED_SNAPSHOT` (or `HISTORICAL_GHOST`) with the snapshot's `capturedAt`. While in replay the stream keeps reconnecting in the background with exponential backoff (1 s, 2 s, 4 s, 8 s, then every 15 s, with no attempt limit). The status stays `replay` during an attempt. When a background attempt receives `ris_subscribe_ok`, the status becomes `live` and pulses switch to `LIVE_STREAM`. A later outage starts replay again from the beginning of the sample. A `ris_error` is a rejection, so it falls back to replay without reconnecting. With no WebSocket in the environment the stream goes to replay and does not retry.

- **Ring buffer**: fixed-capacity array of raw message strings (default 256), head/tail indexes, overwrite oldest, `dropped++`. Parsing is lazy in `readPulse`, so a 1000 msg/s firehose costs one string store per message and at most 4 parses per second. Malformed frames are skipped and counted, not thrown.
- **Throttle**: `readPulse(nowMs)` returns `null` if `nowMs - lastPulseMs < 250`. When it returns a pulse it takes the **newest** buffered message, not the oldest, so the chest follows the present instead of lagging behind a backlog, and it clears the older entries it skipped (counted as `dropped`).
- **Replay**: the adapter loads the newest bundled `ris-live` snapshot (or the ghost event's) whose `raw` is an array of captured `ris_message` frames with their relative offsets, and emits them on the same 250 ms throttle using their recorded relative timing. The badge is `CACHED_SNAPSHOT` (or `HISTORICAL_GHOST`, only with a manifest). A sampled replay carries `provenance.note` saying so. Replay loops, and the replay data is loaded once and kept until `close()`. No RIS Live ghost file is shipped: RIS Live only streams the present, so a ghost would have to be converted from a real archive by a script that is not part of this spec. The ghost lookup stays in the code (snapshot name `ghost-<eventId>-ris-live`) and is tested with a snapshot constructed inside the test files only.
- **Stall watchdog**: no update for 10 s while `live` counts as a dead connection and starts replay.
- **Connect timeout** is 8 s measured to `ris_subscribe_ok`, not to socket open.
- **Close**: removes handlers, closes the socket, clears timers, nulls the buffer. Calling `close()` twice is safe. The Finale must call it on unmount (steering `threejs-conventions` rule 5).
- **Provenance of a live pulse**: `LIVE_STREAM`, `source: 'wss://ris-live.ripe.net/v1/ws/'`, `capturedAt` from the message timestamp converted to ISO UTC.
- The WebSocket factory is injected through the context, so tests use a fake socket that replays real captured frames.

### 7.7 Cloudflare Radar

```ts
export interface RadarHijackEvent {
  readonly id: number;
  readonly confidenceScore: number;
  readonly durationSec: number;
  readonly hijackerAsn: number;
  readonly hijackerCountry: string;
  readonly victimAsns: readonly number[];
  readonly victimCountries: readonly string[];
  readonly prefixes: readonly string[];
  readonly minHijackTs: string;
  readonly maxHijackTs: string;
  readonly isStale: boolean;
  readonly tags: readonly { name: string; score: number }[];
}
export interface RadarAsnInfo { readonly asn: number; readonly countryCode: string; readonly orgName: string }
export interface RadarHijackResult {
  readonly detectionLabel: 'Cloudflare hijack detection';   // constant, shown to the player
  readonly events: readonly RadarHijackEvent[];             // each event also has detectionLabel
  readonly asnInfo: readonly RadarAsnInfo[];
}
```

Each `RadarHijackEvent` also carries `readonly detectionLabel: 'Cloudflare hijack detection'`.

Calls go to the proxy, so there is no token in client code. A proxy response of 503 `{error:'not-configured'}` becomes an `AdapterError` of kind `not-configured`. There is one function, `getHijackEvents`. Route leaks are out of scope (decision).

**Radar and Doctor rule 3 (decision confirmed).** Only a RIPEstat Invalid counts as an RFC 6811 Invalid. A Radar hijack event is a Cloudflare detection of a suspicious origin or path. It never satisfies Doctor rule 3 on its own, and the Radar types contain no field named `state`, `rpki`, `valid` or `invalid`, so a rules engine cannot mistake one for an RPKI state. `getRpkiValidation` is the only producer of `RpkiState`. The Floor 2 spec applies rule 3.

## 8. Netlify proxies

`netlify.toml` additions:

```toml
[[redirects]]
  from = "/api/ioda/*"
  to = "/.netlify/functions/ioda/:splat"
  status = 200

[[redirects]]
  from = "/api/radar-hijacks"
  to = "/.netlify/functions/radar"
  status = 200
  # P2 only, added after the Cloudflare token exists. There is no radar-leaks route.
```

The IODA redirect is P1. The Radar redirect is P2.

**`netlify/functions/ioda.ts`**: reads the splat path and query string, checks the path against an allowlist regex (`^/v2/(outages/(events|summary)|signals/raw/[a-z]+/[A-Za-z0-9,_-]+)$`), calls `https://api.ioda.inetintel.cc.gatech.edu` with `fetch` and an 11 s abort, returns upstream status and body with `Content-Type: application/json` and `Cache-Control: public, max-age=60` on 2xx. A path outside the allowlist returns 404. Upstream timeout returns 504 `{error:'upstream-timeout'}`.

**`netlify/functions/radar.ts`**: reads `process.env.CLOUDFLARE_API_TOKEN`. Missing token returns 503 `{error:'not-configured'}` before any upstream call. Otherwise it builds the upstream URL for `/radar/bgp/hijacks/events` from an allowlist of query parameters (Requirement 15.6), sends `Authorization: Bearer ...` and returns the upstream status and JSON with `Cache-Control: public, max-age=300` on 2xx. It never logs headers or the token, and error bodies from Cloudflare are passed through only as `{error:'upstream-error', status}`.

**Local dev**: `vite.config.ts` gets `server.proxy` for `/api/ioda` to `https://api.ioda.inetintel.cc.gatech.edu` (path rewritten to strip `/api/ioda`). Radar needs the token, so it is exercised with `netlify dev`. Without it, the adapter gets 404 from Vite and continues down the fallback chain, which is the behavior we want a judge to see.

The proxies are small enough to unit test by importing the handler and passing a fake `fetch`.

## 9. Normalizers, T568B and tests

### 9.1 ASN normalizer

```ts
export interface NormalizedAsn { readonly asn: number; readonly display: string; readonly digits: string }
export function normalizeAsn(input: string): Result<NormalizedAsn>;
```

Algorithm: trim; match `/^(?:as)?(\d{1,10})$/i`; reject asdot and spaces by virtue of the pattern; `Number(digits)`; reject 0 and values above 4 294 967 295; `digits = String(asn)` (strips leading zeros); `display = 'AS' + digits`. Reason codes: `empty`, `format`, `zero`, `out-of-range`.

### 9.2 CIDR parser

```ts
export interface ParsedCidr {
  readonly family: 4 | 6;
  readonly address: bigint;       // address with host bits as supplied
  readonly network: bigint;       // address with host bits cleared
  readonly length: number;
  readonly canonical: string;     // network address / length, RFC 5952 for IPv6
  readonly hostBitsSet: boolean;
  readonly implicitHost: boolean; // input had no '/len'
}
export function parseCidr(input: string): Result<ParsedCidr>;
export function formatCidr(p: { family: 4 | 6; network: bigint; length: number }): string;
```

IPv4: split on `.`, exactly 4 decimal groups `^(0|[1-9]\d{0,2})$`, each at most 255, pack to a 32-bit number as `bigint`.

IPv6 (own parser, no `URL` or `net` in production code): reject `%`. If the last group contains `.`, parse it as IPv4 and replace it with two 16-bit groups. Split on `::` (at most one occurrence). Each group is 1 to 4 hex digits. Without `::` there must be exactly 8 groups. With `::` there must be at most 7 groups, and the gap is filled with zero groups. Pack to a 128-bit `bigint`.

Formatting IPv6 (RFC 5952): split into 8 groups, lowercase hex without leading zeros, find the longest run of zero groups with length at least 2 (first one on a tie), replace it with `::`. IPv4-mapped addresses (`::ffff:0:0/96`) are formatted with a dotted tail per RFC 5952 section 5 (`::ffff:192.0.2.1`). Every other address, including IPv4-compatible `::1.2.3.4` (printed `::102:304`), is pure hex.

Host bits: `network = address & mask`, where `mask` has the top `length` bits set. `hostBitsSet = address !== network`.

### 9.3 Domain normalizer and classifier

`normalizeDomain` strips an optional scheme and anything after the first `/`, `?`, `#`, then an optional `:port`, trailing dot, lowercases, then converts with `new URL('http://' + host).hostname` inside a `try` (punycode). It then applies the label rules from Requirement 10.3 and 10.4. `classifyTarget` tries `normalizeAsn`, then `parseCidr` (which accepts bare IPs), then `normalizeDomain`. Order matters: `13335` is an ASN, and `1.2.3.4` is an IP, not a domain.

`isGloballyRoutable(ip)` uses `parseCidr` internally and checks the IANA special-purpose ranges that matter here: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`, and for IPv6 `::/128`, `::1/128`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`. It is used only to decide whether to spend a `network-info` call, so a wrong "routable" costs one wasted call and a wrong "private" would hide an ASN. The list errs toward "routable" for anything not listed.

### 9.4 T568B

```ts
export const T568B_ORDER = ['white-orange','orange','white-green','blue','white-blue','green','white-brown','brown'] as const;
export type WireColor = typeof T568B_ORDER[number];
export const T568B_PAIRS = { 1: { color: 'blue', pins: [4, 5] }, 2: { color: 'orange', pins: [1, 2] },
                             3: { color: 'green', pins: [3, 6] }, 4: { color: 'brown', pins: [7, 8] } } as const;
export const GIGABIT_1000BASE_T_PAIRS_USED = 4;
export type T568BProblem = 'wrong-length' | 'duplicate' | 'unknown-color';
export function validateT568B(order: readonly string[]):
  | { valid: true; mismatches: [] }
  | { valid: false; mismatches: { pin: number; expected: WireColor; actual: WireColor }[]; problems: [] }
  | { valid: false; problems: T568BProblem[]; mismatches: [] };
```

The result is a union so a caller sees either a mismatch list (a real 8-wire permutation that is wrong) or structural problems. `problems` are reported with every applicable code, not just the first.

### 9.5 Test plan

**Property tests** (`src/adapters/__tests__/telemetry.pbt.test.ts`, fast-check, `numRuns: 200`, seed printed on failure):

| Subject | Property |
|---|---|
| ASN | For `n` in 1..4294967295 and any case/whitespace/prefix combination, `normalizeAsn` returns `asn === n` and `display === 'AS' + n`. |
| ASN | For `fc.string()` and `fc.fullUnicodeString()`, `normalizeAsn` never throws. Accepted results are in range and `normalizeAsn(display)` equals the same value. |
| ASN | `0`, `4294967296` and any string with a non-digit are rejected. |
| CIDR | For arbitrary strings, `parseCidr` never throws. |
| CIDR | For generated IPv4 `(a,b,c,d,len)` and IPv6 (8 groups with random zero runs, random `::` compression, random upper/lower case, with and without embedded IPv4 tail), `parseCidr` succeeds. |
| CIDR | `parseCidr(p.canonical)` has equal `canonical`, `hostBitsSet === false`, and `network & ~mask === 0`. |
| CIDR | `formatCidr` then `parseCidr` gives equal `network` and `length`. |
| CIDR | `len` above the family max (33 and up for v4, 129 and up for v6), negative, fractional or non-numeric `len` is rejected. |
| CIDR | IPv4 octet with a leading zero or above 255 is rejected. |
| CIDR | Oracle: for generated IPv6 text, `net.isIPv6(text)` agrees with `parseCidr(text + '/64').ok`; and the `canonical` address equals an RFC 5952 reference implementation written in the test file (independent code, not imported from `src/`). |
| T568B | `validateT568B(T568B_ORDER)` is valid. |
| T568B | For every permutation generated by `fc.shuffledSubarray(T568B_ORDER, {minLength: 8, maxLength: 8})` that differs from identity, the result is invalid with at least 2 mismatches, and each mismatch's `expected` equals `T568B_ORDER[pin-1]`. |
| T568B | Swapping positions `i != j` in the canonical order yields exactly 2 mismatches (pins `i+1` and `j+1`). |
| T568B | For arrays of arbitrary length, with duplicates, or with arbitrary strings, the function never throws and returns a `problems` code. |

**Unit tests** with real fixtures:

- `ripestatRpki`: four fixtures (valid, invalid_asn, invalid_length, unknown) map as in the table. A 400 fixture gives an `http` error. A mutated fixture with `status: "bogus"` gives a `schema` error (test title says "mutated").
- `globalping` (all probes): the real fixture is a measurement whose `results[]` has 1 probe, because that call used `limit: 1`. P1-3 captures a second real fixture with `limit: 3` from three countries so the multi-probe path has a real fixture too. Tests: `results.length` equals the fixture's `probesCount`; every probe becomes a `ProbeTrace` in the API's order; for the `limit: 1` fixture the probe has 11 hops and hop 5 is `timedOut` with null RTTs; for the multi-probe fixture, each probe's hop count equals the number of hop entries in that probe's `result.hops`; a mutated fixture where probe 2 has `status: "failed"` (title says "mutated") keeps probe 1 and probe 3 intact and gives probe 2 an empty `hops`; a mutated fixture with `results: []` gives a `schema` error; RTT summary matches a hand calculation on one hop; polling waits 500 ms after each response (fake timers); 429 yields `rate-limited` and falls through to a bundled snapshot; hop enrichment collects distinct addresses across probes and calls `network-info` once per distinct routable address.
- `initiator`: `initiator: 'user'` skips a fresh cache entry and goes live; `initiator: 'floor'` serves the fresh entry; `preferLive: false` with `initiator: 'user'` serves the fresh entry. Covered for RPKI in P0 and for Globalping in P1.
- `ioda`: events, summary and signals fixtures parse. An empty `data: []` is an empty list.
- `radar` (P2): a fixture is required from a real call, so no Radar code or test is written before the token exists. Tests then check that every event has `detectionLabel: 'Cloudflare hijack detection'`, that no event or result has a `state`, `rpki`, `valid` or `invalid` field, and that a 503 `not-configured` falls through to the chain.
- `mechanics`: the cache, loader and `resolveTelemetry` tests use opaque payloads with snapshot names starting `mechanics-` (Requirement 20.7). Adapter tests never do.
- `risLive`: a fake socket plays real captured frames. Checks: ack moves state to `live`, `readPulse` never returns more than 4 pulses in a simulated second, origin ASN comes from the last path element, a withdrawal-only message has `originAsn: null`, `close()` clears timers, the first failed connect or stall starts replay at once with the `CACHED_SNAPSHOT` badge, background reconnects follow the backoff, and an ack switches pulses to `LIVE_STREAM`.
- `resolve`: the chain order and attempts for each combination (fresh hit, live ok, live fail with stale, live fail with bundled newer than stale, nothing available, ghost only), plus "parse failure in cache is skipped".
- `localCache`: quota eviction, corrupt entry, storage unavailable.
- `boundaries.test.ts`: scans `src/adapters/**` for `Math.random`, and `src/floors/**` and `src/ui/**` for `fetch(`, `new WebSocket(`, `XMLHttpRequest`.
- Proxies: allowlist, missing token (503, upstream not called), token not in any response, cache headers.

**Fixtures**: `scripts/capture-fixtures.mjs` starts in P0 with only the RIPEstat RPKI cases (the P0 RPKI adapter needs real fixtures) and grows in P1 with `network-info`, Globalping, IODA and RIS Live. It calls each API and writes `src/adapters/__fixtures__/<name>.json` as `{ source, capturedAt, httpStatus, raw }`. Fixtures are committed. A fixture is never edited by hand. For a case the real API cannot produce on demand, the test mutates a loaded fixture in code and says so in its title.

## 10. Error handling summary

| Situation | Kind | Behavior |
|---|---|---|
| Bad ASN or prefix typed by the user | `invalid-input` | Returned before any network call. |
| Request over timeout | `timeout` | Next step in chain. |
| CORS, DNS, offline, abort | `network` | Next step in chain. |
| HTTP 4xx or 5xx | `http` | Next step in chain. Upstream message kept. |
| HTTP 429 | `rate-limited` | Next step in chain. `retryAfterSeconds` kept. |
| Body is not JSON | `parse` | Next step in chain. |
| JSON has unexpected shape | `schema` | Next step in chain. `path` names the field. Not cached. |
| Radar token missing | `not-configured` | Next step in chain. |
| Chain exhausted | `unavailable` | `ok: false`. HUD shows "no signal", never a fake number. |

## 11. Decisions and open questions for review

**Decisions made in this design**

1. Results are `{ ok }` unions, not exceptions. This gives the "nothing throws to the player" guarantee a type, not a convention.
2. Parsers are hand-written narrowing functions. No new runtime dependency, which keeps the WebGL page's bundle small.
3. Snapshots keep `raw` and are re-parsed on every read.
4. A fresh-cache hit is served and badged `CACHED_SNAPSHOT`, even if the network is up.
5. RIS Live pulses read the newest message, not the oldest, and parse lazily.
6. Hop ASN enrichment is separate from the Globalping snapshot, with its own provenance.

**Review answers (all confirmed by the maintainer)**

1. **Hop ASN source:** RIPEstat `network-info`, approved. Enrichment looks up distinct routable addresses across all probes (section 7.3).
2. **Radar leaks:** dropped. Hijacks only. No leak types, no `/api/radar-leaks` route (sections 2.6, 7.7, 8).
3. **Doctor rule 3 and Radar:** only a RIPEstat Invalid is an RFC 6811 Invalid. A Radar event is labeled "Cloudflare hijack detection" and never satisfies rule 3 on its own (section 7.7).
4. **Facebook ghost:** built from RIPEstat. IODA `signals/raw/asn/32934` for `bgp` and `ping-slash24` over 2021-10-04T12:00Z to 2021-10-05T03:00Z is also captured and reported. The data layer does not choose which floor uses the ghost (section 6.2, requirement 7.6 to 7.8).
5. **IODA proxy:** kept.
6. **T568B:** stays in `src/engine/t568b.ts`.
7. **`preferLive`:** user-initiated checks default to live through the new `initiator: 'user'` option. Floors keep the fresh cache, including the 15 minute Globalping cache (section 6.1).
8. **Node:** `engines.node` becomes `>=22` (task P0-1).
9. **Toolchain check:** approved, task P0-1.

**Change requested during review:** Globalping parsing returns all probe results (section 7.4, requirement 11.5).

**Remaining items to confirm during build (not blocking the spec)**

- **Radar token scope.** The doc page lists `User Details Read` or `User Details Write`. Task P2-1 confirms the right scope in the Cloudflare dashboard before the token is created.
- **RIPEstat calls for the ghost.** Task P1-16 picks the exact RIPEstat data calls after inspecting what each returns for AS32934 on 2021-10-04. If no RIPEstat response shows the withdrawal, the task stops and asks.
- **AS_SET in RIS Live paths.** Task P1-11 captures a longer real sample and reports whether any nested path array or `ris_error` or `pong` frame appears.
- **Fixture script sequencing.** The kickoff puts the `capture-fixtures` script in P1, but the P0 RPKI adapter needs real fixtures. Task P0-20 therefore creates the script with the RPKI cases only, and P1 extends it. Say if you would rather move the RPKI adapter to P1.

## 12. Requirement traceability

| Requirement | Design section |
|---|---|
| 1 Provenance | 5, 6.3 |
| 2 Never throw | 5, 6.3, 10 |
| 3 Timeout | 7.1 |
| 4 Fallback chain (incl. `initiator`) | 5, 6.1, 6.3 |
| 5 localStorage | 6.1 |
| 6 Bundled snapshots | 6.2 |
| 7 Ghosts | 6.2, 11 |
| 8 ASN | 9.1 |
| 9 CIDR | 9.2 |
| 10 Domain and classifier | 9.3 |
| 11 Globalping | 2.1, 7.4 |
| 12 Hop ASN | 2.3, 7.3 |
| 13 RPKI | 2.2, 7.2 |
| 14 IODA | 2.4, 7.5 |
| 15 Proxies | 8 |
| 16 Radar | 2.6, 7.7 |
| 17 RIS Live | 2.5, 7.6 |
| 18 T568B | 9.4 |
| 19 PBT | 9.5 |
| 20 Zero fake telemetry | 9.5 (boundaries) |
