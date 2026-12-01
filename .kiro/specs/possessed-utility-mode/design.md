> **SUPERSEDED** by `.kiro/specs/possessed-mode/`. Kept for reference only.

# Design Document

## Overview

"Is your network possessed?" becomes a DOM screen that replaces `PlaceholderScreen`. A pure `PossessedController` (in `src/possessed/`, no DOM, no Three.js) turns one input into three stations. It calls an `InspectPort` that wraps the adapters, and pushes a view model to a UI port. The DOM side (`src/ui/possessed/`) only renders that model. Every upstream call goes through `src/adapters/` and `resolveTelemetry`, so each value carries the badge the adapter reports.

Findings from reading the code and checking the real APIs (2026-11-23) that shape this design:

1. **No ASN-wide coverage is possible.** RIPEstat `announced-prefixes` for AS13335 returned a very large answer with 3.8 s of server time. `rpki-validation` takes one `(ASN, prefix)` pair per call (about 6.5 s uncached in earlier captures). Validating thousands of prefixes is not workable, so the screen validates a fixed, disclosed Sample of at most 12 pairs and says "Checked 12 of N announced prefixes". The Sample favours broad prefixes, so its Coverage is not an estimate for the whole ASN, and the screen never says it is.
2. **Four calls the data layer lacks.** There is `getRpkiValidation`, `lookupAsnForIp` (bare IP only, routable only), `getSignals` and `getOutageSignalPair`. There is no adapter for `announced-prefixes`, `rir` or `dns-chain`, and `lookupAsnForIp` rejects a prefix. Live checks: `network-info?resource=1.1.1.0/24` returns `{"asns":["13335"],"prefix":"1.1.1.0/24"}`; `rir?resource=1.1.1.0/24` returns `rirs:[{"rir":"APNIC",...}]`; `dns-chain?resource=one.one.one.one` returns `forward_nodes` with 2 IPv4 and 2 IPv6 addresses. Task 2 adds the adapters with real fixtures.
3. **The ROA is for the prefix holder at a RIR portal; ROV is router config.** The Scroll keeps these in two blocks and never mixes the verbs. See "Exorcism Scroll".
4. **The placeholder is wired in four places:** `ScreenId` `possessed-placeholder` (`screenState.ts`), `AppFlow.openPossessed` and `openPossessedFromGame` (`flow.ts`), `App.show` (`app.ts`), and `PlaceholderScreen` with `POSSESSED_PLACEHOLDER` (`strings.ts`). The finale's CHECK YOUR OWN NETWORK already dispatches `open-possessed`, so it opens the new screen with no Finale change.
5. **`?tour=1` already skips the boot reveal** (`skipBootScreen`). The deep link uses the same path.
6. **IODA has no series for many small ASNs**, and the existing live checks showed empty `data: [[]]` where IODA lacks coverage. The chart must show that honestly (requirement 5.7). The IODA adapter exists (`getOutageSignalPair`) but is not in the adapters barrel yet, and data-layer P1-8 to P1-10b are still unticked. Task 1.1 confirms the proxy path.
7. **The domain station is not in the storyboard's wording.** The storyboard lists "each announced prefix". For a domain, this design shows the prefixes that cover the domain's addresses, which is what a domain "announces" in practice. The screen says so.

## Architecture

```mermaid
flowchart LR
  T[Title / open-possessed / ?possessed=] --> S[ScreenState: possessed]
  S --> UI[PossessedScreen DOM]
  UI -->|input, INSPECT, COPY| C[PossessedController]
  C -->|InspectPort| A[adapters: announced-prefixes, network-info, dns-chain, rpki-validation, rir, ioda]
  A -->|TelemetryResult + badge| C
  C --> P[plan.ts: target to pairs, sample]
  C --> M[sealSummary.ts]
  C --> R[scroll.ts: ROA block, ROV templates]
  C --> G[chart.ts: polylines]
  C --> D[strings.ts: Doctor lines]
  C -->|PossessedView| UI
```

