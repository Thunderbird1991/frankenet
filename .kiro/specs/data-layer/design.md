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
- **Empty result warning** (live): `outages/events` for `entityType=asn&entityCode=32934` between 1633340000 and 1633400000 (Oct 4, 2021) returned `data: []`. IODA may not have an event for Facebook in that window. See open question 4.

### 2.5 RIPE RIS Live (verified live with a Node WebSocket; the manual URL returned a 404 page in this session, so the manual itself was **not** read)

- URL: `wss://ris-live.ripe.net/v1/ws/?client=<name>`.
- Subscribe: `{"type":"ris_subscribe","data":{"host":"rrc00","type":"UPDATE","socketOptions":{"acknowledge":true}}}`.
- Ack (live): `{"type":"ris_subscribe_ok","data":{"subscription":{"host":"rrc00","type":"UPDATE"},"socketOptions":{"includeRaw":false,"acknowledge":true}}}`.
- Update (live):
  `{"type":"ris_message","data":{"timestamp":1794747237.26,"peer":"198.58.198.252","peer_asn":"1403","id":"198.58.198.252-01a1df45838c0001","host":"rrc00.ripe.net","type":"UPDATE","path":[1403,577,1299,24785,198692],"community":[[1403,142]],"origin":"IGP","announcements":[{"next_hop":"198.58.198.252","prefixes":["91.238.154.0/23"]}],"withdrawals":[]}}`
- Withdrawal-only update (live): `"path":[]`, `"announcements":[]`, `"withdrawals":["185.130.103.0/24"]`, no `origin` field.
- Gotchas: `peer_asn` is a **string**. `origin` is the BGP ORIGIN attribute (`IGP`), **not** the origin ASN. The origin ASN is the last element of `path`. The filter value is `rrc00` but messages report `host: "rrc00.ripe.net"`. `timestamp` is float seconds. In one 6 s sample, only the ack had been counted when the counter was printed, so the connect timeout keys on `ris_subscribe_ok`, not on the first update.
- Not verified live: `ris_error` and `pong` frames, and AS_SET entries (nested arrays) in `path`. The parser handles nested arrays defensively. Task 9.5 must add a real capture that shows or rules out an AS_SET before the test claims coverage.

### 2.6 Cloudflare Radar (verified from official docs; **not verified live** because it needs a token)

- Base: `https://api.cloudflare.com/client/v4`. Auth: `Authorization: Bearer <token>`. An unauthenticated call returned HTTP 400 `{"success":false,"errors":[{"code":9106,"message":"Missing X-Auth-Key, X-Auth-Email or Authorization headers"}],...}`. No browser CORS use, token stays server side.
- `GET /radar/bgp/hijacks/events`. Query: `dateRange` (`7d`, up to `364d`), `dateStart`, `dateEnd`, `eventId`, `format`, `hijackerAsn`, `involvedAsn`, `involvedCountry`, `maxConfidence`, `minConfidence` (1-4 low, 5-7 mid, 8+ high), `page`, `per_page`, `prefix`, `sortBy` (`ID`, `TIME`, `CONFIDENCE`), `sortOrder`, `victimAsn`.
- Hijack response: `{ result: { asn_info: [{ asn, country_code, org_name }], events: [{ id, confidence_score, duration, event_type, hijack_msgs_count, hijacker_asn, hijacker_country, is_stale, max_hijack_ts, max_msg_ts, min_hijack_ts, on_going_count, peer_asns, peer_ip_count, prefixes, tags: [{ name, score }], victim_asns, victim_countries }], total_monitors }, result_info: { count, page, per_page, total_count }, success }`.
- `GET /radar/bgp/leaks/events`. Query: `dateRange`, `dateStart`, `dateEnd`, `eventId`, `format`, `involvedAsn`, `involvedCountry`, `leakAsn`, `page`, `per_page`, `sortBy` (`ID`, `LEAKS`, `PEERS`, `PREFIXES`, `ORIGINS`, `TIME`), `sortOrder`.
- Leak response: `{ result: { asn_info, events: [{ id, countries, detected_ts, finished, leak_asn, leak_count, leak_seg, leak_type, max_ts, min_ts, origin_count, peer_count, prefix_count }] }, result_info, success }`.
- The doc page lists the accepted token permissions as `User Details Read` or `User Details Write`. That looks odd for Radar. Confirm the exact token scope when creating the token (task 8.4).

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
    A -->|/api/radar-hijacks| P2[Netlify fn: radar]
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
  radar.ts                  getHijackEvents(), getLeakEvents()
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
  radar.ts                  /api/radar-hijacks (and /api/radar-leaks if approved)
