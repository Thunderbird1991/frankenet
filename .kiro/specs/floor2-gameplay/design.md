# Design Document

## Overview

Floor 2 (Seance Ward) becomes playable by following the Floor 1 and Finale pattern: `createFloor2()` stays inert, `createFloor2(deps)` activates a pure `Floor2Controller` plus a `Floor2Visuals` class, and `src/ui/app.ts` registers the deps version through `src/ui/floor2Deps.ts`. The controller has no DOM and no Three.js import. All network access goes through the IODA adapter in `src/adapters/ioda.ts`. The verdict comes from `rules.ts`, a pure function. Nothing else decides it.

Decisions taken by the maintainer on 2026-11-23, all applied in this design:

1. **Rules: option A, the depth split.** Steering `network-accuracy.md` (Doctor rules 1 and 3), the section 7 hint lines of the storyboard and the known-issue line of `docs/PROGRESS.md` are updated.
2. **`GONE = 0.90` is a placeholder.** After a real two-signal ghost is captured, the verdict is checked against it and the result is logged in `docs/AGENT_CATCHES.md` (requirement 10.6, task 4.5).
3. **The ghost is a real IODA event, not Facebook 2021.** The IODA retention probe was done first. Rogers AS812 on 2022-07-08 qualifies, so it is the ghost. Optus AS4804 (2023-11-08) is the next candidate and is probed only if the Rogers capture fails. If neither works, the best recent clear live event is bundled as a `CACHED_SNAPSHOT`. Facebook 2021 stays in the Doctor's story text only.
4. **Hint wording states only what the signals show.**

Findings from reading the code and the data that shape this design:

1. `getOutageEvents` and `getOutageSignalPair` already exist in `src/adapters/ioda.ts`, go through `resolveTelemetry` (so the badge and `capturedAt` are right on every path) and compute no verdict. `getOutageSignalPair` uses one shared window for both signals. The module is not exported from the barrel `src/adapters/index.ts` (data-layer P1-20 extends it), so task 2.1 adds the export.
2. In the browser the IODA base is `/api/ioda`, served by `netlify/functions/ioda.ts` (path allowlist for events, summary and `signals/raw/(asn|country|region)/<code>`) and a dev proxy. Data-layer P1-8 to P1-10b are still unticked, so task 1.1 confirms the proxy in a real run before the floor relies on live data.
3. `ioda.ts` returns `SignalSeries` with `from`, `until`, `step` and `values` (`null` gaps kept), and `OutageEvent` with `start` and `durationSeconds` in epoch seconds. The time of point `i` is `from + i * step`. IODA aligns `from` down to a multiple of `step` (a request from 1657226640 came back from 1657225800).
4. The events endpoint accepts `entityCode` (`outages/events?entityType=asn&entityCode=812&from&until`) and returns one event per datasource, including `merit-nt` (the telescope), which this floor does not use.
5. The greybox already has the three signal candles, three `tarot-*` props, a `planchette`, the ouija table, the `finale-door` (locked, with `finale-door-zone`) and `setFlameHeight(name, normalised)`. Active mode removes the telescope candle and keeps the rest.
6. **IODA retention (probed 2026-11-23, logged in `docs/AGENT_CATCHES.md`).** `signals/raw/asn/13335` returned `data: [[]]` for 2021-10-04, 2021-11-15, 2021-12-15 and 2022-01-15, and both series for AS812 on 2022-07-07 to 2022-07-09. The retention starts between 2022-01-15 and 2022-07-08. So the Facebook 2021 event cannot be a data ghost.
7. **The verdict depends on the series step.** The real Rogers series reads as a BGP drop of 0.949 at a 1800 s step (Broken Route, "routes gone") and 0.837 at a 3600 s step (Power Cut), because the BGP series flaps. The design therefore fixes the step (see "Metrics definition").

## The Doctor's rules for Floor 2 (final, option A)

Let `bgpDrop` and `probeDrop` be the drop of each signal against its own baseline, from 0 to 1, and `GONE = 0.90`.