Files (new unless noted):

| File | Role |
| --- | --- |
| `src/possessed/config.ts` | Sample size, concurrency, domain address cap, chart window and points, scroll cap. |
| `src/possessed/plan.ts` | `buildPairs(...)`, `currentlyAnnounced(...)`, `takeSample(pairs, cfg)`. Pure. |
| `src/possessed/sealSummary.ts` | `summarize(rows)`: counts, Coverage, Seal_Verdict, weakest badge, oldest `capturedAt`. Pure. |
| `src/possessed/scroll.ts` | `buildScroll(rows, registries)`: ROA_Block data and ROV_Block text. Pure. |
| `src/possessed/rirPortals.ts` | The registry name to portal table (five RIRs). |
| `src/possessed/templates.ts` | The two ROV_Template texts (placeholders only). |
| `src/possessed/chart.ts` | `buildChart(series, size)`: segments split at `null`, scale, axis labels, text summary. Pure. |
| `src/possessed/strings.ts` | Typed Doctor lines with fallback variants and `fillLine`. |
| `src/possessed/deepLink.ts` | `parsePossessedParam(search)`, `shareLink(target, loc)`. Pure. |
| `src/possessed/deps.ts` | `InspectPort`, `PossessedUiPort`, `PossessedDeps`, `PossessedView`. |
| `src/possessed/controller.ts` | State, tokens, orchestration, never throws. |
| `src/ui/possessed/possessedScreen.ts` | The DOM screen (`UiScreen`): input plate, tabs, live region. |
| `src/ui/possessed/sealAltar.ts`, `iodaChart.ts`, `scrollPanel.ts` | Station renderers. `iodaChart.ts` builds the SVG. |
| `src/ui/possessed/copyButton.ts` | COPY with Clipboard API and fallback. |
| `src/ui/possessedDeps.ts` | Wires the real `InspectPort` to the adapters. |
| `src/adapters/ripestatAnnouncedPrefixes.ts`, `ripestatRir.ts`, `ripestatDnsChain.ts` | New adapters. The prefix lookup is added to `ripestatNetworkInfo.ts`, and `getBundledRpkiValidation` to `ripestatRpki.ts`. |

Changed: `src/ui/screenState.ts` (rename, `possessedQuery`), `src/ui/flow.ts` (target screen id), `src/ui/app.ts`, `src/ui/bootPlan.ts` (`skipBootScreen` also for `?possessed=`), `src/ui/strings.ts` (remove the placeholder text, add none: new text lives in `src/possessed/strings.ts`), `src/adapters/index.ts` (exports), boundaries test (scan `src/possessed/**`), `scripts/capture-fixtures.mjs` (new captures). Removed: `src/ui/screens/placeholderScreen.ts` (and its test, if one exists).

## Screen state and deep link

```ts
// screenState.ts
export type ScreenId = 'boot' | 'title' | 'loading-game' | 'game' | 'possessed' | 'farewell'; // renamed
export interface ScreenState { /* ...existing... */ possessedQuery: string | null }            // from ?possessed=
export function parsePossessedParam(search: string): string | null;                          // never throws, trims, null when absent or empty
export function initialState(opts: { judgeTour?: boolean; possessedQuery?: string | null } = {}): ScreenState;
```

Reducer changes:

- `boot-done`: `possessedQuery !== null` goes to `possessed`, otherwise `title` (the flow already shows `this.current.screen` after `boot-done`).
- `open-possessed` (title or game) goes to `possessed` and sets `possessedQuery` to `null`.
- `back` from `possessed` goes to `title` and sets `possessedQuery` to `null`.
- Everything else is unchanged, so the existing screen-state tests change only by the renamed id.

`App.show('possessed', state)` builds the screen with `initialQuery: state.possessedQuery`. A non-null query makes the screen fill the input and call `controller.inspect(query)` once it is active. The Possessed_Screen shows a share link `origin + pathname + ?possessed=<canonical>` through `shareLink`, built from the controller's Target, not from the raw query.