data/cache/                 snapshots (see 6.2)
scripts/
  capture-fixtures.mjs      writes real fixtures for tests
  capture-ghosts.mjs        existing; extended for ghost events (task 10)
```

The T568B validator lives in `src/engine/` because it is game logic, not network code. Its property tests live in `src/adapters/__tests__/telemetry.pbt.test.ts` so the existing `test-adapters-on-save` hook and the bible's file path both work. See open question 6.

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

A fresh hit is served as `CACHED_SNAPSHOT` with the original `capturedAt`. The badge stays honest even when the network was up. `preferLive: true` skips it. Open question 7 asks whether the Seal Altar should default to `preferLive`.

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
      ...__ghost-facebook-2021-10-04-routing-history-AS32934.json
```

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

- `bundled.vite.ts` uses `import.meta.glob('../../../data/cache/**/*.json')` (lazy, one chunk per file) and picks files by name. Vite 8 supports `import.meta.glob`; confirm in task 5.4.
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

Tests build a context with a fake `fetch`, a fixed clock, a memory cache and an in-memory `BundledLoader`. The fake `fetch` serves **real fixtures** (section 9.3).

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
  opts?: { preferLive?: boolean; timeoutMs?: number; signal?: AbortSignal; ghostEvent?: string },
  ctx?: AdapterContext,
): Promise<TelemetryResult<RpkiValidation>>;
```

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

`lookupAsnForIp(ip)` calls `network-info` through `resolveTelemetry` (adapter id `ripestat-network-info`, TTL 24 h) and returns `{ asns: number[], prefix: string | null }`. `getTraceroute` runs a small pool of 4 workers over the distinct, globally routable hop addresses. Each hop gets `asn`, `asns`, `asnStatus` (`resolved`, `private`, `unresolved`) and `asnProvenance`.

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
export interface TraceResult {
  readonly measurementId: string;
  readonly target: string;
  readonly probe: { country: string; city: string; asn: number; network: string; latitude: number; longitude: number };
  readonly status: 'finished' | 'failed' | 'offline' | 'in-progress';
  readonly resolvedAddress: string | null;
  readonly hops: readonly TraceHop[];
  readonly rawOutput: string;
  readonly rateLimitRemaining: number | null;
}
```

Flow inside `fetchLive`:

1. Validate `target` with `classifyTarget` (domain or IP).
2. `POST` create. 202 gives `{ id, probesCount }`.
3. Loop: `GET /v1/measurements/{id}`; if `status === 'in-progress'`, `await sleep(500)` **after** the response, repeat; otherwise stop. Total time is bounded by the Globalping total timeout through the same `AbortSignal`.
4. Return the final measurement body as `raw`.

`parse(raw)` extracts the first result. Hop mapping: `timings.length === 0` implies `timedOut: true` and null RTTs. Otherwise `rttAvgMs` is the mean of the timings rounded to 0.1 ms, and min and max are exact. The mean is a display summary, and `rttMs[]` keeps every packet.

For the cached form, `raw` is the final measurement body, so enrichment is **not** part of `raw`. Enrichment runs after `resolveTelemetry` returns, on every path (live, cached, bundled, ghost), and the enrichment result has its own provenance. This keeps snapshots equal to what the API returned.

`prefetchTraceroute(query)` stores the in-flight promise in a module-level `Map<queryKey, Promise<TelemetryResult<TraceResult>>>`. A later `getTraceroute` with the same query returns the same promise. The entry is deleted when it settles with failure, so a retry is possible.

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
  stats(): { received: number; dropped: number; replayed: number; reconnects: number };
  close(): void;
}
export function createRisLiveStream(opts?: { ghostEvent?: string; capacity?: number }, ctx?: AdapterContext): RisLiveStream;
```

State machine:

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> connecting: start()
  connecting --> live: ris_subscribe_ok
  connecting --> connecting: timeout or close (backoff, max 3)
  connecting --> replay: 3 failures
  live --> connecting: unexpected close (backoff)
  live --> error: ris_error
  error --> replay: after error
  live --> closed: close()
  replay --> closed: close()
  connecting --> closed: close()
```

