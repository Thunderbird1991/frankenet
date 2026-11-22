# Design Document

## Overview

Floor 1 (Routing Labyrinth) becomes playable by following the Prologue and Finale pattern: `createFloor1()` stays inert, `createFloor1(deps)` activates a pure `Floor1Controller` plus a `Floor1Visuals` class, and `src/ui/app.ts` registers the deps version. The controller has no DOM and no Three.js import. All network access goes through `getTraceroute` and `prefetchTraceroute` in `src/adapters/globalping.ts`.

Findings from reading the code that shape this design:

1. `getTraceroute` already runs the fallback chain (fresh cache, live, stale cache or bundled snapshot, unavailable) and returns `Telemetry<TracerouteMeasurement>` with a provenance badge. Hop ASNs are enriched there and the probe ASN is never copied onto a hop. The controller reuses this and adds no second fallback chain except the target-label rule in section "Snapshots and fallback".
2. The adapter's `parse` rejects any payload whose `target` differs from the requested target. Bundled snapshots are found by name only (`globalping-traceroute-<target with non-alphanumerics replaced by '-'>`, for example `globalping-traceroute-8-8-8-8`), so a snapshot file for one target can never serve another target through the adapter.
3. `data/cache/` holds no Globalping snapshot at all, not even for 1.1.1.1. The only traceroute data is the test fixture `src/adapters/__fixtures__/globalping-traceroute-3probes.json`, captured for `one.one.one.one` with countries US, DE, JP. That fixture has no `provenance` or `name` and its target does not match `1.1.1.1`, so it cannot be bundled. Capturing real snapshots for all three Targets is therefore a required task of this spec, not only for 8.8.8.8 and 9.9.9.9.
4. The MCP tool `capture_ghost_snapshot` supports only `ripestat-rpki`. The existing scripts that write bundled files are `scripts/capture-invalid.ts` (run with `npx tsx`) and `scripts/capture-fixtures.mjs`. This design adds one script in the same style: `scripts/capture-traceroute-snapshots.ts`.
5. The greybox layout has 8 lanterns per corridor (`LANTERNS_PER_CORRIDOR`, 24 in one `InstancedMesh`). Real traces have more or fewer hops, so the instance count and the lantern positions come from the Corridor_Models, with the greybox arrays used only for the inert factory.

## Architecture

```mermaid
flowchart LR
  P[Prologue mount] -->|prefetch port| A[adapters/globalping]
  F[createFloor1 deps] --> C[Floor1Controller]
  C -->|TraceroutePort| A
  A -->|Telemetry + badge| C
  C --> VM[corridorModel.ts pure builders]
  C --> D[doctor.ts + strings.ts]
  C -->|Floor1VisualsPort| V[Floor1Visuals Three.js]
  C -->|Floor1UiPort| U[HUD, target choice, hop card, aria-live]
  C -->|clock| T[tourScript.ts]
```

Files under `src/floors/floor1/` (new unless noted):

| File | Role |
| --- | --- |
| `index.ts` (changed) | `createFloor1(deps?)`. Inert without deps. |
| `layout.ts` (changed) | Adds `corridorLayout(hopCount, letter)` returning lantern positions. Greybox constants stay. |
| `config.ts` | Targets, default Target, `magic: 'SG'`, `limit: 3`, thresholds 50 and 150 ms, `hopCard.showDistance`, `doctor.nearDistance`, `tour.*`. |
| `phase.ts` | Pure phase transition table. |
| `corridorModel.ts` | `buildCorridorModels`, `lanternState`, `asnText`, `hopCard`, `archwayLabel`, `rankCorridors`, `score`. All pure. |
| `controller.ts` | State, target picking, request tokens, fallback, scoring, Doctor lines. |
| `strings.ts` | Typed Doctor_Lines with fallback variants, `fillLine` (Token_Guard). |
| `deps.ts` | Ports and `Floor1Deps`. |
| `visuals.ts` | `Floor1Visuals`: archway labels, door text, one lantern `InstancedMesh`, wall closures, lantern animation. |
| `tourScript.ts` | Judge_Tour_Script on the injected clock. |
| `snapshotNames.ts` | Maps a Target to its snapshot name (reuses the adapter naming rule). |

Changed outside the folder: `src/floors/prologue/deps.ts` and `index.ts` (prefetch port), `src/ui/app.ts` (register Floor1 deps), `scripts/capture-traceroute-snapshots.ts` and `package.json` (new `traceroute:capture` script), `data/cache/globalping/*.json` (captured output).