| Order | Verdict (card) | Condition | Rule branch |
| --- | --- | --- | --- |
| 1 | Power or physical blackout (The Power Cut) | `probeDrop > 0.50` and `0.50 < bgpDrop < GONE` | `both-down` |
| 2 | Firewall or traffic shutdown (The Firewall) | `probeDrop > 0.50` and `bgpDrop < 0.15` | `routes-up-hosts-down` |
| 3a | BGP routing failure (The Broken Route) | `bgpDrop > 0.40` and `probeDrop < 0.30` | `routes-down-hosts-up` |
| 3b | BGP routing failure (The Broken Route) | `bgpDrop >= GONE` and `probeDrop > 0.50` | `routes-gone` |
| 4 | Inconclusive | anything else, or a missing signal | none |

Evaluation order is 1, 2, 3a, 3b. The conditions do not overlap, so the order only documents the steering text. The RFC 6811 Invalid-origin branch of rule 3 is not evaluated on this floor, because Floor 2 makes no RIPEstat or Radar call (code comment in `rules.ts`).

What the rules do not claim: a verdict names a signal pattern, not a cause. `routes-gone` is the same pattern for a deliberate withdrawal, a configuration mistake and a site-wide power loss that takes every router down. No Doctor line names who or what caused an event.

### What the real data shows

| Real event | Series step | `bgpDrop` | `probeDrop` | Verdict |
| --- | --- | --- | --- | --- |
| Rogers AS812, 2022-07-08, anchor 08:40:00Z (hand computed from the fetched IODA series, see `docs/AGENT_CATCHES.md`) | 1800 s | 0.949 | 0.989 | Broken Route, `routes-gone` |
| same event | 3600 s | 0.837 | 0.989 | Power Cut |

The BGP series for this event flaps between about 21,400 and under 300 visible prefixes. At 1800 s the boundary `GONE = 0.90` is 0.05 below the measured drop, so this event confirms the placeholder only weakly. Task 4.5 recomputes both numbers from the captured files with the real code and logs whether the boundary holds. A second real event would be needed to test it properly.

### Metrics definition

For one signal with `values` (the `null` gaps kept), `from` and `step`:

1. The event part is the points with time `from + i * step >= event.start`. The baseline part is the points before it.
2. `baseline` = median of the non-null baseline values. Invalid (`'no-baseline'`) if there are fewer than `minBaselinePoints` (6) non-null baseline points or the median is 0.
3. `k = ceil(sustainSeconds / step)` (3600 s gives 2 at a 1800 s step). A run is `k` consecutive non-null event points. `sustainedLow` = the lowest, over all runs, of the highest value inside the run. A single dip never sets it. Invalid (`'no-event-data'`) if the event part has no run.
4. `pct = round(100 * sustainedLow / baseline)`, shown as `min(pct, 100)`. `drop = clamp(1 - sustainedLow / baseline, 0, 1)`.
5. No smoothing and no interpolation. A `null` is skipped, never filled, and it breaks a run.
6. **Fixed step.** The Case_Window is `fromS = start - baselineSeconds` to `untilS = min(start + max(durationSeconds, 3600), start + maxEventSeconds)`, and `maxPoints = clamp(round((untilS - fromS) / stepSeconds), 1, 1000)`, so the step is 1800 s. A returned series with `step > maxStepSeconds` (3600 s) makes the candidate `inconclusive: 'bad-step'`, because the verdict is not stable above that.

## Architecture

```mermaid
flowchart LR
  F[createFloor2 deps] --> C[Floor2Controller]
  C -->|SignalsPort| A[adapters/ioda]
  C -->|GhostPort| G[adapters ghost loader]
  A -->|Telemetry + badge| C
  G -->|ghost snapshots + manifest| C
  C --> M[metrics.ts + rules.ts pure]
  C --> S[selection.ts pure]
  C --> D[strings.ts + doctor.ts]
  C -->|Floor2VisualsPort| V[Floor2Visuals Three.js]
  C -->|Floor2UiPort| U[HUD, card overlay, aria-live]
  C -->|clock| T[tourScript.ts]
```

Files under `src/floors/floor2/` (new unless noted):

