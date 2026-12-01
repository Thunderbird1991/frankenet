# Design Document

## Overview

"IS YOUR NETWORK POSSESSED?" is a DOM screen (`src/ui/possessed/`) backed by a pure controller (`src/possessed/`, no DOM, no Three.js). The controller turns one typed input into a Target, then into an Origin_ASN and an Announced_Set, then runs four independent stations: the Seal Altar (RPKI), the IODA chart, the Lantern Path (traceroute) and the Exorcism Scroll. Every upstream call goes through `src/adapters/` and `resolveTelemetry`, so every value carries the Provenance_Badge the adapter reports. The controller never calls `fetch` directly; it calls an injected `InspectPort` so tests run in `node` with fake ports.

This spec reuses the superseded spec's scaffolding (`.kiro/specs/possessed-utility-mode/`): the screen id rename from `possessed-placeholder` to `possessed`, the `?possessed=` deep-link plumbing in `screenState.ts` and `bootPlan.ts`, the clay UI kit usage pattern, and the controller/UI port split. It changes the shape of the work in three ways: a disclosed 20-prefix cap on the whole Announced_Set instead of a curated 12-prefix Sample, a new Lantern Path station with its own traceroute target rule, and domain resolution added as a third Route_Path through DNS over HTTPS.

### The Lantern_Address rule

