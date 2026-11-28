# Design Document

## Overview

Floor 2 (Seance Ward) becomes playable by following the Floor 1 and Finale pattern: `createFloor2()` stays inert, `createFloor2(deps)` activates a pure `Floor2Controller` plus a `Floor2Visuals` class, and `src/ui/app.ts` registers the deps version through `src/ui/floor2Deps.ts`. The controller has no DOM and no Three.js import. All network access goes through the IODA adapter in `src/adapters/ioda.ts`. The verdict comes from `rules.ts`, a pure function. Nothing else decides it.

This revision replaces the two-signal design (BGP, Active Probing) with the three-signal design of the requirements: BGP, Active Probing and the Telescope (`merit-nt`). There is no `GONE` boundary, no `routes-gone` or `routes-down-hosts-up` split, and no RFC 6811 Invalid-origin clause on this floor. The four verdicts are Power Cut, Broken Route, Firewall and Inconclusive, each from one condition over `bgpDrop`, `probeDrop` and `telescopeDrop`.

Findings from reading the code that shape this design:

1. `src/adapters/ioda.ts` has `IodaSignalDatasource = 'bgp' | 'ping-slash24'`, `parseSignals` that keeps only those two, and `getSignals`/`getOutageSignalPair` built around two series. All three need a third branch for `merit-nt`.
2. `src/floors/floor2/metrics.ts` (`computeSignalMetrics`) and `config.ts` (`MetricsConfig`) are signal-agnostic: one call computes one `SignalMetrics` from one `SignalSeries`. No change needed there; it is called once more, for the telescope series.
3. `src/floors/floor2/rules.ts` (`decideVerdict`) and the `RulesConfig` shape need the three-signal rule table. The function becomes a pure function of three metrics instead of two.
4. The greybox (`layout.ts`, `index.ts`) already has three signal candles (`candle-bgp`, `candle-probing`, `candle-telescope`), three flame meshes and `setFlameHeight`. Active mode now uses all three, not two: the earlier plan to remove the telescope candle in active mode no longer applies.
5. The existing Rogers ghost (`data/cache/ghosts/rogers-2022-07-08/`) has `bgp` and `ping-slash24` snapshots only; it needs a `merit-nt` snapshot before it can be scored by the three-signal rules.
6. The Facebook ghost (`data/cache/ghosts/facebook-2021-10-04/`) has only `routing-history` and `bgp-update-activity` RIPEstat snapshots, no IODA series. It cannot be scored and stays an unscored lesson, as the requirements state.
7. `scripts/capture-outage-case.mjs` captures `bgp` and `ping-slash24` for the Rogers ghost; it needs a third call for `merit-nt`.

## The Doctor's three-signal rules

Let `bgpDrop`, `probeDrop` and `telescopeDrop` be the Drop of each signal against its own Baseline, from 0 to 1 (Requirement 2). A missing signal has no Drop.

| Order | Verdict (card) | Signals needed | Condition |
| --- | --- | --- | --- |
| 1 | Power Cut | bgp, ping-slash24, merit-nt | `bgpDrop > 0.50` and `probeDrop > 0.50` and `telescopeDrop > 0.50` |
| 2 | Broken Route | bgp, ping-slash24, merit-nt | `bgpDrop > 0.50` and `probeDrop > 0.50` and `telescopeDrop <= 0.25` |
| 3 | Firewall | bgp, ping-slash24 only | `probeDrop > 0.50` and `bgpDrop <= 0.15`; telescope may be missing or any value |
| 4 | Inconclusive | | none of the above, or bgp or ping-slash24 missing |

A missing telescope blocks Power Cut and Broken Route (they need `telescopeDrop`) but not Firewall.