## Components and Interfaces

```ts
// config.ts
export const TARGETS = ['1.1.1.1', '8.8.8.8', '9.9.9.9'] as const;
export type Target = (typeof TARGETS)[number];
export const DEFAULT_TARGET: Target = '1.1.1.1';
export const TRACEROUTE_QUERY = (t: Target): TracerouteQuery =>
  ({ target: t, locations: [{ magic: 'SG' }], limit: 3 });   // one definition, used by Prologue and Floor1

// phase.ts
export type Floor1Phase = 'loading' | 'hall' | 'corridor' | 'done';
export type PhaseRequest = 'resultReady' | 'pickTarget' | 'enterCorridor' | 'leaveCorridor' | 'reachDoor';
export function nextPhase(p: Floor1Phase, r: PhaseRequest): Floor1Phase | null; // null = rejected
```

```ts
// deps.ts
export interface TraceroutePort {
  get(q: TracerouteQuery, signal: AbortSignal): Promise<TelemetryResult<TracerouteMeasurement>>; // wraps getTraceroute
}
export interface Floor1HudView {
  badge: 'LIVE' | 'CACHED' | 'HISTORICAL_GHOST' | null;   // null while loading
  target: Target;                  // the Target the corridors really belong to
  capturedAt: string | null;       // shown for CACHED and ghost
  notice: string | null;           // e.g. "No saved road to 8.8.8.8. Showing 1.1.1.1."
  loadingText: string | null;      // "Measuring the roads to {target}"
}
export interface Floor1UiPort {
  setHud(v: Floor1HudView): void;
  setTargetChoice(selected: Target, enabled: boolean, onPick: (t: Target) => void): void;
  showHopCard(card: HopCard | null): void;
  announce(text: string): void;
  showUnavailable(h: { onTryAgain(): void; onTitle(): void }): void;
  dispose(): void;
}
export interface Floor1VisualsPort {
  buildCorridors(models: readonly CorridorModel[], target: Target): void; // rebuilds instances and labels
  setLanternState(letter: CorridorLetter, hop: number, s: LanternState): void;
  openArchways(open: boolean): void;
  playLantern(opts: { reducedMotion: boolean; flashMode: 'strobe' | 'pulse' }): void;
}
export interface Floor1Deps {
  now(): number;
  traceroute: TraceroutePort;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): 'strobe' | 'pulse';
  reducedMotion(): boolean;
  judgeTour(): boolean;
  ui: Floor1UiPort;
  engine: { suspendInput(): void; resumeInput(): void };
}
```

The Prologue gets one new dep, `floor1Prefetch(): void`, which `app.ts` wires to `prefetchTraceroute(TRACEROUTE_QUERY(DEFAULT_TARGET))`. The Prologue calls it once per mount and still makes no network call itself.

Controller outline:

```ts
class Floor1Controller {
  mount(): void;                          // phase loading, request default target
  pickTarget(t: Target): 'started' | 'same' | 'rejected';
  enterCorridor(l: CorridorLetter): boolean;
  leaveCorridor(): boolean;
  reachDoor(l: CorridorLetter): boolean;  // score, done, Doctor line
  setNearest(letter, hop): void;          // hop card and first-time Doctor lines
  tick(nowMs: number): void;              // tour script
  readonly mistakes: 0;
  dispose(): void;                        // abort, clear, no later callbacks
}
```

Each request gets an incrementing token and its own `AbortController`. A result is applied only if its token equals the latest token. Picking a Target aborts the previous request. `dispose()` aborts and bumps the token.

### Visual build notes

- One lantern `InstancedMesh` sized to the total hop count of all Corridor_Models, rebuilt (old geometry instance disposed through the floor scope) when the Target changes. The 4-extra-draw-call budget: lanterns (1), archway/door text plates drawn into one shared canvas-texture atlas (1), wall closures for unused archways drawn with the existing wall material (0 to 1), hop-card is DOM (0).
- Lantern spacing is `corridorLength / (hopCount + 1)`, so no hop is dropped. The rig lights only the nearest lanterns (existing 8-light behaviour).
- Unused archways are closed with a wall box. Target_Doors of unused corridors are not built; their `target-zone-*` zones are not registered or are ignored by the controller.
- The existing exit-door behaviour (`b.door(..., { exit: true, zone })`) ends the floor. Floor1 keeps the door locked until the phase is `corridor` for that letter. Whether the exit door already routes through SceneManager on the zone event is to be confirmed when wiring (see task list).