| File | Role |
| --- | --- |
| `index.ts` (changed) | `createFloor2(deps?)`. Inert without deps. In active mode builds two flames, no telescope candle. |
| `layout.ts` (changed, additive) | Adds `FLOOR2_ACTIVE_CANDLES` (the two names) and the Map_Plane spec. Existing constants stay for the inert floor. |
| `config.ts` | Thresholds, window and step, selection, slide spots and steps, tour times. |
| `phase.ts` | Pure phase transition table. |
| `metrics.ts` | `computeSignalMetrics(series, eventStartS, cfg)`. Pure. |
| `rules.ts` | `decideVerdict(bgp, probing, cfg)`. Pure. The only place a verdict is decided. |
| `selection.ts` | `pickCandidates(events)`, `caseWindow(event, nowS, cfg)` and `chooseCase(...)`. Pure ordering and the choose loop over ports. |
| `doctor.ts` | `contradiction(chosen, decision)`, hint choice, `verdictText`, `timeAgo`, `formatEntity`. Pure. |
| `strings.ts` | Typed Doctor lines with fallback variants and `fillLine` (Token_Guard). |
| `deps.ts` | Ports and `Floor2Deps`. |
| `controller.ts` | State, selection, card choice, mistakes, Doctor lines, tour tick. |
| `visuals.ts` | `Floor2Visuals`: two flames, Map_Plane with a label canvas texture, planchette slide, region glow, door unlock. |
| `tourScript.ts` | Judge_Tour_Script on the injected clock. |

Changed outside the folder: `src/adapters/index.ts` (export the IODA adapter and ghost types), `src/ui/floor2Deps.ts` (new, like `floor1Deps.ts`), `src/ui/floor2/floor2Ui.ts` (new DOM: HUD badge, card overlay), `src/ui/app.ts` (register Floor2 deps), `scripts/capture-outage-case.mjs` and `package.json` (`npm run outage:capture`). `src/floors/finale` is untouched.

## Components and Interfaces

```ts
// config.ts
export const FLOOR2_CONFIG = {
  window: { baselineSeconds: 43_200, maxEventSeconds: 86_400, stepSeconds: 1_800, maxStepSeconds: 3_600 },
  rules: {
    minBaselinePoints: 6,
    sustainSeconds: 3_600,
    powerProbeDrop: 0.50, powerBgpDrop: 0.50,
    goneBgpDrop: 0.90,                         // placeholder, checked after the ghost capture (task 4.5)
    firewallProbeDrop: 0.50, firewallBgpDrop: 0.15,
    brokenBgpDrop: 0.40, brokenProbeDrop: 0.30,
  },
  selection: { maxCandidates: 3, timeoutSeconds: 20, eventDays: 7, datasources: ['bgp', 'ping-slash24'] },
  slide: { steps: 8, spots: [/* fixed [x, z] points on the Map_Plane */] },
  tour: { seconds: 12, slideEnd: 4, readEnd: 6, cardEnd: 9 },
} as const;
```

```ts
// metrics.ts, rules.ts
export interface SignalMetrics { baseline: number; sustainedLow: number; pct: number; drop: number }
export type MetricsProblem = 'no-baseline' | 'no-event-data' | 'no-signal' | 'bad-step';
export type Verdict = 'power-cut' | 'firewall' | 'broken-route' | 'inconclusive';
export interface Decision {
  verdict: Verdict;
  branch: 'both-down' | 'routes-up-hosts-down' | 'routes-down-hosts-up' | 'routes-gone' | 'none';
  bgp: SignalMetrics | null; probing: SignalMetrics | null;
  reason: MetricsProblem | 'no-rule-matched' | null;   // why it is inconclusive
}
export function computeSignalMetrics(s: SignalSeries, eventStartS: number, cfg): SignalMetrics | MetricsProblem;
export function decideVerdict(bgp: SignalMetrics | MetricsProblem, probing: SignalMetrics | MetricsProblem, cfg): Decision;
```