## Components and Interfaces

```ts
// config.ts
export const POSSESSED_CONFIG = {
  sample: { max: 12, concurrency: 4 },
  domain: { maxAddresses: 4 },
  chart: { days: 7, maxPoints: 168, width: 640, height: 140 },
  scroll: { maxRoaItems: 5 },
} as const;
```

```ts
// deps.ts
export type SealBadge = 'LIVE_STREAM' | 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';
export interface Stamp { badge: SealBadge; source: string; capturedAt: string }

export interface OriginPair { asn: number; prefix: string }            // canonical prefix
export interface AnnouncedSet { prefixes: readonly string[]; totalAnnounced: number }  // announced now, all of them

export interface SealRow {
  pair: OriginPair;
  status: 'checked' | 'unchecked';
  // checked:
  state?: 'Valid' | 'Invalid' | 'NotFound';
  label?: 'Sealed' | 'Cursed' | 'Unprotected';
  cause?: 'unauthorized-origin-asn' | 'max-length-violation' | 'unspecified';
  roas?: readonly { origin: number; prefix: string; maxLength: number }[];
  stamp?: Stamp;
  // unchecked:
  reason?: string;
}

export interface InspectPort {
  announcedPrefixes(asn: number, signal: AbortSignal): Promise<TelemetryResult<AnnouncedSet>>;
  originOf(prefixOrIp: string, signal: AbortSignal): Promise<TelemetryResult<{ asns: readonly number[]; prefix: string | null }>>;
  domainAddresses(domain: string, signal: AbortSignal): Promise<TelemetryResult<{ addresses: readonly string[] }>>;
  validate(pair: OriginPair, signal: AbortSignal): Promise<TelemetryResult<RpkiValidation>>;
  savedCheck(asn: number, signal: AbortSignal): Promise<TelemetryResult<RpkiValidation> | null>; // bundled single prefix only
  registry(prefix: string, signal: AbortSignal): Promise<TelemetryResult<{ rir: string | null }>>;
  signals(asn: number, win: { fromS: number; untilS: number }, signal: AbortSignal):
    Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]> }>;
}

export interface PossessedView {
  phase: 'idle' | 'resolving' | 'inspecting' | 'done' | 'failed';
  input: { text: string; error: string | null };
  target: { display: string; kind: 'asn' | 'prefix' | 'domain'; shareValue: string } | null;
  notice: string | null;                         // e.g. "Checked 12 of 3,412 announced prefixes" or the saved-check notice
  addresses: { list: readonly string[]; stamp: Stamp } | null;   // domain only
  altar: AltarView;  chart: ChartView;  scroll: ScrollView;     // each has its own status: 'idle'|'loading'|'ready'|'empty'|'failed'
  doctor: string | null;                         // the current Doctor line, after the token guard
  announce: string | null;                       // text for the aria-live region
}
export interface PossessedUiPort { render(v: PossessedView): void; dispose(): void }
export interface PossessedDeps { now(): number; wallNow(): number; inspect: InspectPort; ui: PossessedUiPort }
```

```ts
class PossessedController {
  inspect(rawInput: string): void;          // classify, then run the stations; never throws
  retry(part: 'altar' | 'chart' | 'scroll'): void;
  readonly view: PossessedView;
  dispose(): void;                          // abort, token bump, no later callback
}
```

Each `inspect` call bumps a token and creates one `AbortController`. A result is applied only if its token is current. All awaited port calls are wrapped, so a rejection becomes a `failed` part and a Doctor line, never a throw.

### From the input to Origin_Pairs (`plan.ts`)