## Data Models

```ts
type CorridorLetter = 'a' | 'b' | 'c';
type LanternState = 'steady' | 'flicker' | 'strobe' | 'dark';

interface HopCard {
  hop: number;                // TraceHop.index
  address: string;            // IP or 'no reply'
  asnText: string;            // 'AS13335' | 'AS1/AS2' list joined by '/' | 'private' | 'unresolved'
  rttText: string;            // '12.3' or 'SILENT'
  state: LanternState;
  stateText: string;          // text twin of the lantern state, never colour only
}
interface CorridorModel {
  letter: CorridorLetter;
  archway: string;            // 'Network (AS1234), City, 12 hops'
  hops: readonly TraceHop[];  // untouched adapter hops
  cards: readonly HopCard[];  // cards.length === hops.length
  finalRttMs: number | null;  // last hop rttAvgMs, null when last hop timed out
  probeNetwork: string;
}
interface Floor1Result {
  dataTarget: Target;         // the Target of the measurement actually shown
  requestedTarget: Target;
  badge: 'LIVE_STREAM' | 'CACHED_SNAPSHOT' | 'HISTORICAL_GHOST';
  capturedAt: string;
  models: readonly CorridorModel[];
  substituted: boolean;       // true when dataTarget !== requestedTarget
}
type Score = 'full' | 'pass';
```

ASN lists: the requirements say the ASN_Text joins `asns` with `/`. The design renders each as `AS<number>` (`AS13335/AS174`).

Snapshot file (bundled), same shape as the Finale snapshot written by `scripts/capture-invalid.ts` and accepted by `parseSnapshotFile`:

```json
{ "name": "globalping-traceroute-8-8-8-8", "source": "https://api.globalping.io/v1/measurements/<id>",
  "capturedAt": "<ISO 8601 UTC>", "provenance": "CACHED_SNAPSHOT", "raw": { "...final measurement body, untouched..." } }
```

File path: `data/cache/globalping/<stamp>__globalping-traceroute-<target-dashed>.json`. The Vite glob `data/cache/**/*.json` and the node loader pick it up with no code change.

## Snapshots and fallback (resolves the open item)

### Capture (primary path)

New script `scripts/capture-traceroute-snapshots.ts`, run with `npx tsx` through `npm run traceroute:capture`. For each Target in `TARGETS` it:

1. Builds the body from `TRACEROUTE_QUERY(target)`, the same query Floor 1 uses at runtime (so the snapshot matches what the player would have seen live).
2. Calls the adapter's `fetchTracerouteLive` (create, then poll with 500 ms waits after each response), so there is no second implementation of the Globalping protocol.
3. Validates the raw body with `parseTraceroute`, requires `target` to equal the requested Target, requires `status` `finished` and at least 1 probe with `finished` status and 1 hop.
4. Writes the file only if all checks pass, with `name`, `source` (the measurement URL), `capturedAt` (receive time), `provenance: 'CACHED_SNAPSHOT'` and the untouched `raw`. On any failure it writes nothing for that Target, prints the reason and exits 1.

Rate use: 3 measurements, far below the anonymous 250 per hour. The MCP `run_traceroute` tool is not used because it does not write bundled files and `capture_ghost_snapshot` does not support Globalping. A test (`snapshots.test.ts`) checks that every bundled traceroute file parses, has the right name, and its `raw.target` equals its Target.

### Fallback rule (when a Target has no usable snapshot and live fails)

The adapter chain handles the normal case: for Target T it returns live, fresh cache, stale cache or the bundled snapshot of T, each with the correct badge. The controller adds only this rule when `getTraceroute` for T returns `ok: false`:

1. If T is not the default Target, request the default Target query (1.1.1.1). If that succeeds, build the corridors from it with `dataTarget = '1.1.1.1'`, `requestedTarget = T`, `substituted = true`, and badge forced to CACHED (the substituted data was not measured for T, and it is never presented as live for T).
2. The HUD shows the data Target next to the badge ("1.1.1.1 · CACHED"), the capture time, and the notice "No saved road to {T}. Showing 1.1.1.1." The Target_Choice selection returns to 1.1.1.1. Doctor_Line 1 and Door text use `dataTarget`, so the data is never relabeled as T.
3. If T is the default Target, or the default request also fails, the controller shows the unavailable state (`showUnavailable`) with Try again and Back to title. It never builds corridors from invented or hand-written data. In the Judge Tour the same state ends the tour step with the existing "continue to the next floor" path used by the Finale's unavailable handling.