Evaluation order is 1, 2, 3, 4; it only documents the steering text, because the conditions are mutually exclusive by construction (Requirement 3.6): rule 3 requires `bgpDrop <= 0.15`, rules 1 and 2 require `bgpDrop > 0.50`; rules 1 and 2 differ only on `telescopeDrop` (`> 0.50` versus `<= 0.25`). A `telescopeDrop` above 0.25 and up to 0.50 (inclusive) with `bgpDrop > 0.50` and `probeDrop > 0.50` falls through to Inconclusive, as required by criterion 4: no rule claims that gap zone.

What the rules do not claim: a verdict names a signal pattern, not a cause. No Doctor line names who or what caused an event (Requirement 3.7, 7.2).

There is no `GONE` boundary and no "routes gone" / "routes down, hosts up" split in this revision. The reason string (Requirement 3.8) names the Drop values used, for example `"bgp 94% probe 98% telescope 91%, over 50/50/50 -> power-cut"`. A Firewall verdict with no telescope names only the two it used.

## Metrics definition (reused, extended to three signals)

Unchanged from the existing `metrics.ts`/`computeSignalMetrics` (read and confirmed), called once per signal (three calls: bgp, ping-slash24, merit-nt), each against its own window and baseline. Order of checks in the code: empty series or `step <= 0` gives `'no-signal'`; `step > maxStepSeconds` gives `'bad-step'`; then baseline; then event run.

1. The event part is the points with time `from + i * step >= event.start`. The baseline part is every point before it inside the window (the Case_Window starts 12 h before the event, so this is the 12 h baseline).
2. `baseline` = median of the non-null baseline values. Invalid (`'no-baseline'`) if fewer than `minBaselinePoints` (6) non-null baseline points, or the median is 0.
3. `k = ceil(sustainSeconds / step)` (3600 s gives 2 at a 1800 s step). A run is `k` consecutive non-null event points. `sustainedLow` is the lowest, over all runs, of the highest value inside the run. A single dip never sets it. Invalid (`'no-event-data'`) if the event part has no full run.
3b. Known edge, found in review: at a series step of exactly 3600 s (allowed by `maxStepSeconds`), `k = 1` and a single point sets the Sustained_Low. The fixed 1800 s request step avoids it. Left as is, because `metrics.ts` was confirmed and not changed; lower `maxStepSeconds` to 1800 if this ever matters.
4. `pct = round(100 * sustainedLow / baseline)`, shown as `min(pct, 100)`. `drop = clamp(1 - sustainedLow / baseline, 0, 1)`.
5. No smoothing and no interpolation. A `null` is skipped, never filled, and it breaks a run.
6. **Fixed step.** The Case_Window is `fromS = start - baselineSeconds` to `untilS = min(start + max(durationSeconds, 3600), start + maxEventSeconds)`, giving a 1800 s step. A returned series with `step > maxStepSeconds` (3600 s) makes the signal `'bad-step'`, because the verdict is not stable above that.

`metrics.ts` needs no source change: it already takes one `SignalSeries` and returns one `SignalMetrics | MetricsProblem`. The design only adds a third call site.

## Architecture

```mermaid
flowchart LR
  F[createFloor2 deps] --> C[Floor2Controller]
  C -->|SignalsPort| A[adapters/ioda, three datasources]
  C -->|GhostPort| G[adapters ghost loader]
  A -->|Telemetry + badge| C
  G -->|ghost snapshots + manifest| C
  C --> M[metrics.ts, called per signal, unchanged]
  C --> R[rules.ts, three-signal decideVerdict]
  C --> S[selection.ts pure]
  C --> D[strings.ts + doctor.ts]
  C -->|Floor2VisualsPort| V[Floor2Visuals Three.js, 3 flames]
  C -->|Floor2UiPort| U[HUD, card overlay, aria-live]
  C -->|clock| T[tourScript.ts]
```

Files under `src/floors/floor2/` (new unless noted):