Requirement 6 asks for a traceroute "to the target or the first prefix". A traceroute needs one address, and an ASN or a bare prefix is a range, not an address. The design picks the **first usable host address of the first prefix in the Announced_Set** (in the order RIPEstat returns it, independent of each prefix's Seal_State), and traces that one address. The UI never presents this as a property of the whole prefix: it is labelled "probe of `{address}`, the first usable address of `{prefix}`" and the screen states plainly that the result covers that one address only (requirement 6.6). This keeps the rule honest under the network-accuracy constraint that telemetry text names what was actually measured.

"First usable host address" is computed the same way a network engineer reads a prefix:

- IPv4 `/0`–`/30`: network address + 1 (the broadcast address is excluded only by convention; this design does not special-case it, since Globalping will simply get a reply or not).
- IPv4 `/31`, `/32`: the network address itself (RFC 3021 point-to-point and host routes have no separate "first usable" address).
- IPv6 `/0`–`/127`: network address + 1.
- IPv6 `/128`: the network address itself.

This is `firstUsableHost(cidr: ParsedCidr): ParsedCidr`, pure, built on the existing `ParsedCidr.network` bigint and `formatCidr`. If the resulting address is not globally routable (shouldn't happen for a real announced prefix, but documentation prefixes like `192.0.2.0/24` exist in the wild), the Lantern panel says no traceable address was found and makes no request (requirement 6.5).

## Architecture

```mermaid
flowchart LR
  T[Title / open-possessed / ?possessed=] --> S[ScreenState: possessed]
  S --> UI[PossessedScreen DOM]
  UI -->|input, INSPECT, tabs, COPY| C[PossessedController]
  C -->|InspectPort| A[adapters: doh-resolve, network-info, announced-prefixes,\nrpki-validation, rir, ioda signals, globalping traceroute]
  A -->|TelemetryResult + badge| C
  C --> R1[route.ts: Target to Route_Path to Origin_ASN]
  C --> R2[announced.ts: cap 20, validate concurrency 4]
  C --> R3[sealSummary.ts: Coverage, Seal_Verdict]
  C --> R4[lantern.ts: firstUsableHost, trace target]
  C --> R5[scroll.ts: ROA block, ROV templates]
  C --> R6[strings.ts: Doctor lines]
  C -->|PossessedView| UI
```

Files (new unless noted):

| File | Role |
| --- | --- |
| `src/possessed/config.ts` | Announced-set cap (20), validation concurrency (4), chart window/points, default Probe_Region (`SG`). |
| `src/possessed/route.ts` | `buildRoute(target): RoutePlan` — picks Route_Path and the port calls it needs. Pure. |
| `src/possessed/announced.ts` | `capAnnounced(prefixes, cap)`, row building from validation results. Pure. |
| `src/possessed/sealSummary.ts` | `summarize(rows)`: Coverage, Seal_Verdict, weakest badge, oldest `capturedAt`. Pure. |
| `src/possessed/lantern.ts` | `firstUsableHost(cidr)`, `pickLanternPrefix(announcedSet)`. Pure. |
| `src/possessed/scroll.ts` | `buildScroll(rows, registries)`: ROA_Block data and ROV_Block text. Pure. |
| `src/possessed/rirPortals.ts` | Registry name to portal name table (five RIRs), reused from the superseded spec once confirmed. |
| `src/possessed/templates.ts` | The two ROV_Template texts (documentation-only values, "template, review before applying"). |
| `src/possessed/strings.ts` | Typed Doctor lines and `fillLine` (hides a line on a missing token). |
| `src/possessed/deepLink.ts` | `parsePossessedParam(search)`, `shareLink(target, loc)`. Pure. |
| `src/possessed/deps.ts` | `InspectPort`, `PossessedUiPort`, `PossessedDeps`, `PossessedView`. |
| `src/possessed/controller.ts` | State, tokens, orchestration of the four stations; never throws. |
| `src/ui/possessed/possessedScreen.ts` | The DOM screen (`UiScreen`): input plate, tabs, live region. |
| `src/ui/possessed/sealAltar.ts`, `iodaChart.ts`, `lanternPath.ts`, `scrollPanel.ts` | Station renderers. |
| `src/ui/possessed/copyButton.ts` | COPY with Clipboard API and fallback. |
| `src/ui/possessedDeps.ts` | Wires the real `InspectPort` to the adapters. |
| `src/adapters/dohResolve.ts` | New adapter: DoH JSON resolve, A and AAAA. |
| `src/adapters/ripestatAnnouncedPrefixes.ts`, `ripestatRir.ts` | New adapters, verified against real responses first (requirement 3.4). |
| `src/adapters/ripestatPrefixOrigins.ts` | Added 2026-12-01: RIPEstat `prefix-overview`, every origin ASN of a typed prefix (requirement 3.13). Fixtures `ripestat-prefix-overview-*.json` are real captures. |

Changed: `src/ui/screenState.ts` (screen id `possessed`, `possessedQuery`), `src/ui/flow.ts`, `src/ui/app.ts`, `src/ui/bootPlan.ts` (`skipBootScreen` also for `?possessed=`), `src/adapters/index.ts` (new exports). Already removed: `src/ui/screens/placeholderScreen.ts`, its text constant `POSSESSED_PLACEHOLDER` and its references in tests.

## Screen state and deep link

```ts
// screenState.ts
export type ScreenId = 'boot' | 'title' | 'loading-game' | 'game' | 'possessed' | 'farewell';
export interface ScreenState { /* ...existing... */ possessedQuery: string | null }
export function parsePossessedParam(search: string): string | null; // never throws; trims; null when absent/empty
export function initialState(opts: { judgeTour?: boolean; possessedQuery?: string | null } = {}): ScreenState;
```

- `boot-done`: `possessedQuery !== null` goes to `possessed`, else `title`.
- `open-possessed` (title, game, or the Autopsy Report's CHECK YOUR OWN NETWORK) goes to `possessed` with `possessedQuery` cleared, so the input starts empty (requirement 11.1).
- `back` from `possessed` goes to `title` and clears `possessedQuery`, including when the screen was opened by a deep link (requirement 8.5).
- `?tour=1` and `?possessed=` together keep the Judge Tour flag and open `possessed` (requirement 8.6).

`App.show('possessed', state)` passes `initialQuery: state.possessedQuery`. A non-null query fills the input and calls `controller.inspect(query)` once the screen is active, even when the value is unrecognized (requirement 8.4 — the bad-input message then renders inside the screen, not as a boot failure).

## Components and Interfaces

```ts
// config.ts
export const POSSESSED_CONFIG = {
  announced: { cap: 20, validateConcurrency: 4 },
  chart: { days: 7, maxPoints: 168 },
  lantern: { defaultRegion: 'SG' as const },
} as const;
```

```ts
// route.ts
// Corrected 2026-12-01: only 'asn-direct' expands into announced prefixes.
export type RoutePath = 'asn-direct' | 'prefix-validate' | 'ip-covering' | 'domain-resolve';

export interface RoutePlan {
  readonly path: RoutePath;
  readonly target: Target; // from classifyTarget
  readonly display: string;
  readonly canonical: string;
  readonly bareIp: boolean;
}

/** True only for 'asn-direct'. Tested with the RIPE beacon prefix 93.175.147.0/24. */
export function expandsAnnouncedPrefixes(plan: RoutePlan): boolean;

/** Pure: only picks the path. All network calls happen in the controller through InspectPort. */
export function buildRoute(target: Target): RoutePlan;
```

```ts
// lantern.ts
import type { ParsedCidr } from '../adapters/normalize/cidr';

/** Network address + 1, except /31, /32 (and IPv6 /128) use the network address itself. Pure. */
export function firstUsableHost(cidr: ParsedCidr): ParsedCidr;

export interface LanternTarget {
  readonly address: string;   // canonical host address, no '/len'
  readonly prefix: string;    // the announced prefix it was derived from
}

/** Why no Lantern_Address exists. Each reason has its own message. */
export type LanternNoTarget =
  | { readonly kind: 'no-announced-prefixes' }                         // requirement 6.7
  | { readonly kind: 'address-not-routable'; readonly prefix: string }; // requirement 6.5

export type LanternPick =
  | { readonly kind: 'target'; readonly target: LanternTarget }
  | LanternNoTarget;

/**
 * First prefix of the capped Announced_Set (any Seal_State).
 * Empty list -> 'no-announced-prefixes'. First prefix whose firstUsableHost is not
 * globally routable -> 'address-not-routable' (carrying that prefix). Otherwise 'target'.
 * Pure; never throws.
 */
export function pickLanternPrefix(cappedPrefixes: readonly string[]): LanternPick;

/** Fixed messages the controller shows, one per reason. Defined in strings.ts. */
// 'no-announced-prefixes' -> "No prefix is available to trace."
// 'address-not-routable'  -> "No traceable address was found for {prefix}."
```

```ts
// deps.ts
export interface OriginPair { readonly asn: number; readonly prefix: string }

export interface AnnouncedSet {
  readonly prefixes: readonly string[]; // canonical, RIPEstat order, already capped to 20
  readonly totalAnnounced: number;      // size before the cap
}

export interface SealRow {
  readonly pair: OriginPair;
  readonly status: 'checked' | 'unchecked';
  readonly state?: 'Valid' | 'Invalid' | 'NotFound';
  readonly label?: 'Sealed' | 'Cursed' | 'Unprotected';
  readonly cause?: 'unauthorized-origin-asn' | 'max-length-violation' | 'unspecified';
  readonly roas?: readonly { origin: number; prefix: string; maxLength: number }[];
  readonly stamp?: { badge: ProvenanceBadge; source: string; capturedAt: string };
  readonly reason?: string; // unchecked only
}

export interface InspectPort {
  resolveDomain(domain: string, signal: AbortSignal): Promise<TelemetryResult<{ addresses: readonly string[] }>>;
  originOf(prefixOrIp: string, signal: AbortSignal): Promise<TelemetryResult<{ asns: readonly number[]; prefix: string | null }>>; // bare IP: network-info
  prefixOrigins(prefix: string, signal: AbortSignal): Promise<TelemetryResult<{ asns: readonly number[]; prefix: string | null }>>; // typed prefix: prefix-overview
  announcedPrefixes(asn: number, signal: AbortSignal): Promise<TelemetryResult<AnnouncedSet>>;
  validate(pair: OriginPair, signal: AbortSignal): Promise<TelemetryResult<RpkiValidation>>;
  registry(prefix: string, signal: AbortSignal): Promise<TelemetryResult<{ rir: string | null }>>;
  signals(asn: number, win: { fromS: number; untilS: number }, signal: AbortSignal):
    Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]> }>;
  traceroute(address: string, region: string, signal: AbortSignal): Promise<TelemetryResult<TracerouteMeasurement>>;
}

export interface PossessedView {
  readonly input: { text: string; error: string | null };
  readonly target: { display: string; kind: 'asn' | 'prefix' | 'domain'; shareValue: string } | null;
  readonly notice: string | null; // e.g. "showing 20 of 3,412", nothing-announced, several-origins list
  readonly addresses: { list: readonly string[]; badge: ProvenanceBadge; capturedAt: string } | null; // domain only
  /** prefix-validate and ip-covering only, when the origin came from a covering prefix that differs from the typed value (requirement 3.12). */
  readonly coveringOrigin: { asn: string; prefix: string; stamp: Stamp } | null;
  readonly altar: AltarView;
  readonly chart: ChartView;
  readonly lantern: LanternView;
  readonly scroll: ScrollView;
  readonly doctor: string | null;
  readonly announce: string | null; // aria-live text
}
export interface PossessedUiPort { render(v: PossessedView): void; dispose(): void }
export interface PossessedDeps { now(): number; inspect: InspectPort; ui: PossessedUiPort }
```

```ts
export class PossessedController {
  inspect(rawInput: string): void;         // classify, route, run all four stations in parallel; never throws
  retry(station: 'altar' | 'chart' | 'lantern' | 'scroll'): void;
  setProbeRegion(region: string): void;     // aborts and restarts only the lantern station
  readonly view: PossessedView;
  dispose(): void;                         // abort every pending request, token bump, no later callback
}
```

Each `inspect` call bumps a token and creates one `AbortController` shared by the resolution/routing step; each station then gets its own linked `AbortController` so a region change (requirement 6.3) or a per-station retry (requirement 1.6) does not disturb the others. A result is applied only if its token is still current (requirement 1.7). Every awaited port call is wrapped in `try/catch`, so a rejection becomes a `failed` station state and never an exception (requirement 1.5).

### Routing and Origin_ASN resolution

1. `classifyTarget(trimmedInput)` (requirement 2.2). `unrecognized` → bad-input message, `role="alert"`, no request, input text kept (requirement 2.6).
2. For a prefix or bare IP Target, `isGloballyRoutable` must hold on the address part, else the special-use message and no request (requirement 2.7).
3. **`asn-direct`:** the Origin_ASN is the ASN itself. The pairs to validate come from the Announced_Set step below. This is the only path that calls `announcedPrefixes`.
4. **`prefix-validate`** (typed prefix): the new port `prefixOrigins(canonicalPrefix)` (RIPEstat `prefix-overview`, adapter `ripestatPrefixOrigins.ts`) returns every origin ASN of the prefix in `asns` and the announced prefix the answer is about in `prefix`. The pairs are `{asn, typedPrefix}` for each origin, sorted by ASN, so the typed prefix is validated exactly as typed, once per origin ASN. When the typed prefix is not announced as such, RIPEstat aligns the answer to the first-level less-specific announced prefix (`is_less_specific: true`), and that prefix is the covering prefix: when it differs from the typed value the controller sets `coveringOrigin` and the screen shows "AS12654, origin of covering prefix X" (`coveringOriginText`, requirement 3.12). The lowest origin ASN is the one the IODA chart uses.
5. **`ip-covering`** (bare IP): `originOf(ip)` (RIPEstat `network-info`) returns the origin ASN(s) and the covering announced prefix. The pairs are `{asn, coveringPrefix}` for each origin, and `coveringOrigin` is set as above. No covering prefix reported means no pair and a failure message.
6. **`domain-resolve`:** `resolveDomain(domain)` through the DoH_Resolver port; keep only globally routable A/AAAA addresses, in the order returned; call `originOf(address)` for each with concurrency 4 (`mapWithConcurrency`); each address follows the `ip-covering` rule. The pairs are the union of `{asn, coveringPrefix}`, deduplicated (requirement 3.1).
7. If no origin ASN is found anywhere, the altar shows the no-origin message (requirement 3.9) and the IODA station shows its own "no data" state.

### Announced_Set (ASN input only) and the Seal_Rows

- `announcedPrefixes(originAsn)` is called only for the `asn-direct` path. It returns the full ordered set; the controller keeps the first 20 (`POSSESSED_CONFIG.announced.cap`) for validation and display, and keeps `totalAnnounced` for the "showing 20 of N" notice (requirements 3.5–3.7). No other path shows that notice.
- `mapWithConcurrency(pairs, 4, pair => validate(pair))` (requirement 3.10). A successful `TelemetryResult` becomes a checked `SealRow` copying `state`, `gameLabel` (`label`) and `invalidCause` (`cause`) verbatim — the controller never derives a Seal_State itself (requirement 4.2). A failed result becomes an `Unchecked_Row` whose `reason` is the short phrase for `error.kind` plus the adapter's own message. The screen renders it as "check failed: {reason}", `summarize` counts it in `unchecked`, and the Coverage line shows that count, so a failed prefix is never silently missing (requirement 3.11).
- Rows publish as they arrive, in pair order, so the altar fills progressively.

### Seal summary (`sealSummary.ts`)

```ts
export interface SealSummary {
  readonly sealed: number;
  readonly cursed: number;
  readonly unprotected: number;
  readonly unchecked: number;
  readonly checked: number;                  // sealed + cursed + unprotected, excludes unchecked
  readonly coveragePercent: number | null;    // round(100 * sealed / checked); null when checked is 0
  readonly verdict: 'cursed' | 'unprotected' | 'clean' | 'none';
  readonly badge: ProvenanceBadge | null;     // weakest badge among checked rows
  readonly oldestCapturedAt: string | null;
}
export function summarize(rows: readonly SealRow[]): SealSummary;
```

Badge strength order (strongest to weakest): `LIVE_STREAM`, `CACHED_SNAPSHOT`, `HISTORICAL_GHOST` (requirement 10.2). Verdict priority: `cursed` if any Cursed row, else `unprotected` if any Unprotected row, else `clean` if `checked > 0`, else `none` (requirement 4.6).

### IODA station

- One call to `signals(originAsn, window)` with the shared 7-day window, fired as soon as the Origin_ASN is known, not waiting on the altar (requirement 5.1).
- `buildChart`-equivalent rendering happens in `iodaChart.ts` directly from `SignalSeries[]`: a `null` splits the polyline (no interpolation), min/max/latest/point-count shown as text, no threshold and no verdict (requirements 5.2–5.5).
- A missing or all-null signal shows "IODA unavailable" with the reason for that signal only; the other signal keeps rendering (requirement 5.6).
- Each signal shows its own Provenance_Badge and, when cached, its `capturedAt` (requirement 5.7).

### Lantern Path station

- Region picker defaults to `SG` (requirement 6.1).
- **Domain or bare-IP Target:** `traceroute(target, region)` directly — the Target itself is already an address (requirement 6.2).
- **Typed prefix Target:** `pickLanternPrefix([typedPrefix])` derives the address at once, with no origin lookup and no Announced_Set (requirement 6.4).
- **ASN Target:** wait for the capped Announced_Set, then `pickLanternPrefix` takes the first prefix regardless of its Seal_State, `firstUsableHost` derives the address, and `traceroute(address, region)` runs (requirement 6.4). The controller switches on the `LanternPick.kind`: `no-announced-prefixes` (set empty, or failed to load, which the controller maps to an empty list) shows "No prefix is available to trace." (requirement 6.7); `address-not-routable` shows "No traceable address was found for {prefix}." (requirement 6.5); both make no request. Only `target` calls the traceroute port.
- The panel is always labelled with what was actually probed: for a direct target, the target itself; for a derived target, "probe of `{address}`, the first usable address of `{prefix}`" plus a line stating this is one address, not a claim about the prefix (requirement 6.6).
- Changing the Probe_Region aborts the pending traceroute and starts a new one for the new region, without touching the other three stations (requirement 6.3).
- Hops list index, address, RTT and ASN when the adapter provides them, `*` for a hop that did not answer (requirement 6.8). Provenance_Badge, probe region and `capturedAt` are shown (requirement 6.9). Unavailable data shows the adapter's own fallback and badge, or "no data", never an invented hop (requirement 6.10).

### Exorcism Scroll (`scroll.ts`, `rirPortals.ts`, `templates.ts`)

Unchanged in substance from the superseded design, scoped to the capped Seal_Rows instead of a curated Sample:

- Enabled only when at least one row is Cursed or Unprotected; otherwise "nothing needs exorcising" (requirement 7.1).
- **ROA_Block:** states a ROA is created at the RIR portal by the prefix holder (requirement 7.3). Each Unprotected prefix lists `AS<number>` and a maxLength defaulting to the announced prefix length (requirement 7.4). Each Cursed prefix states what its specific cause allows, without deciding for the user (requirement 7.5). Registry name per prefix comes from `registry(prefix)`; portal name shown only for the five RIRs; unknown/missing registry shows the raw name or "no registry returned", no portal (requirements 7.6–7.7).
- **ROV_Block:** states ROV is a router behaviour, not ROA creation (requirement 7.8). Two templates (Cisco IOS XR, MikroTik RouterOS v7), each labelled "template, review before applying", with COPY (requirement 7.9). They use documentation-only values (AS64500, RFC 5398; 192.0.2.10 and 203.0.113.1, RFC 5737). The MikroTik text follows the official MikroTik RPKI manual; the Cisco text is one `router bgp` block after the route-policy and carries a comment that whether origin validation needs enabling under the address family depends on the IOS XR release, plus a remote-as reminder; the MikroTik text also comments on PEER-NAME and the `refresh-interval=20` example (requirement 7.10). Each item shows its Seal_Row badge, and an APNIC registry adds the national-registry note (`portalNoteFor`).
- **Portal names** (`rirPortals.ts`): APNIC "MyAPNIC", RIPE NCC "RPKI Dashboard in the RIPE NCC LIR Portal", ARIN "ARIN Online", LACNIC "MiLACNIC", AFRINIC "MyAFRINIC".
- Every interpolated value is a canonical prefix, an integer ASN, or a registry name from the port — never raw input text (requirement 7.11).
- COPY uses the Clipboard API, announces "Copied" or a failure message with the text left selectable (requirement 7.12).
- The share link `<origin><path>?possessed=<canonical value>` has its own COPY button (requirement 7.13).

### Doctor lines (`strings.ts`)

Exact text from requirement 9, filled only from controller-computed tokens (`{asn}`, `{pct}`, `{prefix}`, `{maxLength}`). `fillLine` hides a line entirely when a required token has no value (requirement 9.7), rather than printing a placeholder.

The Cursed line is cause-aware. `DOCTOR_LINES` holds `cursed-unauthorized-origin-asn`, `cursed-max-length-violation` and `cursed-unspecified`, and `cursedLine(row)` in `strings.ts` picks one from the cause of the first Cursed row (the controller takes the first checked Cursed row in row order, the same row as `firstCursedPrefix`). `{asn}` is the row's announcing ASN. `{maxLength}` is the largest `maxLength` among that row's own `roas` whose origin is the announcing ASN. When a max-length-violation row has no such ROA, `cursedLine` returns `null` and no line is shown, because no number may be invented. Constants are typed, deterministic, and contain no language-model text (requirement 9.6). When the Announced_Set exceeds 20, the "showing 20 of N" notice renders next to the verdict line so it reads as scoped to the shown prefixes (requirement 9.5).

### DOM screen

`PossessedScreen` implements the existing `UiScreen` interface: a `section.fn-screen.fn-possessed` with the clay panel, the input plate (label "Enter a domain, prefix or ASN", `<input>`, INSPECT `ClayButton`, Enter-to-submit), the Doctor line, the notice, a `role="tablist"` with four keyboard-operable tabs (Seal Altar, IODA Chart, Lantern Path, Exorcism Scroll) each with a visible focus outline and accessible name (requirement 1.8), the active panel, BACK, and one `aria-live="polite"` region. User-supplied text (the raw input echoed back on a bad-input message) is written only through `textContent` (requirement 1.9). The screen renders `PossessedView` and calls controller methods only; it makes no network call itself.

## Data Models

All controller-facing data is already modeled as TypeScript interfaces in "Components and Interfaces" above (`OriginPair`, `AnnouncedSet`, `SealRow`, `SealSummary`, `LanternTarget`, `PossessedView`). There is no persistence layer beyond the existing cache/ghost snapshot files written by `resolveTelemetry`, whose shape (`source`, `capturedAt`, raw response) is defined in `.kiro/specs/data-layer/design.md` and reused unchanged. Two adapter response shapes are new to this spec and must be verified against real answers before their parsers are written (requirement 3.2, 3.4):

- **DoH JSON response** (`dohResolve.ts`): the `Answer[]` array of `{ name, type, TTL, data }` records, filtered to `type` 1 (A) and 28 (AAAA); `data` becomes a candidate address, discarded if not globally routable.
- **RIPEstat `announced-prefixes`** (`ripestatAnnouncedPrefixes.ts`): `data.prefixes[]` entries, each with a `prefix` field; the adapter keeps the response's own order and reports `prefixes.length` as `totalAnnounced` before any cap.
- **RIPEstat `rir`** (`ripestatRir.ts`): `data.rirs[]` entries, each with a `rir` field; when several entries are present the one with the latest `last_time` is used, matching the pattern already recorded in the superseded spec.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Input not recognized | Bad-input message, `role="alert"`, no request, input text kept. |
| Special-use address | Special-use message, no request. |
| No DoH resolver verified yet | Build stops; the maintainer is asked (requirement 3.3), not routed through an unreviewed proxy. |
| `announcedPrefixes` fails | Altar `failed` with a per-station Try again; IODA and Lantern show their own "no data" (no Origin_ASN effects to chart/trace). |
| Announced_Set empty | Nothing-announced message, no Seal_Rows, Lantern says no prefix is available. |
| One `validate` call fails | That prefix becomes an Unchecked_Row with a reason; the others continue. |
| All `validate` calls fail | Every row unchecked, verdict `none`, failure line, Try again on the altar. |
| IODA empty, all-null or erroring for one signal | That panel shows "IODA unavailable" with the reason; the other signal keeps rendering. |
| Lantern target not derivable (no routable first-usable address) | Lantern panel states no traceable address was found, no request. |
| Lantern target not derivable (Announced_Set unavailable) | Lantern panel states no prefix is available to trace, no request. |
| Traceroute unavailable | Adapter's own fallback result and badge, or "no data"; no invented hop. |
| `registry` fails for a prefix | That ROA item shows "no registry returned", Scroll still lists the other values. |
| Clipboard denied | "Copy failed, select the text and copy it by hand"; text stays selectable. |
| Port throws or rejects anywhere | Caught in the controller, becomes that station's `failed` state; never reaches the player as an exception. |
| New inspection, region change, or dispose | Abort the affected request(s), bump the token, ignore late results. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — the bridge between the human-readable spec and machine-verifiable tests.*

### Property 1: Classification and routing pick the right path (required test)

For any input string, `classifyTarget` followed by `buildRoute` selects `asn-direct` for every spelling of an ASN (`13335`, `as13335`, `AS13335`, `As13335`, all normalized to the same integer and displayed as `AS13335`), `prefix-origin` for any valid IPv4 or IPv6 prefix or bare IP that is globally routable (with the IPv6 prefix shown in `parseCidr`'s canonical form), `domain-resolve` for any valid domain, and no Route_Path for an unrecognized input or a non-globally-routable address.

**Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 12.1**

### Property 2: Seal mapping, Coverage and Seal_Verdict are exact (required test)

For any list of Seal_Rows (checked rows with a generated `Valid`/`Invalid`/`NotFound` state, cause and badge, and Unchecked_Rows with a reason): the Seal_Label is exactly `Sealed` for `Valid`, `Cursed` for `Invalid`, `Unprotected` for `NotFound`; `checked` equals `sealed + cursed + unprotected` and excludes unchecked rows; `coveragePercent` equals `round(100 * sealed / checked)` and is `null` only when `checked` is 0; the Seal_Verdict is `cursed` when any Cursed row exists, else `unprotected` when any Unprotected row exists, else `clean` when `checked > 0`, else `none`; the summary badge is the weakest badge among checked rows (`LIVE_STREAM` > `CACHED_SNAPSHOT` > `HISTORICAL_GHOST`) and `oldestCapturedAt` is their minimum.

**Validates: Requirements 4.2, 4.4, 4.6, 10.2, 12.2**

### Property 3: The Lantern_Address is the correct first usable host (required test)

For any valid IPv4 or IPv6 prefix, `firstUsableHost` returns the network address for a `/31` or `/32` IPv4 prefix and for a `/128` IPv6 prefix, and the network address plus 1 for every other prefix length; the result's prefix length always equals the maximum length for its family (a single host address); and for any non-empty, order-preserved list of announced prefixes, `pickLanternPrefix` returns a `LanternTarget` derived from the first prefix in the list regardless of that prefix's Seal_State (`kind: 'target'`), an empty list returns `kind: 'no-announced-prefixes'`, and a first prefix whose first usable host is not globally routable returns `kind: 'address-not-routable'` carrying that prefix. The three kinds are distinct and each has its own message.

**Validates: Requirements 6.4, 6.5, 6.7, 12.4**

### Property 4: The scroll states only confirmed facts, scoped to the shown rows (required test)

For any list of Seal_Rows and registry answers: `buildScroll` is non-empty exactly when at least one row is Cursed or Unprotected; every listed Unprotected row carries its canonical prefix, `AS<number>` origin and a `maxLength` equal to the prefix length; every listed Cursed row's text matches its own `cause` (unauthorized-origin-asn or max-length-violation) and never invents a cause when `unspecified` (it shows exactly "cause not reported, check the ROA at your RIR"); the registry portal is shown only for the five recognized RIR names, with an unknown or missing registry showing no portal; both ROV templates always contain the label "template, review before applying"; and no generated string contains raw, unnormalized input text or claims that a router creates a ROA.

**Validates: Requirements 7.3, 7.4, 7.5, 7.6, 7.7, 7.9, 7.10, 7.11, 12.3**

### Optional properties

- **Announced_Set cap and notice:** capping at 20 keeps the original RIPEstat order, and the "showing 20 of N" notice appears exactly when `totalAnnounced > 20`. (Req 3.5–3.7)
- **Deep link:** `parsePossessedParam` never throws and returns `null` for an absent or empty value; `shareLink` round-trips through `classifyTarget`. (Req 8)
- **Token guard:** no rendered Doctor line contains an unfilled `{token}`; a line with a missing token is omitted entirely. (Req 9.7)
- **Controller (fake ports):** a rejected port call never throws; a result for a stale token (after a new inspection, a region change, or dispose) is ignored; dispose issues no later render call. (Req 1.5, 1.7, 6.3)
- **Adapter parsers (fixtures):** the DoH, `announced-prefixes` and `rir` parsers reject a payload answering a different resource than requested, matching the existing pattern in `ripestatRpki.ts`. (Req 3.2, 3.4)

## Testing Strategy

`vitest` and `fast-check` in `node`, no DOM, no WebGL, no network. Property tests run at least 100 iterations and are tagged `Feature: possessed-mode, Property N: <title>`.

**Required (4 tests, per requirement 12):** Property 1 (`src/possessed/__tests__/route.test.ts`), Property 2 (`src/possessed/__tests__/sealSummary.test.ts`), Property 3 (`src/possessed/__tests__/lantern.test.ts`), Property 4 (`src/possessed/__tests__/scroll.test.ts`). Everything else is optional. Rows and registry answers built for a test are labelled "constructed" in the test name and are never shown as telemetry (requirement 12.6). No test uses `Math.random()` for a telemetry value (requirement 12.6).