1. `classifyTarget(input)`. `unrecognized` gives the bad-input line. For a prefix or bare IP, `isGloballyRoutable` (on the address part) must be true, else the special-use line.
2. **ASN:** `announcedPrefixes(asn)` gives the set announced now. Pairs are `{ asn, prefix }` for each.
3. **Prefix or IP:** `originOf(prefixOrIp)` gives `asns` and the covering announced `prefix`. If `prefix` is null there is nothing announced. If the input prefix is longer than the announced one, the notice says the input is inside it. Pairs are `{ asn, prefix }` for each ASN (MOAS gives several).
4. **Domain:** `domainAddresses(domain)`; keep up to 4 distinct routable addresses in order; call `originOf(address)` for each (concurrency 4); merge and drop duplicate pairs. The addresses are shown with their badge.
5. **Currently announced** (ASN path): `announced-prefixes` returns `data.prefixes[].timelines[]` of the last two weeks. The adapter keeps a prefix only when its last timeline ends at the latest `endtime` seen in the answer. In the first 35 entries checked for AS13335 every timeline ran from 2026-11-09T08:00:00 to 2026-11-23T08:00:00. Task 1.1 confirms the rule on the whole answer and on an ASN that has a withdrawn prefix, and the adapter test documents it.
6. **Sample** (`takeSample`): split the pairs by family. Each family is ordered by prefix length ascending, then by network address (`bigint`) ascending, then by ASN. Take up to 6 of each, and let the other family fill the unused slots, up to 12. No randomness. `checked` is the Sample size and `announced` is `totalAnnounced`.

### Validation and the Seal_Rows

`mapWithConcurrency(sample, 4, pair => validate(pair))`. A `TelemetryResult` with `ok: true` gives a checked row from the adapter's `state`, `gameLabel` and `invalidCause` (the controller copies and never recomputes). `ok: false` gives an unchecked row with a short reason from `error.kind`. Rows are published as they arrive (in sample order), so the altar fills progressively.

### Seal summary (`sealSummary.ts`)

```ts
summarize(rows): {
  sealed: number; cursed: number; unprotected: number; unchecked: number;
  checked: number;                 // sealed + cursed + unprotected
  coveragePercent: number | null;  // round(100 * sealed / checked), null when checked is 0
  verdict: 'cursed' | 'unprotected' | 'clean' | 'none';
  badge: SealBadge | null;         // weakest badge among checked rows
  oldestCapturedAt: string | null;
}
```

Badge order from strongest to weakest: `LIVE_STREAM`, `CACHED_SNAPSHOT`, `HISTORICAL_GHOST`. `verdict`: `cursed` if `cursed > 0`, else `unprotected` if `unprotected > 0`, else `clean` if `checked > 0`, else `none`.

### Doctor lines (`strings.ts`)

| Moment | Text | Note |
| --- | --- | --- |
| Loading | "Let me look inside." | storyboard |
| Clean | "Clean. Every route I checked carries its seal. Whoever runs {asn} knows what they're doing." | storyboard says "Every route carries its seal"; changed because the Sample may be smaller than the announced set |
| Unprotected | "{pct} percent of the routes I checked carry no seal. Anyone could claim them, and many routers would believe it. Here is your scroll." | `{pct}` is Unprotected / checked |
| Cursed | "Cursed. {prefix} is announced in a way the seal forbids. Either the seal is wrong, or someone else is speaking for you. Look now." | storyboard says "your own seal"; the tool cannot know whose network it is |
| Cause, unauthorized origin | "The seal blesses {roaAsn}. {asn} is speaking." | values from `validating_roas` |
| Cause, maxLength | "The seal allows nothing longer than /{maxLength}. This announcement is /{announcedLength}." | storyboard Finale wording reused |
| Cause, unspecified | "The registry says the seal does not match, but not why. I will not guess." | steering: never guess a cause |
| Bad input | "I cannot read that. Give me a domain, an IP prefix or an AS number." | new |
| Special-use address | "That address is private or reserved. It is not announced on the internet, so there is nothing to inspect." | new |
| Nothing announced | "No route is announced for that right now. There is nothing to seal." | new |
| Failure | "The spirits are silent. Try again, or come back later." | new, plus the part's own message |