| File | Role |
| --- | --- |
| `index.ts` (changed) | `createFloor2(deps?)`. Inert without deps. In active mode builds all three flames (no candle removed). |
| `layout.ts` (unchanged) | Already has `SIGNAL_CANDLE_NAMES` for all three signals. Adds only the Map_Plane spec. |
| `config.ts` (changed) | Rules become the three-signal thresholds (0.15, 0.25, 0.50); no `goneBgpDrop`. Window, selection, slide and tour sections keep their shape, `selection.datasources` becomes `['bgp', 'ping-slash24', 'merit-nt']`. |
| `phase.ts` | Pure phase transition table. Unchanged shape. |
| `metrics.ts` (unchanged) | `computeSignalMetrics(series, eventStartS, cfg)`. Pure. Called three times per candidate. |
| `rules.ts` (changed) | `decideVerdict(bgp, probing, telescope, cfg)`. Pure. The only place a verdict is decided. New signature, new rule table. |
| `selection.ts` | `pickCandidates(events)`, `caseWindow(event, nowS, cfg)`, `chooseCase(...)`. Requests and scores all three signals per candidate. |
| `doctor.ts` | `contradiction(chosen, decision)`, hint choice, `verdictText`, `timeAgo`, `formatEntity`. Pure. Three-signal hint text. |
| `strings.ts` | Typed Doctor lines with fallback variants and `fillLine` (Token_Guard). |
| `deps.ts` | Ports and `Floor2Deps`. `OutageCase` now carries three series. |
| `controller.ts` | State, selection, card choice, mistakes, Doctor lines, tour tick. |
| `visuals.ts` | `Floor2Visuals`: three flames, Map_Plane with a label canvas texture, planchette slide, region glow, door unlock. |
| `tourScript.ts` | Judge_Tour_Script on the injected clock. |

Changed outside the folder: `src/adapters/ioda.ts` (add `merit-nt`), `src/adapters/index.ts` (export the IODA adapter and ghost types), `src/ui/floor2Deps.ts` (new, like `floor1Deps.ts`), `src/ui/floor2/floor2Ui.ts` (new DOM: HUD badge, card overlay), `src/ui/app.ts` (register Floor2 deps), `scripts/capture-outage-case.mjs` (add the `merit-nt` call for Rogers) and `package.json` (already has `outage:capture`). `.kiro/steering/network-accuracy.md` and `docs/STORYBOARD_AND_GAME_SCRIPT.md` section 7 are updated (Requirement 8). `src/floors/finale` is untouched.

## Data Models

The data model is the TypeScript interfaces in "Components and Interfaces" below: `OutageCase`, `SignalMetrics` (unchanged), `Decision` and the port interfaces of `deps.ts`. There is no database and no persisted schema; every value traces back to an IODA `SignalSeries` or a ghost snapshot file, held in memory for the lifetime of one Floor 2 mount.

| Model | Shape | Source |
| --- | --- | --- |
| `SignalSeries` | `{ entityType, entityCode, entityName, datasource, from, until, step, nativeStep, values }` | `src/adapters/ioda.ts`, unchanged except `datasource` now accepts `merit-nt`. |
| `SignalMetrics` | `{ baseline, sustainedLow, pct, drop }` | `src/floors/floor2/metrics.ts`, unchanged, computed once per signal. |
| `Decision` | `{ verdict, branch, bgp, probing, telescope, reason }` | `src/floors/floor2/rules.ts`, changed to carry a third signal. |
| `OutageCase` | `{ entityType, entityCode, entityName, eventStartS, bgp, probing, telescope, decision, provenance, ghost, unscoredLesson }` | `src/floors/floor2/deps.ts`, changed to carry a third series and the `unscoredLesson` flag for the Facebook fallback. |
| Ghost snapshot file | `{ name, source, capturedAt, provenance: 'HISTORICAL_GHOST', raw }` | `data/cache/ghosts/<id>/*.json`, captured by `scripts/capture-outage-case.mjs` / `capture-ghosts.mjs`, never hand written. |
| Ghost manifest | `{ id, title, occurredAt, snapshots }` | `data/cache/ghosts/<id>/manifest.json`. |

## Components and Interfaces

### Adapter change (`src/adapters/ioda.ts`)