```ts
// deps.ts
export interface OutageCase {
  entityType: 'asn' | 'country' | 'region'; entityCode: string; entityName: string | null;
  eventStartS: number;
  bgp: SignalSeries; probing: SignalSeries;
  decision: Decision;                      // verdict is a Clear_Verdict
  provenance: { badge: ProvenanceBadge; source: string; capturedAt: string };
  ghost: { id: string; title: string; occurredAt: string } | null;
}
export interface SignalsPort {
  events(signal: AbortSignal): Promise<TelemetryResult<OutageEvent[]>>;               // country + asn, merged by the port
  pair(e: OutageEvent, win: { fromS: number; untilS: number; maxPoints: number }, signal: AbortSignal):
    Promise<{ bgp: TelemetryResult<SignalSeries[]>; ping: TelemetryResult<SignalSeries[]> }>;
}
export interface GhostPort { load(signal: AbortSignal): Promise<OutageCase | null>; } // events + both series, or null
export interface Floor2HudView {
  badge: 'LIVE' | 'CACHED' | 'HISTORICAL_GHOST' | null;      // null while loading
  entity: string | null; capturedAt: string | null; source: string | null;
  notice: string | null;                                       // ghost notice
  loadingText: string | null;
}
export interface Floor2UiPort {
  setHud(v: Floor2HudView): void;
  showCards(c: { cards: readonly CardView[]; onChoose(card: Card): void; onClose(): void } | null): void; // null closes
  setCandleText(t: { bgp: string; probing: string } | null): void;
  announce(text: string): void;
  showUnavailable(h: { onTryAgain(): void; onTitle(): void; onContinue: (() => void) | null }): void;
  dispose(): void;
}
export interface Floor2VisualsPort {
  setFlames(bgp01: number, probing01: number, reducedMotion: boolean): void;
  setMapLabel(text: string): void;
  slidePlanchette(spot: number, steps: number, reducedMotion: boolean): void;   // stepped on the Stop_Motion_Clock
  flyCardToPlanchette(card: Card): void;                                         // tour only
  glowRegion(on: boolean): void;
  unlockDoor(): void;
}
export interface Floor2Deps {
  now(): number; wallNow(): number;
  signals: SignalsPort; ghost: GhostPort;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): 'strobe' | 'pulse'; reducedMotion(): boolean; judgeTour(): boolean;
  ui: Floor2UiPort; visuals: () => Floor2VisualsPort | null;
  engine: { suspendInput(): void; resumeInput(): void };
}
```

Controller outline:

```ts
class Floor2Controller {
  mount(): void;                          // loading, then selection (or ghost in the Judge Tour)
  chooseCard(c: Card): 'correct' | 'wrong' | 'rejected';
  openCards(): boolean;                   // only in phase choosing
  tick(nowMs: number): void;              // slide steps, tour script
  readonly phase: Floor2Phase;
  readonly mistakes: number;
  readonly dataUsed: OutageCase['provenance'] | null;
  dispose(): void;                        // abort, clear, no later callbacks
}
```

### Event selection (`selection.ts`)

1. `events(signal)` returns the merged events of `country` and `asn` (two adapter calls), each with its own provenance. If both fail, go to the ghost.
2. Keep only events whose `datasource` is `bgp` or `ping-slash24`. Order by `score` desc, `start` desc, `entityCode` asc. Drop duplicates by `entityType/entityCode`. Keep `maxCandidates`. The same function picks the anchor event of a ghost from its captured events file, so live and ghost use one rule.
3. For each candidate, `win = caseWindow(event)` as in "Metrics definition" item 6 (`untilS` also capped at the current time rounded to 5 minutes). Request the pair. A failed signal, no series for the entity, or `step > maxStepSeconds` gives an `inconclusive` reason. Never throws.
4. Compute metrics and `decideVerdict`. The first Clear_Verdict becomes the Outage_Case. Its badge is the weaker of the two signals' badges (`LIVE_STREAM` only when both are live, otherwise `CACHED_SNAPSHOT`). `capturedAt` is the older of the two.
5. The whole loop is bounded by `selection.timeoutSeconds` through one `AbortController`. On timeout, no clear candidate, or no events: `ghost.load()`.
6. A ghost goes through the same `decideVerdict`. An `inconclusive` ghost is not used.
7. A stale answer (token differs, or disposed) is ignored.

### Planchette, map and visuals