Tokens come from rows and the adapter values only. `{asn}` is one or more `AS<number>` joined with "and". The Token_Guard (`fillLine`) gives the fallback variant or hides a line with a missing token. No language model.

### Exorcism Scroll (`scroll.ts`, `rirPortals.ts`, `templates.ts`)

`buildScroll(rows, registries)` returns `null` when no row is Cursed or Unprotected. Otherwise:

**ROA_Block** (heading "The ROA to create, at the RIR portal"):

- Intro text: "A ROA is created by the prefix holder at the portal of the RIR that holds the prefix. A router cannot create one."
- For each Unprotected row (cap 5, then "and N more"): `{ prefix, originAsn: 'AS<n>', maxLength: prefixLength }` and the sentence "maxLength {n} means only this exact length is authorized. A longer maxLength lets the origin announce more-specific prefixes under the same ROA."
- For each Cursed row: the cause-specific alternatives of requirement 6.5. The tool does not decide which one is right.
- Registry per prefix: from the `rir` answer, shown as the registry name and its portal name (table below). If several `rirs` entries come back, the one with the latest `last_time` is used. Unknown name: shown as returned, no portal. Empty: "no registry record".

| RIPEstat `rir` value (to confirm in task 1.1) | Portal name (to confirm in task 1.2) |
| --- | --- |
| `APNIC` (seen live) | MyAPNIC |
| `RIPE NCC` | RIPE NCC Access, LIR Portal |
| `ARIN` | ARIN Online |
| `LACNIC` | MiLACNIC |
| `AFRINIC` | MyAFRINIC |

Portal URLs are added only after task 1.2 reads them from the registries' own documentation. Until then the block shows the portal name, not a link.

**ROV_Block** (heading "Route Origin Validation, on your routers"):

- Intro text: "Route Origin Validation is what a router does: it checks each route against the published ROAs and rejects the Invalid ones. It protects your network from other networks' Invalid routes. It does not create a ROA."
- Two templates, each under "template, review before applying", with COPY. Placeholders are `<YOUR_ASN>`, `<RPKI_CACHE_ADDRESS>`, `<RTR_PORT>`, `<NEIGHBOR_ADDRESS>`, `<NEIGHBOR_ASN>`. The user's input never enters a template.

The drafts below show the intended shape. **They are not final.** Task 1.2 checks every line against the vendor documentation. A line that cannot be confirmed becomes a comment saying so (steering: "If unsure of exact syntax, say so in a code comment instead of inventing commands").

```text
! template, review before applying
! Cisco IOS XR. DRAFT: confirm each line against the Cisco BGP configuration guide for your release.
route-policy ROV-DROP-INVALID
  if validation-state is invalid then
    drop
  endif
  pass
end-policy
!
router bgp <YOUR_ASN>
 rpki server <RPKI_CACHE_ADDRESS>
  transport tcp port <RTR_PORT>
 !
 neighbor <NEIGHBOR_ADDRESS>
  remote-as <NEIGHBOR_ASN>
  address-family ipv4 unicast
   route-policy ROV-DROP-INVALID in
  !
 !
!
! Timers, bestpath options and "commit" are not shown. Check the guide for your release.
```

```text
# template, review before applying
# MikroTik RouterOS v7. DRAFT: the filter expression and the property names below are
# NOT confirmed. Check the RouterOS v7 documentation (Routing > BGP, RPKI) for your version.
/routing/rpki
add address=<RPKI_CACHE_ADDRESS> port=<RTR_PORT> group=rpki-group
/routing/filter/rule
add chain=ROV-IN rule="if (rpki invalid) { reject }"
add chain=ROV-IN rule="accept"
/routing/bgp/connection
set [find name=<CONNECTION_NAME>] input.filter=ROV-IN
```

Safety of the text: templates are built from constants and the placeholder list, and ROA items from a canonical prefix and an integer ASN, so no user text can enter router syntax.

### IODA chart (`chart.ts`, `iodaChart.ts`)