- **Ring buffer**: fixed-capacity array of raw message strings (default 256), head/tail indexes, overwrite oldest, `dropped++`. Parsing is lazy in `readPulse`, so a 1000 msg/s firehose costs one string store per message and at most 4 parses per second. Malformed frames are skipped and counted, not thrown.
- **Throttle**: `readPulse(nowMs)` returns `null` if `nowMs - lastPulseMs < 250`. When it returns a pulse it takes the **newest** buffered message, not the oldest, so the chest follows the present instead of lagging behind a backlog, and it clears the older entries it skipped (counted as `dropped`).
- **Replay**: the adapter loads the newest bundled `ris-live` snapshot (or the ghost event's) whose `raw` is an array of captured `ris_message` frames with their relative offsets, and emits them on the same 250 ms throttle using their recorded relative timing. The badge is `CACHED_SNAPSHOT` (or `HISTORICAL_GHOST`).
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
export interface RadarLeakEvent {
  readonly id: number;
  readonly countries: readonly string[];
  readonly detectedTs: string;
  readonly finished: boolean;
  readonly leakAsn: number;
  readonly leakCount: number;
  readonly leakSeg: readonly number[];
  readonly leakType: number;
  readonly minTs: string;
  readonly maxTs: string;
  readonly originCount: number;
  readonly peerCount: number;
  readonly prefixCount: number;
}
```

Calls go to the proxy, so there is no token in client code. A proxy response of 503 `{error:'not-configured'}` becomes an `AdapterError` of kind `not-configured`. The result is a hijack list (`getHijackEvents`) or a leak list (`getLeakEvents`). They are separate functions and separate types (steering rule 5 on terminology).

A Radar hijack event is a Cloudflare detection of a suspicious origin or path. It is not an RFC 6811 verdict, and the types and doc comments say so. See open question 3.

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
  # /api/radar-leaks added only if open question 2 is approved
```

**`netlify/functions/ioda.ts`**: reads the splat path and query string, checks the path against an allowlist regex (`^/v2/(outages/(events|summary)|signals/raw/[a-z]+/[A-Za-z0-9,_-]+)$`), calls `https://api.ioda.inetintel.cc.gatech.edu` with `fetch` and an 11 s abort, returns upstream status and body with `Content-Type: application/json` and `Cache-Control: public, max-age=60` on 2xx. A path outside the allowlist returns 404. Upstream timeout returns 504 `{error:'upstream-timeout'}`.

**`netlify/functions/radar.ts`**: reads `process.env.CLOUDFLARE_API_TOKEN`. Missing token returns 503 `{error:'not-configured'}` before any upstream call. Otherwise it builds the upstream URL from an allowlist of query parameters (Requirement 15.6), sends `Authorization: Bearer ...` and returns the upstream status and JSON with `Cache-Control: public, max-age=300` on 2xx. It never logs headers or the token, and error bodies from Cloudflare are passed through only as `{error:'upstream-error', status}`.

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

Formatting IPv6 (RFC 5952): split into 8 groups, lowercase hex without leading zeros, find the longest run of zero groups with length at least 2 (first one on a tie), replace it with `::`. IPv4-mapped addresses are formatted as pure hex (no dotted tail); this is allowed by RFC 5952 and keeps the formatter simple.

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
- `globalping`: the live traceroute fixture parses 11 hops, hop 5 is `timedOut`, RTT summary matches by hand calculation on one hop, polling waits 500 ms after each response (fake timers), 429 yields `rate-limited` and falls through to a bundled snapshot.
- `ioda`: events, summary and signals fixtures parse. An empty `data: []` is an empty list.
- `radar`: a fixture is required from a real call. Until the token exists, the Radar parser test is marked `todo` and the task is not complete (task 8.4).
- `risLive`: a fake socket plays real captured frames. Checks: ack moves state to `live`, `readPulse` never returns more than 4 pulses in a simulated second, origin ASN comes from the last path element, a withdrawal-only message has `originAsn: null`, `close()` clears timers, three failed connects switch to replay with the correct badge.
- `resolve`: the chain order and attempts for each combination (fresh hit, live ok, live fail with stale, live fail with bundled newer than stale, nothing available, ghost only), plus "parse failure in cache is skipped".
- `localCache`: quota eviction, corrupt entry, storage unavailable.
- `boundaries.test.ts`: scans `src/adapters/**` for `Math.random`, and `src/floors/**` and `src/ui/**` for `fetch(`, `new WebSocket(`, `XMLHttpRequest`.
- Proxies: allowlist, missing token (503, upstream not called), token not in any response, cache headers.

**Fixtures**: `scripts/capture-fixtures.mjs` calls each API and writes `src/adapters/__fixtures__/<name>.json` as `{ source, capturedAt, httpStatus, raw }`. Fixtures are committed. A fixture is never edited by hand. For a case the real API cannot produce on demand, the test mutates a loaded fixture in code and says so in its title.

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

**Open questions (please answer or confirm)**

1. **Hop ASN source.** Globalping hops carry no ASN, but the Floor 1 spec says each archway shows ASN, IP and RTT. I proposed RIPEstat `network-info` per hop (up to about 10 extra calls per traceroute, cached 24 h, concurrency 4). Alternatives are showing the hostname only, or a different IP-to-ASN source. Do you approve `network-info`?
2. **Radar leaks route.** Kickoff correction 6 names only `/api/radar-hijacks`. The product context also lists route leaks. I propose one function serving both `/api/radar-hijacks` and `/api/radar-leaks`. Approve, or hijacks only?
3. **Doctor rule 3 and Radar.** The steering rule says "an RFC 6811 Invalid origin reported by RIPEstat or Radar". Radar's hijack events are Cloudflare detections, not RFC 6811 verdicts, and the Radar docs I read for this spec do not describe an RPKI field on them. This spec exposes Radar hijack events as hijack events and RIPEstat as the RFC 6811 source. Should Floor 2/3 treat a Radar hijack event as satisfying rule 3, or only a RIPEstat Invalid? (Radar may expose RPKI validation on its prefix-to-origin endpoint, which I did not verify.)
4. **Oct 4, 2021 ghost content.** IODA `outages/events` for AS32934 in that window returned an empty list, so IODA may not carry that event. RIPEstat `routing-history` for AS32934 returned a large payload, and `bgp-updates` for `129.134.30.0/23` (a prefix I picked as a probe, not verified as a Facebook DNS prefix) returned almost nothing. Task 10 captures candidates and checks that the withdrawal is visible in the payload. If it is not, I will stop and ask before committing a ghost. Do you want the ghost built from RIPEstat only, if IODA has nothing?
5. **IODA CORS.** IODA currently reflects the request `Origin`, so the proxy is not strictly required today. I kept the proxy because correction 6 requires it and it gives the 60 s cache. Confirm.
6. **T568B location.** I put the validator in `src/engine/t568b.ts` and its property tests in `src/adapters/__tests__/` so the existing save hook and the bible's test path stay valid. Alternative: `src/adapters/t568b.ts`, which is simpler but puts non-network code in the adapter folder.
7. **`preferLive` default for the Seal Altar.** With a 10 minute fresh TTL, a judge who re-runs a check sees `CACHED_SNAPSHOT` instead of `LIVE_STREAM`. Do you want user-initiated checks to default to `preferLive: true` (more API calls, always live badge)?
8. **Node version.** The RIS Live capture script uses the global `WebSocket`, which exists in Node 22 and later. `package.json` says `>=20`. I propose raising `engines.node` to `>=22` in the task that adds the script.
9. **Toolchain versions.** `package.json` lists `typescript ^7.0.2`, `vite ^8.3.8` and `vitest ^5.1.0`. I did not check these against the installed packages. Task 1 runs `npm ls` and `npm run typecheck` first, and the design assumes `import.meta.glob` and `AbortSignal.any` or an equivalent are available.

## 12. Requirement traceability

| Requirement | Design section |
|---|---|
| 1 Provenance | 5, 6.3 |
| 2 Never throw | 5, 6.3, 10 |
| 3 Timeout | 7.1 |
| 4 Fallback chain | 6.3 |
| 5 localStorage | 6.1 |
| 6 Bundled snapshots | 6.2 |
| 7 Ghosts | 6.2, open question 4 |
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