- The Map_Plane is a flat box on the ouija table top with one `CanvasTexture` for the label (the entity name and the event start, both taken from the case, never typed in). The canvas is redrawn only when the case changes. The glow region is the same mesh with an emissive step.
- `landingSpot(entityCode, spots)` is a deterministic hash of the entity code (for example the sum of char codes modulo the number of spots). No `Math.random()`.
- The Planchette_Slide moves the planchette from its rest position to the spot in `slide.steps` equal steps, one step per Stop_Motion_Clock tick. `update()` of the greybox idle sway is replaced in active mode.
- Flames: `setFlameHeight('candle-bgp', pct/100)` and `('candle-probing', pct/100)`. Both flame meshes and their point lights come from the existing code path, minus the telescope one. Point lights: 4 room candles + 2 = 6.
- Draw calls added: the Map_Plane (1) and, if the label is a separate plane, 1. The Cards are DOM, so 0. Total at most 3, under the budget of 4.

### Tarot overlay (DOM)

`Floor2Ui.showCards` renders a dialog with three buttons (Power Cut, Firewall, Broken Route), each with a plain-words description ("both lines fell together", "routes still announced, nothing answers", "routes gone"). Focus trap, Escape closes, burned cards get `aria-disabled` and the text "burned". Choosing calls `onChoose`. The burn effect is a CSS class, off under `pulse` or reduced motion (text only). The overlay releases pointer lock on open and restores it on close, as the Finale's Grimoire does.

### Doctor lines (`strings.ts`, `doctor.ts`)

Lines follow section 7, with the hint lines as updated in the storyboard on 2026-11-23:

| Moment | Text |
| --- | --- |
| Planchette stops | "The spirits point to {entity}. Something went wrong there {timeAgo}." |
| Reading candles | "The routes are at {bgpPct} percent of their own normal. The living answer at {probePct} percent." |
| Hint, `both-down` | "Both flames have fallen together. The routes are partly gone and so are the voices." |
| Hint, `routes-up-hosts-down` | "The routes are still announced to the world, yet no one answers. The door exists, but someone has bolted it from inside." |
| Hint, `routes-down-hosts-up` | "The routes have vanished from the map, but the few who can still be reached answer clearly. The road is gone, not the house." |
| Hint, `routes-gone` | "The routes have vanished from the map, and with them every road to the house. Whether the house still stands, these two flames cannot tell." |
| Wrong card, signal still up | "No. {signal} is still at {value} percent of normal. A {wrongCard} would have taken it down too." |
| Wrong card, signal already down | "No. {signal} is already down at {value} percent of normal. A {wrongCard} would have left it standing." |
| Correct | "Well read. {entity}: {verdictText}. The flames show the pattern, not the cause. Real people lost their connection to the world in this event. Remember that." |
| Story, `routes-gone` only | "Once, in October 2021, a giant social network's routes vanished from the map. Remember that one." |

`verdictText` per branch: `both-down` "both signals fell together, with some routes still announced"; `routes-up-hosts-down` "routes still announced, nothing answering"; `routes-down-hosts-up` "routes gone, hosts still answering"; `routes-gone` "routes gone and no one answering". The card names (The Power Cut, The Firewall, The Broken Route) are game names and stay on the cards, and no line says the cause of the event.

The story line is not telemetry. It carries no value, no badge and no data, it is stored in `strings.ts`, and it is not offered as the case's data.

`contradiction(chosen, decision)` compares the state each card needs with the real state, signal order BGP then Probing, and returns the first signal that differs with its real percent and a `direction` of `still-up` (the card expects it down, it is up) or `already-down` (the card expects it up or only partly down, it is lower). Needs: The Power Cut = BGP down but not gone (drop 0.50 to 0.90), Probing down. The Firewall = BGP up (drop under 0.15), Probing down. The Broken Route = BGP down by over 0.40 with Probing up (`routes-down-hosts-up`), or BGP gone (0.90 or more) with Probing down (`routes-gone`); which of the two applies is taken from the real Probing state (down gives `routes-gone`, up gives `routes-down-hosts-up`). The returned signal name and percent always come from the case's Signal_Metrics.

Terminology kept from the steering: the three cards map to "Power or physical blackout", "Firewall or traffic shutdown" and "BGP routing failure". No line says a router "creates a ROA", and no RPKI wording appears on this floor.

### Judge Tour (`tourScript.ts`)