```ts
export type IodaSignalDatasource = 'bgp' | 'ping-slash24' | 'merit-nt';

// parseSignals: the datasource filter grows by one value.
const ds = s['datasource'];
if (ds !== 'bgp' && ds !== 'ping-slash24' && ds !== 'merit-nt') continue;

// getSignals: the validation message lists all three accepted values.
if (params.datasource !== 'bgp' && params.datasource !== 'ping-slash24' && params.datasource !== 'merit-nt') {
  return invalid('datasource must be bgp, ping-slash24 or merit-nt');
}
```

`getOutageSignalPair` (two sequential calls, one shared window) is replaced by a three-call helper. Keeping the "pair" name would misdescribe three series, so the design renames it `getOutageSignalTrio` and keeps `getOutageSignalPair` only if something outside Floor 2 still depends on it (grep shows no other caller, so it is renamed, not duplicated):

```ts
export async function getOutageSignalTrio(
  params: { entityType: 'asn' | 'country'; entityCode: string | number; maxPoints?: number },
  opts: IodaWindowOptions = {},
  ctx?: AdapterContext,
): Promise<{
  bgp: TelemetryResult<SignalSeries[]>;
  ping: TelemetryResult<SignalSeries[]>;
  telescope: TelemetryResult<SignalSeries[]>;
}> {
  // One window for all three calls, so The Doctor never compares series from different time ranges.
  // Three sequential getSignals calls: 'bgp', 'ping-slash24', 'merit-nt'.
}
```

No other field of `SignalSeries`, `OutageEvent` or the envelope parsing changes. `resolveTelemetry`, the cache keys and the snapshot naming already key off `datasource`, so a `merit-nt` request gets its own cache entry for free.

### Config (`config.ts`)

```ts
export const FLOOR2_CONFIG = {
  window: { baselineSeconds: 43_200, maxEventSeconds: 86_400, stepSeconds: 1_800, maxStepSeconds: 3_600 },
  rules: {
    minBaselinePoints: 6,
    sustainSeconds: 3_600,
    powerBgpDrop: 0.50, powerProbeDrop: 0.50, powerTelescopeDrop: 0.50,
    brokenBgpDrop: 0.50, brokenProbeDrop: 0.50, brokenTelescopeDrop: 0.25,
    firewallProbeDrop: 0.50, firewallBgpDrop: 0.15,
  },
  selection: { maxCandidates: 3, timeoutSeconds: 20, eventDays: 7, datasources: ['bgp', 'ping-slash24', 'merit-nt'] },
  slide: { steps: 8 },
  tour: { seconds: 12, slideEnd: 4, readEnd: 6, cardEnd: 9 },
} as const;

export interface MetricsConfig {
  readonly window: { readonly maxStepSeconds: number };
  readonly rules: { readonly minBaselinePoints: number; readonly sustainSeconds: number };
}
export interface RulesConfig {
  readonly rules: {
    readonly powerBgpDrop: number; readonly powerProbeDrop: number; readonly powerTelescopeDrop: number;
    readonly brokenBgpDrop: number; readonly brokenProbeDrop: number; readonly brokenTelescopeDrop: number;
    readonly firewallProbeDrop: number; readonly firewallBgpDrop: number;
  };
}
```