- Window: `untilS = floor(now / 300) * 300`, `fromS = untilS - 7 * 86400`. One call to `getOutageSignalPair` gives both series with the same window. `maxPoints` 168, so the step is about one hour.
- `buildChart(series, { width: 640, height: 140 })` returns `segments: [number, number][][]` (the SVG points of each run of non-null values, so a `null` splits the line), the axis ticks (UTC date and hour labels), `min`, `max`, `latest`, `points`, and a `title` text. The y scale runs from 0 to the series `max` (a series with `max === 0` draws a flat line at 0). No smoothing, no interpolation.
- The SVG has `role="img"` and an `aria-label` that repeats the text summary. A `<details>` element holds the same numbers as a table for keyboard and screen reader users.
- `empty` state: no series, or every value `null`: "IODA has no series for AS{n} in this window". Each panel is independent.
- Footnote: "IODA shows signals. It does not say what caused a change." No threshold line, no verdict, no Doctor rule.

### DOM screen

`PossessedScreen` implements `UiScreen`: a `section.fn-screen.fn-possessed` with the loading backdrop, a dark clay panel, the input plate (label, `<input>`, INSPECT `ClayButton`), the Doctor line, the notice, a `role="tablist"` with three tabs (Seal Altar, IODA chart, Exorcism Scroll), the active panel, BACK, and one `aria-live="polite"` region. Reuse `createBackdrop`, `ClayButton`, `createModeMark` for the badges, and the Finale's `announcer`. The screen only renders `PossessedView` and calls controller methods. It makes no network call.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Input not recognized | Bad-input line in `role="alert"`, no request, text kept. |
| Special-use address | Special-use line, no request. |
| `announced-prefixes` fails, bundled `ripestat-rpki-<ASN>` exists | One saved row with CACHED badge and the saved-check notice. |
| `announced-prefixes` fails, no bundled snapshot | Altar `failed` with Try again. Chart still runs for an ASN Target. |
| Prefix not announced | Nothing-announced line, no rows. |
| One `validate` fails | Unchecked row with a reason, others continue. |
| All `validate` calls fail | Altar shows every row unchecked, verdict `none`, failure line. |
| IODA empty or failed | Chart panel message, no line, other panel unaffected. |
| `rir` fails for a prefix | That item shows "registry unknown", Scroll still lists the ROA values. |
| Clipboard denied | "Copy failed, select the text and copy it by hand", text selectable. |
| Port throws or rejects | Caught in the controller, becomes a `failed` part. Nothing reaches the player as an exception. |
| New inspection or dispose | Abort, token bump, late results ignored. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. Properties are the bridge between the human-readable spec and machine-verifiable tests.*

### Property 1: The seal summary is exact and follows the 1:1 mapping (required test)

For any list of rows (checked rows with generated state, cause and badge, and unchecked rows): the Seal_Label of each checked row is exactly `Sealed` for `Valid`, `Cursed` for `Invalid` and `Unprotected` for `NotFound`; `checked = sealed + cursed + unprotected` and excludes unchecked rows; `coveragePercent` is `round(100 * sealed / checked)` and null only when `checked` is 0; the verdict is `cursed` when any Cursed row exists, else `unprotected` when any Unprotected row exists, else `clean` when `checked > 0`, else `none`; the summary badge is the weakest badge of the checked rows and `oldestCapturedAt` is their minimum; every Cursed row yields a non-empty cause text, and `unspecified` yields "cause not reported" and never one of the other two causes.

**Validates: Requirements 4.2, 4.3, 4.5, 4.6, 8.2, 12.1**

### Property 2: The scroll states the right things and nothing wrong (required test)

For any list of rows and registry answers: `buildScroll` is `null` exactly when no row is Cursed or Unprotected; every listed Unprotected row appears with its canonical prefix, `AS<number>` origin and `maxLength` equal to the prefix length; at most 5 prefixes are listed with an "and N more" count for the rest; the registry portal comes from the known table and an unknown or missing registry has no portal; the two ROV templates each contain the label "template, review before applying" and the vendor keywords (`validation-state is invalid` for IOS XR, `/routing/rpki` and `rpki invalid` for RouterOS) once confirmed in task 1.2; no generated string contains the raw input text; and no generated string says that a router creates a ROA or calls an Invalid announcement a hijack.