Pure function of `elapsedS` returning the step: `slide` (0 to 4 s), `read` (4 to 6 s), `card` (6 to 9 s, the card is the one of `decision.verdict`), `correct` (9 to 12 s, door unlock). The controller's `tick` applies each step once. No network: `ghost.load()` first, then the bundled case. Missing both: unavailable state with a continue path (Finale pattern).

## Ghost and bundled data

A usable ghost has the IODA events response and both signal responses for one entity, real, captured by script, each with `name`, `source` (the request URL, which holds the window), `capturedAt`, `provenance: "HISTORICAL_GHOST"` and the untouched `raw`, and a manifest (`id`, `title`, `occurredAt`, `snapshots`). The anchor event of the ghost is chosen from the captured events by the same function as the live floor (item 2 of "Event selection"), so the ghost is not a special case for the rules.

**The ghost: Rogers AS812, 2022-07-08.** Real values read from IODA (logged in `docs/AGENT_CATCHES.md`):

| Item | Value |
| --- | --- |
| Entity | AS812 (ROGERS-COMMUNICATIONS) |
| Anchor event | `ping-slash24`, start 1657269600 (2022-07-08T08:40:00Z), duration 92,400 s, score 87,815.8 (highest of the `bgp` and `ping-slash24` events) |
| Other IODA events seen | `bgp`, start 1657269900 (08:45:00Z); `merit-nt`, start 1657269840 (08:44:00Z), ignored by this floor |
| Case_Window | from 1657226400 to 1657356000, `maxPoints` 72, step 1800 s |

Planned files in `data/cache/ghosts/rogers-2022-07-08/` (names follow the data layer: `<stamp>__ghost-<event>-<what>.json`):

- `ghost-rogers-2022-07-08-ioda-events-asn-812`
- `ghost-rogers-2022-07-08-ioda-signals-asn-812-bgp`
- `ghost-rogers-2022-07-08-ioda-signals-asn-812-ping-slash24`
- `manifest.json`

**Proposed manifest, not yet written. The maintainer confirms `title` and `occurredAt` first (task 1.3):**

```json
{
  "id": "rogers-2022-07-08",
  "title": "AS812 (ROGERS-COMMUNICATIONS) outage seen by IODA",
  "occurredAt": "2022-07-08T08:40:00Z",
  "snapshots": [ "...the three snapshot names above..." ]
}
```

`occurredAt` is the start of the earliest IODA event for AS812 in this cluster (the `ping-slash24` event, read from the events endpoint). The title says what IODA saw and claims no cause. It does not say what Rogers reported, because the signals cannot show a cause.

**Fallbacks, in order:** (1) if the Rogers capture fails any check (a signal missing, `step` above 3600 s, or the Rules_Engine gives `inconclusive`), probe Optus AS4804 around 2023-11-08 the same way, with the start time read from the events endpoint; (2) if neither works, bundle the best recent clear live event as a `CACHED_SNAPSHOT` with `scripts/capture-outage-case.ts`, which runs the same selection and writes nothing when the verdict is `inconclusive`. Such an event may not exist in a given week, and then the gap is recorded in `docs/PROGRESS.md` and the Judge Tour follows requirement 9.5.

**Facebook 2021** is in the story line only. No Facebook file is used as data.

The loader reads `data/cache/ghosts/<eventId>/manifest.json` and the named snapshots through the existing `findGhost` and `listGhostEvents`. A snapshot set with only one signal makes the Ghost_Port return null.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Events request fails or times out | Go to the ghost. |
| A candidate's signals fail, are empty, or the step is above 3600 s | That candidate is `inconclusive` with its reason. Next candidate. |
| No baseline or too few event points | `inconclusive`. Next candidate. |
| No Clear_Verdict in live data | Ghost, `HISTORICAL_GHOST`, with the notice. |
| Ghost missing, malformed, one signal only, or inconclusive | `unavailable` state: Try again, Back to title (Judge Tour: continue to the Finale). No invented data. |
| Selection over `timeoutSeconds` | Abort, ghost. |
| Wrong card | Mistake +1, card burned, same phase. |
| Burned card chosen again, or choice outside `choosing` | Rejected, state unchanged. |
| Doctor line token missing | Token_Guard: fallback variant, else not shown. |
| Unmount during selection | Abort signal, token bump, no later callback. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. Properties are the bridge between the human-readable spec and machine-verifiable tests.*