Capturing all three snapshots is a required task, so rule 1 and 3 are a safety net, not the expected path.

### Globalping location syntax (unverified)

The `locations: [{ magic: 'SG' }]` form is supported by `TracerouteQuery`. What is confirmed so far from the Globalping README: the API's "magic" field is the location input of all official tools and accepts countries, cities, ASNs, ISP names and tags, and the `limit` is global for the whole location (spread across matches), not per location. What is not verified: that the bare string `SG` is parsed as the country Singapore (it could match another keyword), that `locations[].magic` as a key inside the REST body is exactly as documented in the POST `/v1/measurements` reference, and how many distinct probes (and whether different networks) Singapore returns for `limit: 3`. The README page for the REST reference did not load as text, so this stays open until a task confirms it (task list below). If `SG` is wrong, the fix is a single constant in `config.ts`, and the Prologue prefetch and the captured snapshots follow automatically because they share `TRACEROUTE_QUERY`. Captured snapshots must be re-captured after any change to that constant.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Live fails, rate limited, times out | Adapter returns cached or bundled snapshot with CACHED badge. Controller builds from it. |
| Adapter `ok: false` for non-default Target | Fallback rule 1. |
| Adapter `ok: false` for default Target or fallback also fails | Unavailable state. |
| Result with no Corridor_Model (no finished probe with 1 or more hops) | Treated as failure, same path as `ok: false`. |
| Stale result after a new pick | Ignored by token. |
| Hop with no address / timed out | Card shows "no reply" / "SILENT", lantern `dark`. Never described as broken. |
| Doctor line token missing | Token_Guard: fallback variant, else line not shown and not announced. |
| Phase request not allowed | `nextPhase` returns null, state unchanged, caller gets `false`. |
| Unmount during request | Abort signal, token bump, no later callback. |
| Judge Tour loading over `tour.loadingTimeoutSeconds` | Use the bundled snapshot, badge CACHED. If none exists, unavailable state. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection: the hop-count check (5.1-5.3) and the card-content check (5.4-5.6, 5.16, 4.8) stay separate because one checks counts and the other checks content. The Doctor line criteria 8.5 to 8.8 merge into one token guard property. Door text and once-per-run lines are example tests, not properties.

### Property 1: Phase machine accepts only listed transitions

For any phase and any sequence of phase requests, the resulting phase is reached only through `loading→hall`, `hall→loading`, `hall→corridor`, `corridor→hall`, `corridor→done`. Any other request is rejected and leaves the phase, Target and Corridor_Models unchanged, and `done` accepts no further request.

**Validates: Requirements 2.1, 2.2, 6.8, 6.9**

### Property 2: Lantern state mapping

For any hop with `timedOut` false and any `rttAvgMs`, the state is `steady` when under 50, `flicker` when from 50 to 150 inclusive, `strobe` when over 150. For any hop with `timedOut` true the state is `dark`.

**Validates: Requirements 5.7, 11.1**

### Property 3: One corridor per finished probe and one lantern and card per hop

For any traceroute measurement, the Corridor_Models are exactly the probe results with status `finished` and at least 1 hop, in `results` order, at most 3 and lettered a, b, c in that order. For every model, the number of Hop_Cards and the number of lantern positions equals the number of hops of its probe result, and hop order is preserved, including hop counts above the greybox 8.

**Validates: Requirements 4.1, 4.2, 5.1, 5.2, 5.3, 11.2**

### Property 4: Hop card shows only real hop data

For any hop, the card contains the hop index, the address or the text "no reply" when there is none, and the RTT with one decimal and "ms" or "SILENT" when timed out. The ASN text is `AS<asn>` only when the hop is resolved with one origin, the `asns` list joined by `/` when resolved with several, `private` or `unresolved` otherwise. For any measurement and any hop with `asnStatus` not `resolved`, the card never contains the probe ASN.

**Validates: Requirements 4.8, 5.4, 5.5, 5.6, 5.16**

### Property 5: Archway label

For any probe, the label contains the network name, `AS` plus the probe ASN, the city (the country when the city is empty) and the number of hops.

**Validates: Requirements 4.5, 4.6**

### Property 6: Score depends only on Final_RTT

For any set of Corridor_Models and any chosen corridor, the score is `full` exactly when the chosen model has a Final_RTT equal to the minimum Final_RTT among ranked models, and `pass` otherwise, including when the chosen model is unranked or no model is ranked. Shuffling any field other than Final_RTT does not change the score, and the mistake count is 0.