**Validates: Requirements 6.1 to 6.12, 6.15, 12.2**

### Optional properties

- **Sampling:** the Sample has at most 12 pairs, keeps the fixed order, is deterministic for the same input, contains no duplicate pair, and takes the other family's pairs when one family is short. (Req 3.5)
- **Chart:** every `null` splits a segment, no value is invented, points stay inside the panel, and `min`, `max` and `latest` equal the series values. (Req 5.4, 5.5)
- **Deep link:** `parsePossessedParam` never throws and returns null for an absent or empty value, and `shareLink` round-trips through `classifyTarget`. (Req 7)
- **Screen state:** only the listed transitions, `boot-done` with a query opens `possessed`, `back` clears the query. (Req 1, 7)
- **Token guard:** no shown line contains `{token}` or an empty fill. (Req 9.6)
- **Controller (fake ports):** a rejected port call never throws, a stale result after a new inspection is ignored, dispose runs no later callback, and no `fetch` is made. (Req 1.5, 1.7, 8.7)
- **Adapter parsers (fixtures):** `announced-prefixes`, `rir`, `dns-chain` and the prefix `network-info` reject a payload for another resource, and keep only prefixes announced now. (Req 11)

## Testing Strategy

`vitest` and `fast-check` in `node`, no DOM, no WebGL and no network. Property tests run at least 100 iterations and are tagged `Feature: possessed-utility-mode, Property N: <title>`.

**Required (2 tests):** Property 1 (`src/possessed/__tests__/sealSummary.test.ts`) and Property 2 (`src/possessed/__tests__/scroll.test.ts`). Everything else is optional and marked `*`. Made-up rows are labelled "constructed" in the test name and never shown as telemetry. The adapter parser tests, when written, use the real fixtures that task 2.1 captures. Existing tests that reference `possessed-placeholder` change in the same task as the rename so that the suite stays green.

## Task List Inputs

1. Verify the RIPEstat shapes on the real answers: the currently-announced rule on a whole `announced-prefixes` answer (and the size and time for a large ASN), the `rir` strings for each of the five registries, `dns-chain` for a domain with only IPv6 and for a name that does not exist, and `network-info` for a more-specific prefix. Log in `docs/AGENT_CATCHES.md`.
2. Verify the vendor syntax and the registry portal names and URLs from official documentation with the web fetch tool. Replace any line that cannot be confirmed with a comment.
3. Capture fixtures, add the adapters, export them from the barrel, review.
4. Pure core and the two required tests, then the controller, then the DOM, then the wiring and the placeholder removal.

## Open questions (need your answer before the spec is final)

1. **Country.** You asked for the IODA chart "for the ASN or country". The input types (`classifyTarget`) cannot produce a country, so v1 charts the origin ASN only. The adapter already supports `entityType: 'country'`. To add a country, a real source has to name the country of a prefix (RIPEstat `geoloc` is one candidate, not checked). Do you want it in v1, or later?
2. **Sample cap and disclosure.** Is a Sample of 12 prefixes, broad prefixes first, with "Checked 12 of N announced prefixes", acceptable? A larger cap raises RIPEstat load and wait time (about 6.5 s per uncached validation, 4 at a time).
3. **Doctor wording.** Two storyboard lines changed: the clean line (now "every route I checked") and the cursed line ("the seal" instead of "your own seal"). OK?
4. **Offline demo path.** The deep link `?possessed=AS13335` must always run for judges. The fallback is the bundled `ripestat-rpki-AS13335` snapshot (one prefix), which exists only after data-layer P1-19 runs `npm run ghosts:capture`. Do you want that dependency, or a dedicated bundled capture for this mode?