### Property 1: The rules engine gives exactly the verdict of the rules (required test)

For any pair of valid Signal_Metrics (drops from 0 to 1) the verdict is `power-cut`, `firewall`, `broken-route` or `inconclusive` exactly as the rule table gives it, with strict inequalities at 0.15, 0.30, 0.40, 0.50 and the boundary `GONE` of 0.90 (a BGP drop of exactly 0.90 with probing over 0.50 is `routes-gone`, and just under 0.90 is `power-cut`), and the branch name matches the rule that fired. A missing or invalid signal gives `inconclusive`. Scaling both the baseline and the sustained low of a signal by the same factor does not change the verdict (baseline-relative, never absolute). The returned metrics equal the inputs.

**Validates: Requirements 3.1 to 3.6, 3.8, 12.1**

### Property 2: Only a clear verdict is used, otherwise the ghost (required test)

For any ordered list of candidates with generated verdicts and any ghost availability: only events of datasource `bgp` or `ping-slash24` are candidates, the case used is the first candidate with a Clear_Verdict, and an `inconclusive` candidate is never used. When there is none, the case is the ghost with the badge `HISTORICAL_GHOST` and its manifest, if the ghost reads as a Clear_Verdict. When there is no usable ghost the result is `unavailable` and no `OutageCase` exists. The badge of a live case is never `HISTORICAL_GHOST`.

**Validates: Requirements 2.2 to 2.9, 2.11, 12.2**

### Optional properties

- **Metrics:** `sustainedLow` ignores a single-point dip, never uses a `null`, is within the event min and max, and the number of points in a run is `ceil(sustainSeconds / step)`. (Glossary, Req 3.2)
- **Phase machine:** only the listed transitions are accepted. (Req 1.1, 1.2)
- **Card choice:** a Burned_Card is never accepted, Mistakes equal the number of wrong chosen cards, and the right card ends the case. (Req 6.3 to 6.6, 6.8)
- **Doctor token guard:** no shown line contains `{token}` or an empty fill. (Req 7.6)
- **Contradiction:** the named signal and percent equal the Signal_Metrics values of the verdict case. (Req 7.3)
- **Landing spot:** deterministic for one entity code and always inside the spot list. (Req 5.3)
- **Judge Tour:** the script ends at 12 s with 0 Mistakes and the card equals the verdict. (Req 9)

## Testing Strategy

`vitest` and `fast-check` in `node`, no DOM, no WebGL, no network. Each property test runs at least 100 iterations and is tagged `Feature: floor2-gameplay, Property N: <title>`.

**Required (the 2 property tests):** Property 1 (`src/floors/floor2/__tests__/rules.test.ts`) and Property 2 (`src/floors/floor2/__tests__/selection.test.ts`). Everything else is optional and marked `*`.

Test data: made-up series are labelled "constructed" in the test name and never shown as telemetry. Once the real ghost is captured, one optional test reads it from `data/cache` and checks that the rules give the verdict logged in `docs/AGENT_CATCHES.md`, so a real series protects the rules, not only made-up ones.

## Task List Inputs

1. Verify one live request of the live path (events, then the pair over a real Case_Window) and the dev proxy.
2. Show the maintainer the ghost manifest `title` and `occurredAt`, and wait for the answer, before anything is written.
3. Capture the ghost by script (not by hand), run the Rules_Engine on the captured files, and log the comparison with the check of 2026-11-23, including whether `0.90` holds.
4. Export the IODA adapter from the barrel.
5. Confirm how `finale-door` unlocks (`locked: true` prop and the engine door API) and wire it to the controller phase.

## Status of the open items (2026-11-23)

1. **Ghost manifest:** confirmed by the maintainer as proposed, and written by `scripts/capture-outage-case.mjs` together with the three real IODA snapshots in `data/cache/ghosts/rogers-2022-07-08/`. The verdict on the captured files is still to be checked by the real rules code (task 4.5).
2. **Storyboard section 7:** the Broken Route Tarot definition (both branches) and the ghost paragraph (Rogers AS812 as the ghost, Facebook 2021 as story text only) are updated.
3. **Optional:** Optus AS4804 as test data to check the 0.90 boundary a second time (task 4.6).