`MetricsConfig` is unchanged (it is shape-identical to today's; `metrics.ts` never knew about signal names). `RulesConfig` drops `goneBgpDrop` and the broken-route "under" pair, and adds `powerTelescopeDrop`, `brokenTelescopeDrop`.

### Metrics and rules (`metrics.ts` unchanged, `rules.ts` changed)

```ts
// metrics.ts: no change. Still one series in, one SignalMetrics | MetricsProblem out.
export function computeSignalMetrics(series: SignalSeries | null | undefined, eventStartS: number, cfg: MetricsConfig): SignalMetrics | MetricsProblem;
```

```ts
// rules.ts
export type Verdict = 'power-cut' | 'broken-route' | 'firewall' | 'inconclusive';
export type Branch = 'power-cut' | 'broken-route' | 'firewall' | 'none';

export interface Decision {
  readonly verdict: Verdict;
  readonly branch: Branch;
  readonly bgp: SignalMetrics | null;
  readonly probing: SignalMetrics | null;
  /** Null when the telescope is missing. A Firewall verdict can still carry a null telescope. */
  readonly telescope: SignalMetrics | null;
  /** Why the verdict is inconclusive, else null. Names which signal if one is missing. */
  readonly reason: MetricsProblem | 'no-rule-matched' | null;
}

export function decideVerdict(
  bgpIn: SignalMetrics | MetricsProblem,
  probingIn: SignalMetrics | MetricsProblem,
  telescopeIn: SignalMetrics | MetricsProblem,
  cfg: RulesConfig,
): Decision {
  const bgp = typeof bgpIn === 'string' ? null : bgpIn;
  const probing = typeof probingIn === 'string' ? null : probingIn;
  const telescope = typeof telescopeIn === 'string' ? null : telescopeIn;
  // bgp and ping-slash24 are needed by every verdict.
  if (bgp === null || probing === null) {
    const reason = typeof bgpIn === 'string' ? bgpIn : (probingIn as MetricsProblem);
    return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason };
  }
  const r = cfg.rules;
  const b = bgp.drop, p = probing.drop;
  const make = (verdict: Verdict, branch: Branch): Decision => ({ verdict, branch, bgp, probing, telescope, reason: null });

  // Firewall needs only bgp and ping-slash24.
  if (p > r.firewallProbeDrop && b <= r.firewallBgpDrop) return make('firewall', 'firewall');
  // Power Cut and Broken Route need all three signals.
  if (telescope === null) {
    return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason: telescopeIn as MetricsProblem };
  }
  const t = telescope.drop;
  if (b > r.powerBgpDrop && p > r.powerProbeDrop && t > r.powerTelescopeDrop) return make('power-cut', 'power-cut');
  if (b > r.brokenBgpDrop && p > r.brokenProbeDrop && t <= r.brokenTelescopeDrop) return make('broken-route', 'broken-route');
  return { verdict: 'inconclusive', branch: 'none', bgp, probing, telescope, reason: 'no-rule-matched' };
}
```

The reason string shown to the player (Requirement 3.8) is built by `doctor.ts` from the three `SignalMetrics.pct` values, not stored on `Decision` itself, matching how the current code keeps display text out of `rules.ts`.

### Ports (`deps.ts`)

```ts
export interface OutageCase {
  entityType: 'asn' | 'country' | 'region'; entityCode: string; entityName: string | null;
  eventStartS: number;
  bgp: SignalSeries; probing: SignalSeries; telescope: SignalSeries;
  decision: Decision;                      // verdict is a Clear_Verdict, or the unscored Facebook lesson
  provenance: { badge: ProvenanceBadge; source: string; capturedAt: string };
  ghost: { id: string; title: string; occurredAt: string } | null;
  /** True only for the Facebook fallback: no card choice, no Mistake counted. */
  unscoredLesson: boolean;
}

export interface SignalsPort {
  events(signal: AbortSignal): Promise<TelemetryResult<OutageEvent[]>>;
  trio(e: OutageEvent, win: { fromS: number; untilS: number; maxPoints: number }, signal: AbortSignal):
    Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]>; telescope: TelemetryResult<SignalSeries[]> }>;
}
export interface GhostPort {
  load(signal: AbortSignal): Promise<OutageCase | null>;      // Rogers ghost, scored
  loadFacebookLesson(signal: AbortSignal): Promise<OutageCase | null>; // unscored Broken Route lesson
}
```

`Floor2HudView`, `Floor2UiPort`, `Floor2VisualsPort` and `Floor2Deps` keep the shape of the earlier design, with `setFlames` taking three normalised values instead of two:

```ts
setFlames(bgp01: number, probing01: number, telescope01: number, reducedMotion: boolean): void;
```

### Event selection (`selection.ts`)

1. `events(signal)` returns the merged events of `country` and `asn`, each with its own provenance. If both fail, go to the ghost.
2. Keep only events whose `datasource` is `bgp`, `ping-slash24` or `merit-nt`. Order by `score` desc, `start` desc, `entityCode` asc. Drop duplicates by `entityType/entityCode`. Keep `maxCandidates`.
3. For each candidate, `win = caseWindow(event)`. Request the trio. A failed signal, no series for the entity, or `step > maxStepSeconds` makes that signal `inconclusive` for that candidate. Never throws.
4. Compute metrics for all three signals and call `decideVerdict`. The first Clear_Verdict wins (Requirement 4.2). Its badge is the weakest of the three signals' badges (`LIVE_STREAM` only when all three are live, otherwise `CACHED_SNAPSHOT`, Requirement 4.3). `capturedAt` is the oldest of the three.
5. The whole loop is bounded by `selection.timeoutSeconds` through one `AbortController`. On timeout, no clear candidate, or no events: fall back per Requirement 4.4 to 4.8.
6. **Event selection order (Requirement 4):**
   1. A `Live_Event` (started within 7 days) with a Clear_Verdict -> `LIVE_STREAM` (or `CACHED_SNAPSHOT` if that result came from a stored response).
   2. Else the Rogers_Ghost, if its Verdict is a Clear_Verdict -> `HISTORICAL_GHOST`.
   3. Else the Facebook_Ghost, as an unscored Broken Route lesson (`unscoredLesson: true`), labeled "historical ghost" -> `HISTORICAL_GHOST`, no card choice, no Mistake counted.
   4. Else no case: the controller enters the `unavailable` phase and unlocks the Finale door.
7. A stale answer (token differs, or disposed) is ignored.

### Planchette, map and visuals

- The Map_Plane and its label canvas, the deterministic `landingSpot` hash, and the stepped Planchette_Slide are unchanged from the earlier design.
- Flames: `setFlameHeight('candle-bgp', pct/100)`, `('candle-probing', pct/100)` and `('candle-telescope', pct/100)`. All three flame meshes and point lights stay (the earlier plan to drop the telescope candle in active mode is reversed). Point lights: 4 room candles + 3 = 7, still under the limit of 8 (matching the comment already in `index.ts`).
- Draw calls added: the Map_Plane (1) and, if the label is a separate plane, 1. The Cards are DOM, so 0. Total at most 2, under the budget of 4.
- The Facebook lesson shows no candles with live values (it has no IODA series): the Map_Plane label and a Doctor line describe it as a BGP withdrawal observed in RIPEstat data (Requirement 7.6), and the player proceeds straight to the Finale door without a card choice (Requirement 4.7).

### Tarot overlay (DOM)

Unchanged from the earlier design: `Floor2Ui.showCards` renders a dialog with three buttons (The Power Cut, The Broken Route, The Firewall), each with a plain-words description, focus trap, Escape, `aria-disabled`/"burned" text for burned cards. The overlay is skipped entirely for the Facebook lesson (Requirement 4.7).

### Doctor lines (`strings.ts`, `doctor.ts`)

| Moment | Text |
| --- | --- |
| Planchette stops | "The spirits point to {entity}. Something went wrong there {timeAgo}." |
| Reading candles | "The routes are at {bgpPct} percent of their own normal. The living answer at {probePct} percent. The background hum of the network sits at {telescopePct} percent." |
| Hint, Power Cut | "All three flames have fallen together. The routes are gone, the voices are gone, and even the background hum of the network has dropped. That is what a power cut looks like from outside." |
| Hint, Broken Route | "The routes and the voices have both fallen, but the background hum of the network is barely changed. The roads vanished from the map; the house may still be lit." |
| Hint, Firewall | "The routes are still announced to the world, yet no one answers. The door exists, but it is as if it were bolted from inside." |
| Hint, Inconclusive | "The evidence is incomplete or mixed, so no outage pattern can be named. The Doctor will not guess." |
| Wrong card, signal still up | "No. {signal} is still at {value} percent of normal. A {wrongCard} would have taken it down too." |
| Wrong card, signal already down | "No. {signal} is already down at {value} percent of normal. A {wrongCard} would have left it standing." |
| Correct | "Well read. {entity}: {verdictText}. The flames show the pattern, not the cause. Real people lost their connection to the world in this event. Remember that." |
| Facebook lesson | "This is a borrowed memory: in October 2021, a giant social network's own routes vanished from RIPEstat's record of the internet's map, a Broken Route pattern, told here as a historical ghost. No card to place, no cause to name." |

`verdictText` per verdict: `power-cut` "all three signals fell together"; `broken-route` "routes and hosts both fell, the background hum barely moved"; `firewall` "routes still announced, nothing answering". No line states a cause. ASNs appear as `AS812` (Requirement 7.4). Every percent carries a Provenance_Badge (Requirement 7.3).

`contradiction(chosen, decision)` compares the state each card needs with the real state, signal order BGP, then Probing, then Telescope, and returns the first signal that differs with its real percent and a `direction` of `still-up` or `already-down`. Needs: The Power Cut = all three drops over 0.50. The Firewall = BGP drop 0.15 or less, Probing drop over 0.50. The Broken Route = BGP and Probing drops over 0.50, Telescope drop 0.25 or less.

### Judge Tour (`tourScript.ts`)

Unchanged shape: pure function of `elapsedS` returning the step: `slide` (0 to 4 s), `read` (4 to 6 s), `card` (6 to 9 s, the card is the one of `decision.verdict`), `correct` (9 to 12 s, door unlock). Total 12 s (Requirement 9.1, matches the storyboard's section 7 line, Requirement 8.3). No network: it follows the same fallback order as live play (Requirement 9.3) — Rogers ghost if clear, else the Facebook lesson within the same 12 seconds. Missing both: unavailable state with a continue path.

## Ghost data

**Rogers AS812, 2022-07-08** gets a third snapshot added by `scripts/capture-outage-case.mjs`: `ghost-rogers-2022-07-08-ioda-signals-asn-812-merit-nt`, captured over the same Case_Window as the existing `bgp` and `ping-slash24` files, with `source`, `capturedAt` (ISO 8601 UTC) and the untouched `raw` (Requirement 6.1, 6.2). The manifest's `snapshots` list grows by one entry. If IODA returns no `merit-nt` series for that date, the script saves the empty response, it is recorded in `docs/AGENT_CATCHES.md`, and the Rogers_Ghost is scored from bgp and ping-slash24 only (Firewall or Inconclusive, Requirement 6.3). If that is Inconclusive, the Facebook fallback carries the floor.

**Facebook AS32934, 2021-10-04** stays exactly as captured (`routing-history` and `bgp-update-activity` from RIPEstat, no IODA series, so it cannot be scored). It is the fixed unscored Broken Route lesson of Requirement 4.5 and 7.6, not a candidate for `decideVerdict`.

The loader reads `data/cache/ghosts/<eventId>/manifest.json` and the named snapshots through the existing `findGhost` and `listGhostEvents`. A Rogers snapshot set without `bgp` or `ping-slash24` makes `GhostPort.load` return null (falls through to the Facebook lesson). A missing `merit-nt` snapshot does not: the rules engine then scores bgp and ping-slash24 only, so the result is Firewall or Inconclusive.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Events request fails or times out | Go to the Rogers_Ghost. |
| A candidate's signals fail, are empty, or the step is above 3600 s | That signal is a problem; the candidate is Inconclusive with the reason naming it. Next candidate. |
| No baseline or too few event points, for any of the three signals | Inconclusive. Next candidate. |
| No Clear_Verdict in live data | Rogers_Ghost, badge `HISTORICAL_GHOST`. |
| Rogers_Ghost missing a signal, malformed, or Inconclusive | Facebook_Ghost lesson, badge `HISTORICAL_GHOST`, unscored, no card choice. |
| Facebook_Ghost also unavailable | `unavailable` phase: Try again, Back to title; Finale door unlocks anyway (Requirement 4.8). |
| Selection over `timeoutSeconds` | Abort, fall through to Rogers_Ghost. |
| Wrong card | Mistake +1, card burned, same phase. |
| Burned card chosen again, or choice outside `choosing` | Rejected, state unchanged. |
| Doctor line token missing | Token_Guard: fallback variant, else not shown. |
| Unmount during selection | Abort signal, token bump, no later callback. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. Properties are the bridge between the human-readable spec and machine-verifiable tests.*

### Property 1: The rules engine gives exactly the verdict of the three-signal rule table

For any triple of valid Signal_Metrics (drops from 0 to 1, or a missing-signal marker), `decideVerdict` returns `power-cut` when `bgpDrop > 0.50` and `probeDrop > 0.50` and `telescopeDrop > 0.50`; `broken-route` when `bgpDrop > 0.50` and `probeDrop > 0.50` and `telescopeDrop <= 0.25`; `firewall` when `probeDrop > 0.50` and `bgpDrop <= 0.15`, regardless of `telescopeDrop`; and `inconclusive` for every other combination. A missing bgp or ping-slash24 always gives `inconclusive`. A missing telescope gives `inconclusive` unless the Firewall condition matches, in which case `firewall` is returned. The `reason` names the missing signal when that applies. The three conditions never overlap for the same input. Scaling the baseline and sustained low of a signal by the same positive factor does not change the verdict (baseline-relative, never absolute). The returned metrics equal the inputs.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8**

### Property 2: Event selection picks the first clear live verdict, else Rogers, else Facebook, else unavailable

Optional: this property documents the intended behavior. Its test is optional (task 6.2); only Property 1 has a required test.

For any ordered list of candidate events with generated per-signal verdicts and any combination of Rogers_Ghost and Facebook_Ghost availability: only events whose datasource is `bgp`, `ping-slash24` or `merit-nt` are candidates; the case used is the first `Live_Event` candidate with a Clear_Verdict, badged `LIVE_STREAM` (or `CACHED_SNAPSHOT` when that live result came from a stored response); when no live candidate is clear, the Rogers_Ghost is used if its verdict is a Clear_Verdict, badged `HISTORICAL_GHOST`; when the Rogers_Ghost is Inconclusive or unusable, the Facebook_Ghost is used as an unscored lesson (`unscoredLesson: true`, no card choice, no Mistake), badged `HISTORICAL_GHOST`; when neither ghost is usable, the result is the `unavailable` phase with the Finale door unlocked and no `OutageCase`. A live case's badge is never `HISTORICAL_GHOST`, and a stale result (after dispose, or a token mismatch) is ignored.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8**

## Testing Strategy

Only the rules engine tests below are required (Requirement 10, task 2.2). Every other Floor 2 test is optional: the event selection property (Property 2, task 6.2), adapter tests, phase machine, metrics edge cases, controller example tests, UI tests and the tour script.

1. **Rules engine tests (`rules.test.ts`), Property 1.** `fast-check`, at least 100 runs, Node only:
   - One constructed input for each of Power Cut, Broken Route, Firewall and Inconclusive (Requirement 10.1).
   - A missing bgp gives Inconclusive and a missing ping-slash24 gives Inconclusive, even with the other signals matching a clear condition. A missing telescope gives Inconclusive for Power Cut and Broken Route inputs and still gives Firewall for a Firewall input (Requirement 10.2).
   - A property run across generated drop triples with each signal optionally missing (including boundary values 0, 0.15, 0.25, 0.50 and their neighbours) showing no verdict other than Inconclusive is returned unless the needed signals are present (all three for Power Cut and Broken Route, bgp and ping-slash24 for Firewall), and that the returned verdict always matches the rule table exactly (Requirement 10.3).
   - All other Floor 2 tests are optional (Requirement 10.4).