**Validates: Requirements 6.4, 6.5, 6.6, 6.10**

### Property 7: Latest pick wins

For any sequence of Target picks and result arrivals in any order, the Corridor_Models and the HUD Target shown after the last event belong to the most recently picked Target (or to the documented substitution of it), and picking the already selected Target starts no request. Targets outside the list are rejected.

**Validates: Requirements 3.3, 3.4, 3.7, 3.9**

### Property 8: Snapshot substitution never relabels

For any picked Target and any adapter outcome, the Target shown with the corridors equals the `target` of the measurement they were built from. When the corridors are built from data for another Target, the badge is CACHED, `substituted` is true, the notice names the requested Target, and the unavailable state is shown instead when no real data exists. No outcome produces corridors that are labeled with a Target other than the measurement's own.

**Validates: Requirements 7.5, 7.6, 7.9, 7.10**

### Property 9: Badge mapping is total and exact

For any provenance badge in `LIVE_STREAM`, `CACHED_SNAPSHOT`, `HISTORICAL_GHOST`, the HUD label is LIVE, CACHED, `HISTORICAL_GHOST` respectively, and the label is the same whether fewer than 3 corridors exist or not.

**Validates: Requirements 4.4, 7.1, 7.2, 7.3, 7.4**

### Property 10: Doctor line token guard

For any Doctor_Line and any token map, the shown text contains no `{token}` and no empty substitution. When a token is missing the text is the fallback variant if the line has one, and no line is shown otherwise. For any chosen corridor, the `{asnPath}` is the resolved hop ASNs in hop order with consecutive repeats removed.

**Validates: Requirements 8.5, 8.7, 8.8**

### Property 11: Snapshot files are well formed and match their Target

For any bundled traceroute snapshot file, `parseSnapshotFile` accepts it, `provenance` is `CACHED_SNAPSHOT`, `capturedAt` is ISO 8601 UTC, `source` is non-empty, `parseTraceroute(raw)` succeeds and `raw.target` equals the Target in its name. This runs over the three bundled files as a data check, not over generated input.

**Validates: Requirements 7.7**

## Testing Strategy

Dual approach with `vitest` and `fast-check` (already in `devDependencies`), run in `node` with no DOM and no WebGL. Each property test runs at least 100 iterations and is tagged `Feature: floor1-gameplay, Property N: <title>`.

Required (requirement 11): Property 2 (lantern mapping) and Property 3 (hop completeness, using `globalping-traceroute-3probes.json` plus a generated measurement with more than 8 hops). Everything else is optional and marked `*` in the task list: Properties 1, 4 to 10, example tests for the Prologue prefetch (with a fake port), Doctor lines, once-per-run lines, the Judge Tour with a fake clock, the unavailable state and unmount cleanup, and Property 11 as a data test of the captured files.

Generators: a `TraceHop` generator (timed out or RTT 0 to 400 ms, optional address, asnStatus variants), a `ProbeTrace` generator (status variants, 0 to 20 hops), and a `TracerouteMeasurement` generator with 0 to 3 probes. No test uses `Math.random()` for telemetry. Unit tests use the real fixture for the shape of a Globalping response and fake ports for everything else. Network calls are never made in tests.

## Task List Inputs

These items must appear in the task list (tasks phase), in addition to the implementation tasks:

1. Verify the Globalping location syntax against the official docs: fetch `https://globalping.io/docs/api.globalping.io` (POST `/v1/measurements`) with the web fetch tool, confirm that `locations[].magic` exists as a string field, confirm how a two-letter value such as `SG` is parsed, and confirm that `limit` is global for a single location. Record the finding and the URL in `docs/AGENT_CATCHES.md`. If the page cannot be read as text, use the `jsdelivr/globalping` repository docs or run one capture and read `create.body.probesCount` and each result's `probe.country` and `probe.network`. Change only `config.ts` if `SG` is wrong.
2. Add `scripts/capture-traceroute-snapshots.ts` and `npm run traceroute:capture`, then run it once for 1.1.1.1, 8.8.8.8 and 9.9.9.9 (after item 1, so the query is final) and commit the three files under `data/cache/globalping/`. Do not hand-write or edit them. If a capture fails, the fallback rule in this design applies and the gap is recorded in `docs/PROGRESS.md`.
3. Confirm how the exit door and `target-zone-*` zones end the floor in SceneManager, and wire the lock state to the controller phase.
