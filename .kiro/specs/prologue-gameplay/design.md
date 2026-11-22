# Prologue Gameplay: Design

## Overview

This spec turns the greybox Prologue (Cable Crypt) into the first playable floor. The player opens a wiring board at the Heart Machine, places 8 shuffled strands into an RJ45 connector in T568B order, holds a lever for 1.5 s to crimp, and leaves through the crypt door. It follows the Finale pattern: an inert factory, a pure tick-driven controller, ports for everything else, a DOM overlay in `src/ui/`, and a deps builder wired in `src/ui/app.ts`.

Design rules, in priority order (from `product.md` and `network-accuracy.md`):

1. **It always runs.** The Prologue has no network call and no live data. There is no failure path that blocks the door except a wrong crimp, which the player can fix.
2. **Network facts are correct.** One pure function, `judgeT568B`, owns the T568B pin table and every verdict. Every pin name shown comes from one frozen table.
3. **Logic is separate from the DOM and from Three.js.** The controller, placement model, judge, hold tracker, tour script, shuffle and string formatting run in `node` with fake ports. Vitest stays in the `node` environment.
4. **Nothing timed uses a real timer.** The controller is driven by `tick(nowMs)` from the floor's `update()`. The hold, the Judge Tour and the door-opened wait read the injected clock.
5. **No invented numbers, no `Math.random()`.** The shuffle and any visual noise use the engine's seeded `mulberry32`. The Prologue shows no telemetry, so there are no provenance badges.

### Decisions

| # | Decision | Why |
|---|---|---|
| P1 | `createPrologue(deps?)` replaces `createPrologueFloor` as the floor factory. `createPrologueFloor` stays exported as an alias, and `FLOORS.prologue` points at `createPrologue`. Without deps it builds the greybox exactly as today. | Req 1.3. Existing floor tests keep mounting it. |
| P2 | One `PrologueController` per mount, and no session object. Mistakes, placement and phase live in the controller. | Req 1.8: a remount after the title starts clean, so nothing has to survive a remount (unlike the Finale retry). |
| P3 | Placement is a small immutable model (`placement.ts`) with total functions `place`, `returnToTray`, `swap`. The controller only calls them. | Req 4.1 to 4.9 become properties of pure functions. |
| P4 | The Prologue has its own `CrimpHold` that works on timestamps from the injected clock. It does not reuse `src/engine/hold.ts`. | The engine `HoldTracker` clamps `dt` per frame and needs a targeted Interactable and key state. The crimp lever is a DOM pointer or key hold, and req 5.8 and 10.6 need exact timing with 0 ms tolerance. |
| P5 | The Judge Tour uses the same controller methods as the player (`interactHeart`, `placeStrand`, `pressCrimp`, `releaseCrimp`). It is a pure `TourRunner` that is stepped by `tick`. | Req 10.3: the tour crimp is judged like a player crimp. Req 10.6: injected clock only. |
| P6 | The door reuses the engine `Door` (`src/engine/door.ts`) and `BlockBuilder.door` with `exit: true, zone: 'crypt-door-zone'`. It gets one backward-compatible option `direction?: 'up' \| 'down'` (default `'down'`, the current behaviour). The Prologue passes `'up'`. | Req 8.4 says the door opens upward. The existing Door sinks into the floor. The exit transition on `trigger-enter` already exists for unlocked exit doors. |
| P7 | "Door finished opening" (req 8.5) is read from `Door.isOpen` in the floor's `update()` and forwarded once to `controller.onDoorOpened()`. Under reduced motion the Door already shortens its animation, and the visuals call `onDoorOpened` on the same frame as `openDoor(true)`. | No new timer. |
| P8 | The Judge Tour does not wait for the player to walk into `crypt-door-zone`. When the tour crimp succeeds, the controller calls `deps.engine.goToFloor1()`. | Req 10.4 and 10.5. |
| P9 | Escape on the Board_View first clears a Selection. With no Selection it closes the board. | Req 2.5 and 4.6 both bind Escape. The order keeps both. |
| P10 | The prompt on the Heart Machine stays `PROMPTS.rewireHeart` ("Rewire the heart"). The controller accepts `interact` on `heart-machine` only while `inZone` is true. `inZone` is read each frame from the `inside` flag of the `heart-machine-zone` entry in `ctx.registry.zones`, which `SceneManager.updateZones` sets to true on entry and back to false on exit. The engine has no leave event: `trigger-enter` has the payload `{ zone: string }` and fires on entry only (verified in `src/engine/events.ts` and `src/engine/sceneManager.ts`). | Req 2.2 and 2.3. Prompts live in `src/engine/strings.ts`, not inline. |
| P11 | Strand sprites are plain `<img>` elements in the DOM board, with an `onerror` swap to a coloured swatch. They are not Three.js textures. | Req 3.5, and the Prologue adds no texture to the 3 texture budget. |
| P12 | The failure Doctor line depends on the mistake count: 1 gives the "pins {wrongPins}" line, 2 or more gives the reminder line. | Req 7.5 and 7.7. |

## Architecture

```mermaid
flowchart TB
  subgraph UI[src/ui]
    App[app.ts<br/>registers prologue override] --> PD[prologueDeps.ts<br/>buildPrologueDeps]
    PD --> PUi[prologue/prologueUi.ts<br/>PrologueUiPort]
    PUi --> Board[boardView.ts<br/>DOM overlay]
    PUi --> Hud[linkHud.ts]
    PUi --> Ann[announcer.ts<br/>aria-live]
    Sub[subtitleBar.ts]
  end
  subgraph PRO[src/floors/prologue]
    Floor[index.ts<br/>createPrologue deps] --> Vis[visuals.ts<br/>Three.js presentation]
    Floor --> Ctl[controller.ts<br/>PrologueController]
    Ctl --> Phase[phase.ts]
    Ctl --> Place[placement.ts]
    Ctl --> Judge[judge.ts<br/>T568B table, judgeT568B]
    Ctl --> Hold[crimpHold.ts]
    Ctl --> Shuf[shuffle.ts]
    Ctl --> Tour[tourScript.ts]
    Ctl --> Str[strings.ts + format.ts]
    Ctl --> Cfg[config.ts]
    Ctl --> BV[boardViewModel.ts<br/>pure view builder]
  end
  subgraph ENG[src/engine]
    Door[door.ts<br/>direction option]
    Prng[prng.ts mulberry32]
    Ev[events.ts<br/>interact, trigger-enter]
  end
  App -->|PrologueDeps| Floor
  Ctl -->|ports| PUi
  Ctl -->|ports| Sub
  Ctl -->|ports| Vis
  Vis --> Door
  Shuf --> Prng
```

Phase machine (req 1.1):

```mermaid
stateDiagram-v2
  [*] --> walking: mount
  walking --> board: interact heart-machine in zone
  board --> walking: close or Escape
  board --> crimping: hold starts on full board
  crimping --> board: released early, or a strand removed or placed
  crimping --> failed: hold complete, wrong placement
  crimping --> solved: hold complete, correct placement
  failed --> board: any placement change, or player closes and reopens
  solved --> [*]
```

`failed` also accepts the close request, because the board stays open after a failure. The table in the code is exactly the seven transitions of req 1.1, and "close" from `failed` is expressed as `failed` to `board` (placement change) followed by `board` to `walking`. A close request while `failed` therefore first moves to `board`, then to `walking`, in one controller call (see Components, controller).

Mount to door, one run:

```mermaid
sequenceDiagram
  participant F as floor.update
  participant C as PrologueController
  participant U as PrologueUiPort
  participant V as PrologueVisualsPort
  participant S as Subtitles
  F->>C: tick(now)
  C->>S: intro line at mount
  Note over C: interact heart-machine in zone
  C->>U: openBoard(view, handlers)
  U-->>C: placeStrand / select / returnToTray
  U-->>C: pressCrimp (pointer or key)
  F->>C: tick(now) advances CrimpHold
  C->>C: judgeT568B once at 1.5 s
  alt wrong
    C->>V: playFailure
    C->>U: updateBoard (flash wrongPins)
    C->>S: Doctor line
  else correct
    C->>V: playSuccess, setLed(on), unlockDoor
    C->>U: closeBoard, setLinkHud
    C->>S: Doctor line
    F->>C: onDoorOpened
    C->>S: door line
  end
```

### Module layout

```
src/floors/prologue/
  config.ts          PROLOGUE_CONFIG (frozen): every tuning value
  judge.ts           T568B_PINS, STRAND_NAMES, judgeT568B
  placement.ts       Placement model, place, returnToTray, swap, isFull
  shuffle.ts         shuffleStrands(seed)
  crimpHold.ts       CrimpHold
  phase.ts           ProloguePhase, canTransition, PhaseMachine
  strings.ts         DOCTOR_LINES, PROLOGUE_TEXT, PHASE_ANNOUNCEMENTS
  format.ts          formatPinList, fillTemplate
  boardViewModel.ts  BoardView, buildBoardView (pure)
  tourScript.ts      TourRunner
  deps.ts            PrologueDeps and every port interface
  controller.ts      PrologueController
  visuals.ts         PrologueVisuals (Three.js), implements PrologueVisualsPort
  layout.ts          (updated) heart LED and spark anchor props
  index.ts           createPrologue(deps?), createPrologueFloor alias
  __tests__/
src/ui/prologue/
  prologueUi.ts      PrologueUi implements PrologueUiPort
  boardView.ts       DOM board: tray, connector, lever, close control
  linkHud.ts         LINK UP text with icon
src/ui/prologueDeps.ts   buildPrologueDeps(sources)
```

### Seams in existing files

Each is backward compatible.

| File | Change | Req |
|---|---|---|
| `src/floors/index.ts` | `FLOORS.prologue = createPrologue`. | 1.3 |
| `src/engine/door.ts` | `DoorOptions.direction?: 'up' \| 'down'`. `update` moves the mesh by `+progress * drop` for `'up'`. Default `'down'`. | 8.4 |
| `src/floors/shared/blocks.ts` | `BlockBuilder.door(spec, color, opts)` accepts and forwards `opts.direction`. It returns the `Door` it already returns. | 8.4 |
| `src/engine/strings.ts` | No new prompt. `PROMPTS.rewireHeart` and `PROMPTS.cryptDoorLocked` are reused. | 2.2 |
| `src/ui/app.ts` | Builds `PrologueDeps` lazily, overrides `floors.prologue` unless `opts.floors?.prologue` is set. | 1.5 |
| `src/ui/style.css` | `fn-prologue-*` classes. | 11.2 |

## Components and Interfaces

### Config (`config.ts`)

One frozen object. The numbers are the requirement values.

```ts
export const PROLOGUE_CONFIG = Object.freeze({
  crimp: { holdSeconds: 1.5 },
  // Tour total: firstSnapAt 3 + 7 * 0.2 (last snap) + crimpPause 0.5 + crimp 1.5 + afterSolved 1.6 = 8.0 s
  tour: { boardAtSeconds: 2, firstSnapAtSeconds: 3, snapSeconds: 0.2, crimpPauseSeconds: 0.5, afterSolvedSeconds: 1.6 },
  flash: { pulseMaxChangesPerSecond: 1 },
  shuffle: { seed: 0x7568b },
  sprites: {
    baseUrl: '/assets/sprites/',
    files: [
      'strand-1-white-orange.png', 'strand-2-orange.png', 'strand-3-white-green.png', 'strand-4-blue.png',
      'strand-5-white-blue.png', 'strand-6-green.png', 'strand-7-white-brown.png', 'strand-8-brown.png',
    ],
  },
} as const);
```

### Judge (`judge.ts`)

The only place that states the T568B order. Pin names are the exact spelling of req 6.7.

```ts
export type StrandId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const T568B_PINS: readonly string[] = Object.freeze([
  'White/Orange', 'Orange', 'White/Green', 'Blue', 'White/Blue', 'Green', 'White/Brown', 'Brown',
]);   // index 0 is pin 1

/** Pairs of 1000BASE-T, from the same table: orange 1+2, blue 4+5, green 3+6, brown 7+8. */
export const T568B_PAIRS = Object.freeze({
  orange: [1, 2], blue: [4, 5], green: [3, 6], brown: [7, 8],
} as const);

/** A full placement is 8 entries, entry n-1 is the Strand_Id in Slot n. */
export type JudgeInput = ReadonlyArray<StrandId | null>;

export type JudgeResult =
  | { ok: true; correct: boolean; wrongPins: readonly number[] }
  | { ok: false; error: 'incomplete' | 'duplicate' };

/** Pure. No DOM, no clock, no randomness. */
export function judgeT568B(placement: JudgeInput): JudgeResult;
```

Rules in code:

1. Length not 8, or any entry `null` or outside 1 to 8: `{ ok: false, error: 'incomplete' }`.
2. The same Strand_Id twice: `{ ok: false, error: 'duplicate' }`.
3. Otherwise `wrongPins` is the ascending list of `n` where `placement[n - 1] !== n`, and `correct` is `wrongPins.length === 0`.

Slot n holding Strand_Id n is T568B because `T568B_PINS[n - 1]` is the name of Strand n, and the strand sprite file order matches. The controller treats an `ok: false` result as an internal error: it keeps the phase `board` and does not count a mistake (see Error Handling).

### Placement (`placement.ts`)

```ts
export type Position = { kind: 'tray'; index: number } | { kind: 'slot'; slot: number };   // slot 1..8

export interface PlacementState {
  readonly slots: ReadonlyArray<StrandId | null>;   // length 8
  readonly tray: readonly StrandId[];               // ordered, shuffled at first open
}

export function initialState(trayOrder: readonly StrandId[]): PlacementState;
export function positionOf(s: PlacementState, id: StrandId): Position | null;
export function filledCount(s: PlacementState): number;
export function isFull(s: PlacementState): boolean;

/** Drag or click-to-place or key 1-8. A filled target swaps (req 4.5). Returns the same object when nothing changes. */
export function place(s: PlacementState, id: StrandId, slot: number): PlacementState;
/** Drag from a slot to the tray (req 4.7). Tray input and an unknown strand leave the state unchanged. */
export function returnToTray(s: PlacementState, id: StrandId): PlacementState;
```

Swap rule: the dropped Strand takes the target Slot. The displaced Strand takes the dropped Strand's origin: that slot, or the tray at the origin index (clamped to the tray length) when the origin was the tray. An invalid slot number (not an integer 1 to 8) leaves the state unchanged, which is also what a drop outside every target does (req 4.9). Every function returns a new object or the same object, and never mutates.

Invariant (req 4.8): after any operation each Strand_Id 1 to 8 is in exactly one position and `tray.length + filledCount(slots) === 8`.

### Shuffle (`shuffle.ts`)

```ts
/** Fisher-Yates with mulberry32(seed). If the result equals [1..8], rotate it by one. Never Math.random(). */
export function shuffleStrands(seed: number): readonly StrandId[];
```

The controller takes the seed from `deps.seed()` (default: the config seed mixed with a run counter from the deps builder, so a second run in the same page differs, req 1.8). The rotate-by-one step guarantees req 3.2. The result is a permutation of 1 to 8.

### Crimp hold (`crimpHold.ts`)

```ts
export type HoldStatus = { state: 'idle' } | { state: 'holding'; percent: number } | { state: 'complete' };

export class CrimpHold {
  constructor(holdSeconds: number);
  /** Pointer down or key down on the lever. No-op when already holding or complete. */
  press(nowMs: number): void;
  /** Pointer up or key up. Resets to idle. Also re-arms after `complete`. */
  release(): void;
  /** Hard reset (strand removed, phase left). */
  cancel(): void;
  /** `complete` is returned exactly once per press. The hold is inert afterwards until `release()`. */
  step(nowMs: number): HoldStatus;
}
```

`percent` is `Math.floor(Math.min(1, elapsedMs / (holdSeconds * 1000)) * 100)`, an integer 0 to 100. `complete` is returned when `elapsedMs >= holdSeconds * 1000`, computed from the injected timestamps only (tolerance 0 ms). After `complete` the hold ignores further `press` calls until `release()`, so one continuous press judges once (req 5.6) and a wrong crimp does not retrigger while the pointer is still down.

### Phase machine (`phase.ts`)

```ts
export type ProloguePhase = 'walking' | 'board' | 'crimping' | 'failed' | 'solved';

const NEXT: Readonly<Record<ProloguePhase, readonly ProloguePhase[]>> = {
  walking: ['board'],
  board: ['walking', 'crimping'],
  crimping: ['board', 'failed', 'solved'],
  failed: ['board'],
  solved: [],
};
export function canTransition(from: ProloguePhase, to: ProloguePhase): boolean;

export class PhaseMachine {
  get phase(): ProloguePhase;
  /** False and no change at all when the transition is not listed. Never throws. */
  request(to: ProloguePhase): boolean;
}
```

The machine owns the phase only. The controller checks `request(...)` first and mutates placement, selection and mistakes only after it returned true, so a rejected request cannot change anything (req 1.2).

### Ports (`deps.ts`)

```ts
export type FlashMode = 'strobe' | 'pulse';

export interface PrologueDeps {
  /** Monotonic milliseconds. performance.now in the app, a fake clock in tests. */
  now(): number;
  /** Seed for the shuffle. Default: config seed combined with a per-page run counter. */
  seed(): number;
  subtitles: { show(line: { text: string }): Promise<void>; clear(): void };
  flashMode(): FlashMode;
  /** reduceFlashing setting OR prefers-reduced-motion. */
  reducedMotion(): boolean;
  judgeTour(): boolean;
  ui: PrologueUiPort;
  engine: {
    suspendInput(): void;     // controller.setEnabled(false); controller.unlock()
    resumeInput(): void;      // controller.setEnabled(true)
    goToFloor1(): void;       // Judge Tour only: void engine.goTo('floor1')
  };
}

export interface PrologueUiPort {
  openBoard(view: BoardView, h: BoardHandlers): void;
  updateBoard(view: BoardView): void;
  closeBoard(): void;
  setLinkHud(text: string | null): void;       // null removes it
  announce(text: string): void;                // aria-live region
  dispose(): void;                              // removes everything the Prologue added
}

export interface BoardHandlers {
  onSelect(id: StrandId): void;                 // click on a strand, in the tray or in a slot
  onPlace(id: StrandId, slot: number): void;    // drop on a slot, click on a slot with a Selection, key 1-8
  onReturnToTray(id: StrandId): void;
  onClearSelection(): void;
  onCrimpPress(): void;
  onCrimpRelease(): void;
  onClose(): void;                              // close control, and Escape with no Selection
}

/** The 3D side. Every method is cheap and idempotent. */
export interface PrologueVisualsPort {
  playFailure(opts: { reducedMotion: boolean; flashMode: FlashMode }): void;   // spark, heart twitch, dead heart
  playSuccess(opts: { reducedMotion: boolean }): void;                          // heart thump
  setLinkLed(on: boolean): void;
  unlockDoor(): void;                                                           // Door.unlock(), plays the opening
  showDoorOpen(): void;                                                         // reduced motion: open and green LED without animation
}
```

Both ports are fakes in `node` tests. The controller imports neither Three.js nor the DOM.

### Board view model (`boardViewModel.ts`)

A pure function turns controller state into what the DOM needs, so the DOM component holds no rules.

```ts
export interface StrandView {
  readonly id: StrandId;
  readonly label: string;          // T568B_PINS[id - 1], exact spelling
  readonly spriteUrl: string;      // baseUrl + files[id - 1]
  readonly selected: boolean;      // outline plus the text "selected"
  readonly accessibleName: string; // 'White/Orange strand, in the tray' or 'White/Orange strand, in slot 3'
}

export interface SlotView {
  readonly slot: number;           // 1..8, always shown as text
  readonly strand: StrandView | null;
  readonly glow: boolean;          // filled
  readonly wrong: boolean;         // icon plus the text "wrong"
  readonly flash: 'none' | 'red' | 'pulse';   // red = strobe mode, pulse = pulse mode, none under reduced motion
  readonly accessibleName: string; // 'Slot 3, holds Blue' or 'Slot 3, empty'
}

export interface BoardView {
  readonly tray: readonly StrandView[];
  readonly slots: readonly SlotView[];            // length 8
  readonly lever: { visible: boolean; percent: number | null };   // percent only while crimping
  readonly phase: ProloguePhase;
}

export function buildBoardView(i: {
  state: PlacementState; selection: StrandId | null; wrongPins: readonly number[];
  phase: ProloguePhase; holdPercent: number | null; flashMode: FlashMode; reducedMotion: boolean;
}): BoardView;
```

`lever.visible` is `isFull(state)` (req 5.1 to 5.3). `wrong` is true for a slot only while `phase === 'failed'` and the slot is in `wrongPins`. `flash` is `'none'` under reduced motion, `'pulse'` in pulse mode, `'red'` in strobe mode, and the static "wrong" icon and text are present in all three cases (req 7.3, 7.8, 7.9, 11.1).

### Strings and format (`strings.ts`, `format.ts`)

Every Doctor line is a typed record:

```ts
export interface DoctorLine { readonly id: string; readonly template: string; readonly fallback?: string }

export const DOCTOR_LINES = {
  intro:   { id: 'intro',   template: 'Before routes and protocols, there was copper. Eight wires, four pairs. Get the order wrong and nothing above this floor will ever wake.' },
  board:   { id: 'board',   template: 'The B standard. Orange on pins 1 and 2, green split around the blue pair on 3 and 6, blue in the middle on 4 and 5, brown last.' },
  fail1:   { id: 'fail1',   template: 'Sparks, but no pulse. Pins {wrongPins} are in the wrong place.',
             fallback: 'Sparks, but no pulse. Some pins are in the wrong place.' },
  fail2:   { id: 'fail2',   template: 'Remember: the blue pair sits in the middle on pins 4 and 5, and the green pair is split around it on 3 and 6.' },
  solved:  { id: 'solved',  template: 'A pulse! One gigabit, full duplex. All four pairs are carrying the signal. Climb.' },
  doorOpen:{ id: 'doorOpen',template: 'Most gigabit ports detect crossover cables by themselves now. What still matters is keeping each pair on its own twist, or crosstalk kills the link.' },
} as const satisfies Record<string, DoctorLine>;

export const PROLOGUE_TEXT = { linkUp: 'LINK UP 1000BASE-T FULL DUPLEX', selected: 'selected', wrong: 'wrong' } as const;
```

```ts
/** [3] -> '3', [3, 4] -> '3 and 4', [3, 4, 6] -> '3, 4 and 6'. Null for an empty or missing list. */
export function formatPinList(pins: readonly number[] | null | undefined): string | null;

/** Fills `{token}` placeholders. When any token is missing, empty or not finite, returns the fallback if the line has one, and null if it has none. Never returns an empty string or a literal `{token}`. */
export function fillTemplate(line: DoctorLine, tokens: Readonly<Record<string, string | number | null | undefined>>): string | null;
```

A caller shows a Doctor line only when `fillTemplate` returns a string. A null result means the line is simply not shown, neither in the subtitles nor in the aria-live region (req 9.6).

The `solved` line states that all four pairs carry the signal, and the board line names the pairs consistently with `T568B_PAIRS` (req 9.4, 9.5). The `fail2` line's pin numbers (4 and 5, 3 and 6) are checked against `T568B_PAIRS` by a test.

### Controller (`controller.ts`)

```ts
export class PrologueController {
  constructor(deps: PrologueDeps, visuals: PrologueVisualsPort);
  get phase(): ProloguePhase;
  get mistakes(): number;                     // exposed for the later Autopsy wiring (out of scope)
  get doorUnlocked(): boolean;

  mount(): void;
  tick(nowMs: number): void;
  setInZone(inZone: boolean): void;          // called every frame from the registry zone's `inside` flag
  interactHeart(): boolean;                  // walking -> board
  closeBoard(): boolean;                     // board or failed -> walking
  select(id: StrandId): void;                // click on a strand
  clearSelection(): void;
  placeStrand(id: StrandId, slot: number): boolean;
  returnToTray(id: StrandId): boolean;
  pressCrimp(): void;
  releaseCrimp(): void;
  onDoorOpened(): void;
  dispose(): void;
}
```

`mount()`:

1. Create the `PhaseMachine` at `walking`, `mistakes = 0`, no Selection, no `PlacementState` yet (the shuffle happens at the first board open, req 3.1), and `CrimpHold(config.crimp.holdSeconds)`.
2. Show `DOCTOR_LINES.intro` through `deps.subtitles.show` and `deps.ui.announce` (req 2.1, 9.2).
3. If `deps.judgeTour()`, create the `TourRunner` with `startMs = now()`.

`interactHeart()`: requires phase `walking` and `inZone` (P10). Calls `phase.request('board')`, then `deps.engine.suspendInput()`, builds the `PlacementState` on first open (`initialState(shuffleStrands(deps.seed()))`), `ui.openBoard(view, handlers)`, and on the first entry only shows `DOCTOR_LINES.board`. Returns false and changes nothing otherwise.

`closeBoard()`: from `board` requests `walking`. From `failed` requests `board` first, then `walking`. Then `ui.closeBoard()` and `deps.engine.resumeInput()`. The `PlacementState` and tray order are kept (req 2.5, 3.7). Reopening calls `buildBoardView` from the kept state. A close while `crimping` or `solved` is rejected.

`placeStrand`, `returnToTray`: allowed in `board`, `failed` and `crimping`. In `failed`, a change that actually modifies the state first calls `phase.request('board')`, clears `wrongPins` (so every red flash goes, req 4.12). In `crimping`, a change that actually modifies the state calls `hold.cancel()` and `phase.request('board')`, and judges nothing (req 5.3). Then `ui.updateBoard(view)` and `ui.announce('Blue strand placed in slot 4')` naming strand and slot (req 4.11). In `walking` and `solved` the call returns false and changes nothing (req 8.7). A drop that does not change the state returns false, does not announce, and does not cancel a running hold.

`select(id)`: in `board` or `failed`, toggles the Selection (req 4.2, 4.6). `clearSelection()` handles Escape with a Selection. A place with a Selection and a key press 1 to 8 are handled in the DOM, which calls `onPlace(selection, slot)`, then the controller clears the Selection (req 4.3, 4.4).

`pressCrimp()`: requires phase `board` with `isFull(state)`. Calls `hold.press(now)` and `phase.request('crimping')`. `releaseCrimp()`: calls `hold.release()`. If the phase is `crimping`, it requests `board` and does not judge (req 5.7).

`tick(nowMs)`, in order:

1. `tour?.step(nowMs)`: calls the controller methods above when a tour step is due (section Judge Tour).
2. If `crimping`: `hold.step(nowMs)`. `holding` updates `ui.updateBoard` with the new integer percent only when it changed. `complete` runs `completeCrimp()`.
3. After `solved`: nothing else, except the Judge Tour transition wait.

`completeCrimp()` (req 5.6, 6.6, 7.1, 8.1):

```
result = judgeT568B(state.slots)
if !result.ok: log nothing visible, phase.request('board'), hold.release(); return      // defensive, cannot occur with a full board
if result.correct:
  phase.request('solved')
  visuals.playSuccess; visuals.setLinkLed(true); ui.setLinkHud(PROLOGUE_TEXT.linkUp)
  subtitles + announce DOCTOR_LINES.solved
  ui.closeBoard(); engine.resumeInput(); visuals.unlockDoor() (or showDoorOpen under reducedMotion)
  doorUnlocked = true
else:
  phase.request('failed'); mistakes += 1       // not during the Judge Tour (req 10.7: tour is always correct)
  wrongPins = result.wrongPins
  visuals.playFailure({ reducedMotion, flashMode })
  ui.updateBoard(view with wrongPins)          // every strand stays in its slot (req 7.4)
  line = mistakes == 1 ? fillTemplate(fail1, { wrongPins: formatPinList(wrongPins) }) : fail2.template
  if line != null: subtitles + announce line      // null (no fallback) means the line is not shown
```

`onDoorOpened()` runs once, only in `solved`: shows `DOCTOR_LINES.doorOpen` (req 8.5). Entering `crypt-door-zone` with the unlocked exit door is already handled by the engine `Door`/zone path (req 8.6). In the Judge Tour the controller calls `deps.engine.goToFloor1()` itself (P8).

`dispose()`: `disposed = true`, `hold.cancel()`, `ui.dispose()`, `subtitles.clear()`, `engine.resumeInput()` when the board was open. Every public method returns at once when `disposed` is true, so no callback runs after unmount (req 1.7).

### Judge Tour (`tourScript.ts`)

```ts
export interface TourActions {
  interactHeart(): void;
  placeStrand(id: StrandId, slot: number): void;
  pressCrimp(): void;
  goToFloor1(): void;
}

export class TourRunner {
  constructor(cfg: typeof PROLOGUE_CONFIG.tour, crimpSeconds: number, startMs: number);
  /** Runs every action whose time has come, in order, each at most once. Idempotent per timestamp. */
  step(nowMs: number, a: TourActions): void;
  /** Called by the controller when the crimp was judged correct, to schedule the transition. */
  solvedAt(nowMs: number): void;
}
```

Schedule (seconds after mount, from `PROLOGUE_CONFIG.tour`): `boardAtSeconds` (2.0) calls `interactHeart()`, which opens the board. Strand k (k = 1 to 8) is placed in Slot k at `firstSnapAtSeconds + (k - 1) * snapSeconds` (3.0, 3.2, ..., 4.4). `crimpPauseSeconds` (0.5) after the 8th strand the runner calls `pressCrimp()`, and the `CrimpHold` runs on the same injected clock for 1.5 s, then the controller judges like for a player. `afterSolvedSeconds` (1.6) after the solve it calls `goToFloor1()`. The total is 3.0 + 1.4 + 0.5 + 1.5 + 1.6 = 8.0 s (req 10.5). The tour strands are placed from the tray in T568B order through the same `placeStrand`, so the swap and invariant logic apply. In the tour `interactHeart()` ignores `inZone`, and the tour records no mistake (the judged placement is always T568B, req 10.7).

### The floor (`index.ts`, `visuals.ts`)

`createPrologue(deps?)` builds the greybox in both modes, then, only with deps, creates the visuals and the controller.

`mount(scene, ctx)`:

1. Build the room, props, instanced candles and cables exactly as today. `BlockBuilder.door` is called with `{ exit: true, zone: 'crypt-door-zone', direction: 'up' }` and the returned `Door` is kept by the visuals.
2. Without deps, stop here (the greybox, req 1.3).
3. With deps: create `PrologueVisuals`, the `PrologueController`, subscribe to `ctx.events.on('interact')` (name `heart-machine` calls `controller.interactHeart()`), find the `heart-machine-zone` entry in `ctx.registry.zones` and keep it. Call `controller.mount()`. There is no `trigger-enter` subscription for this zone, because the event has no leave counterpart.

`update()` calls `controller.setInZone(heartZone?.inside ?? false)`, then `controller.tick(deps.now())`, then `visuals.update(clock.time)`, which advances the Door, the spark and the heart twitch from the Stop_Motion_Clock, and forwards `door.isOpen` once to `controller.onDoorOpened()` (P7).

`dispose()` calls `controller.dispose()`, removes the event subscriptions and calls `scope.disposeAll()`.

`PrologueVisuals` rules: it uses the `ctx.scope` helpers so that every geometry, material and texture is freed on dispose. The Link_LED is one small sphere mesh with one shared clay material whose `emissive` colour is toggled (off: dark, on: green). The spark effect is one `THREE.Points` (or four small boxes) that reuses one geometry and one material across all failures, and the heart twitch is a stepped scale on the existing `heart-machine` mesh. Together they add at most 4 draw calls (req 11.3). All animation reads `Stop_Motion_Clock` time. Noise uses `mulberry32` with a config seed, never `Math.random()` (req 11.5). Under `reducedMotion`, `playFailure` skips the spark and twitch, and `showDoorOpen` sets the Door open with the LED green and no animation (req 7.9, 8.8). In `pulse` flash mode the spark strobe is replaced by a stepped glow that changes at most once per second (req 7.8).

### The DOM overlay (`src/ui/prologue/`)

`PrologueUi` implements `PrologueUiPort` and builds into the same overlay element as the Finale UI (`overlay: () => HTMLElement | null`).

- `boardView.ts` renders a `role="dialog"` with `aria-modal="true"`: the tray on the left (a `role="list"` of buttons), the RJ45 connector on the right (8 `button` slots numbered 1 to 8), the close button (Clay_Button style), and the crimp lever (hidden through the `hidden` attribute while not `lever.visible`, req 5.1). Each strand is a `button` with an `<img>` sprite, a visible text label and an accessible name from the view model. An `error` listener on the `<img>` replaces it with a clay-coloured swatch that keeps the label (req 3.5).
- Drag and drop uses pointer events (`pointerdown` on a strand, `pointermove`, `pointerup` with `document.elementFromPoint` to find the slot or tray). A drop outside every slot and the tray calls nothing, and the element snaps back (req 4.9). Click-to-place and the keys 1 to 8 call `onSelect` and `onPlace`.
- Keyboard: every strand and slot is a button in the tab order with a visible focus outline. Enter or Space on a strand selects it. Enter or Space on a slot places the Selection. Keys 1 to 8 with a Selection place it in that slot. Escape calls `onClearSelection` when a Selection exists, otherwise `onClose` (P9). Tab is trapped in the dialog with the shared `trapTab(e, container, doc)` helper from `src/ui/finale/focusTrap.ts` (verified: the file exists and exports `trapTab` and `installTrap`). The board calls `trapTab` from its own keydown handler for the Tab key.
- The crimp lever is a `button` that calls `onCrimpPress` on `pointerdown` and Enter or Space `keydown` (non-repeat), and `onCrimpRelease` on `pointerup`, `pointercancel`, `blur` and the matching `keyup`. The progress is text ("Crimping 40%") plus a bar.
- Wrong slots show an icon, the text "wrong" and, in `red` or `pulse` flash modes, the flash style. Filled slots get a faint glow class. Selected strands get an outline and the text "selected". Every label uses the body font (req 11.2).
- An aria-live region (`role="status"`) is created once and used by `announce(text)`.

### Wiring (`src/ui/prologueDeps.ts`, `src/ui/app.ts`)

```ts
export interface PrologueDepsSources {
  doc: Document;
  host: () => GameHost;
  settings: () => Readonly<AppSettings>;
  overlay: () => HTMLElement | null;
  subtitles: () => { show(line: SubtitleLine): Promise<void>; clear(): void } | null;
  prefersReducedMotion: () => boolean;
  now?: () => number;
}

export function buildPrologueDeps(s: PrologueDepsSources): PrologueDeps {
  let run = 0;
  return {
    now: s.now ?? ((): number => performance.now()),
    seed: () => (PROLOGUE_CONFIG.shuffle.seed + run++) >>> 0,
    subtitles: {
      show: (line) => s.subtitles()?.show(line) ?? Promise.resolve(),
      clear: () => s.subtitles()?.clear(),
    },
    flashMode: () => lightFlashMode(s.settings()),
    reducedMotion: () => s.settings().reduceFlashing || s.prefersReducedMotion(),
    judgeTour: () => s.host().judgeTour,
    ui: new PrologueUi(s.overlay, s.doc),
    engine: {
      suspendInput: () => { const c = s.host().engine?.controller; c?.setEnabled(false); c?.unlock(); },
      resumeInput: () => s.host().engine?.controller.setEnabled(true),
      goToFloor1: () => { void s.host().engine?.goTo('floor1').catch(() => undefined); },
    },
  };
}
```

In `App`, next to `finaleDepsCache`:

```ts
private prologueDepsCache: PrologueDeps | null = null;

// in the EngineGameHost options:
floors: {
  ...(opts.floors ?? FLOORS),
  ...(opts.floors?.prologue ? {} : { prologue: () => createPrologue(this.prologueDeps()) }),
  ...(opts.floors?.finale ? {} : { finale: () => createFinale(this.finaleDeps()) }),
},

private prologueDeps(): PrologueDeps {
  this.prologueDepsCache ??= buildPrologueDeps({ /* same sources as the Finale */ });
  return this.prologueDepsCache;
}
```

`PrologueUi` is created once and reused for every mount, because the controller calls `dispose()` on unmount and the UI re-creates its elements lazily on the next `openBoard`. The run counter in `seed()` gives a new shuffle for each mount (req 1.8) while staying deterministic and free of `Math.random()`.

## Data Models

| Model | Shape | Owner |
|---|---|---|
| `StrandId` | integer 1 to 8, the T568B pin | `judge.ts` |
| `PlacementState` | `slots[8]` of `StrandId \| null`, `tray` ordered `StrandId[]` | `placement.ts`, held by the controller |
| `selection` | `StrandId \| null` | controller |
| `wrongPins` | ascending `number[]`, empty unless phase is `failed` | controller |
| `mistakes` | integer, +1 per wrong crimp, never in the Judge Tour | controller |
| `JudgeResult` | `{ ok, correct, wrongPins } \| { ok: false, error }` | `judge.ts` |
| `BoardView` | derived, never stored | `boardViewModel.ts` |

No data is persisted. No telemetry, provenance badge, snapshot or cache file is involved (req 11.6).

## Error Handling

| Situation | Behaviour |
|---|---|
| A phase request that is not in the table | `request` returns false, nothing else changes, no throw (req 1.2). The controller method returns false. |
| `judgeT568B` returns `ok: false` on a full board | Cannot occur by the placement invariant. The controller returns to `board`, counts no mistake and shows no verdict, so the game never gets stuck. |
| A strand sprite fails to load | The `<img>` is replaced by a clay swatch with the same label. The strand stays draggable (req 3.5). |
| `wrongPins` is empty or missing when the fail line is built | `fillTemplate` returns the fallback "Sparks, but no pulse. Some pins are in the wrong place." (req 7.6). No literal or empty token is ever shown. |
| A Doctor line has a missing token and no fallback | `fillTemplate` returns `null` and the line is simply not shown, in the subtitles or in the aria-live region (req 9.6). |
| `deps.subtitles()` is null (bar not mounted) | `show` resolves at once and the text still goes to the aria-live region. |
| A drop outside every target, or an invalid slot number | `place` returns the same state. The strand returns to its origin (req 4.9). |
| Hold released early, pointer cancelled, window blur, strand removed or placed | `CrimpHold` goes idle, phase returns to `board`, nothing is judged (req 5.3, 5.7). |
| Dispose during an open board or a running tour | `disposed` blocks every method, the overlay is removed, input is resumed (req 1.7). |
| `goToFloor1` rejects (engine load fails) | The promise rejection is swallowed in the deps builder. The door stays unlocked, so the player can still walk through it. |
| Reduced motion or `reduceFlashing` | No spark, no heart twitch, no red flash, no door animation. Icon and text carry every signal (req 7.9, 8.8, 11.1). |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Prework reflection: the placement criteria 4.1 to 4.9 collapse into three properties (uniqueness invariant under every operation, swap semantics, no-op on invalid drops). The judge criteria 6.2, 6.3 and 12.1 collapse into one correctness property plus one swap property. Criteria 6.4, 6.6 and 8.1 are covered by the judge and the controller verdict property. UI structure and effect criteria (2.1 to 2.4, 3.3 to 3.8, 7.2, 7.3, 8.2 to 8.6, 11.x) are examples and smoke checks, not properties.

### Property 1: T568B judge is exactly "slot n holds strand n"

For any full placement of 8 distinct Strand_Ids, `judgeT568B` returns `correct` true if and only if Slot n holds Strand_Id n for every n, and `wrongPins` is exactly the ascending list of Slot numbers n where Slot n does not hold Strand_Id n (empty when correct). Calling it twice on the same input returns equal results.

**Validates: Requirements 6.2, 6.3, 6.4, 12.1**

### Property 2: Swapping two pins of the T568B order flags exactly those two pins

For any two distinct pins i and j, the T568B order with Strands i and j swapped is judged not correct, and `wrongPins` equals the ascending pair [min(i, j), max(i, j)].

**Validates: Requirements 6.2, 6.3, 12.1**

### Property 3: Judge rejects incomplete or duplicated placements

For any placement that has an empty slot, a wrong length, or the same Strand_Id twice, `judgeT568B` returns an error result and no `correct` or `wrongPins` value.

**Validates: Requirements 6.5**

### Property 4: Shuffle is a seeded non-identity permutation

For any seed, `shuffleStrands(seed)` is a permutation of the Strand_Ids 1 to 8, is not equal to [1, 2, 3, 4, 5, 6, 7, 8], and is equal to `shuffleStrands(seed)` called again.

**Validates: Requirements 3.1, 3.2**

### Property 5: Every strand is in exactly one position after any operation

For any initial tray order and any sequence of `place` and `returnToTray` operations with arbitrary strands and arbitrary slot numbers (valid or not), each Strand_Id 1 to 8 appears exactly once across the tray and the slots, and `tray.length + filledCount` is 8.

**Validates: Requirements 4.1, 4.5, 4.7, 4.8**

### Property 6: Placing into a filled slot swaps the strands

For any placement state, any strand A and any slot S that holds a strand B, `place(A, S)` results in A in S and B in A's previous slot, or in the tray when A came from the tray. Placing into an empty slot leaves the previous slot or tray position of A empty and changes no other strand.

**Validates: Requirements 4.1, 4.3, 4.4, 4.5**

### Property 7: Invalid drops and invalid phases change nothing

For any placement state and any slot number that is not an integer from 1 to 8, `place` returns a state equal to the input. For any controller in phase `walking` or `solved`, `placeStrand` and `returnToTray` return false and leave the placement, the Selection and the mistake count unchanged.

**Validates: Requirements 4.9, 8.7**

### Property 8: Phase requests outside the table are rejected without effect

For any pair of phases (from, to) not in the transition table of requirement 1.1, `request(to)` from `from` returns false, does not throw, and leaves the phase, the placement, the Selection and the mistake count unchanged. For any pair in the table, it returns true and the phase is `to`.

**Validates: Requirements 1.1, 1.2**

### Property 9: The lever is shown if and only if all 8 slots are filled

For any placement state, `buildBoardView(...).lever.visible` is true if and only if all 8 slots hold a strand. For any controller in `crimping`, removing a strand from a slot or placing a strand cancels the hold, returns the phase to `board` and judges nothing.

**Validates: Requirements 5.1, 5.2, 5.3**

### Property 10: Crimp hold judges once, only after the full hold time

For any start time and any sequence of strictly increasing timestamps, a `CrimpHold` created with `holdSeconds` returns `holding` with an integer percent from 0 to 100 for every timestamp earlier than `start + holdSeconds * 1000`, returns `complete` exactly once at the first timestamp at or after it, and returns no second `complete` until `release()` and a new `press()`. A `release()` before completion resets the hold to idle and the controller does not judge.

**Validates: Requirements 5.4, 5.5, 5.6, 5.7, 5.8**

### Property 11: The verdict of a crimp is the judge's verdict, and a wrong crimp keeps the board

For any full placement, completing the crimp ends in phase `solved` if and only if `judgeT568B` reports `correct`. Otherwise it ends in phase `failed`, the mistake count rises by exactly 1, every strand is still in its slot, and the flagged slots equal `wrongPins`.

**Validates: Requirements 6.6, 7.1, 7.4, 8.1**

### Property 12: Any placement change after a failure returns to the board and clears the flash

For any controller in phase `failed` and any operation that changes the placement, the phase becomes `board` and the board view has no slot marked `wrong`.

**Validates: Requirements 4.12**

### Property 13: Closing and reopening the board keeps the work

For any placement state reached in phase `board`, closing the board and reopening it gives the same placement and the same tray order. The door stays locked until the phase `solved` has been reached.

**Validates: Requirements 2.5, 2.6, 3.7**

### Property 14: Wrong-pin list formatting and token guard

For any non-empty ascending list of distinct pins, `formatPinList` joins them with commas and "and" before the last number, and the filled fail line contains no `{` or `}`. For any missing, empty or non-finite token value, `fillTemplate` returns the fallback line when the Doctor line has one, and `null` when it has none (the line is not shown). A non-null result is never empty and never contains a literal `{token}`.

**Validates: Requirements 7.5, 7.6, 9.3, 9.6**

### Property 15: Board view marks wrong slots without relying on colour

For any phase `failed`, any `wrongPins` subset, any flash mode and any reduced-motion setting, every slot in `wrongPins` has `wrong` true (icon and text) and every other slot has `wrong` false. With reduced motion, every `flash` value is `'none'`, and in `pulse` mode no slot has `'red'`.

**Validates: Requirements 7.3, 7.8, 7.9, 11.1**

### Property 16: The Judge Tour places strand k at its scheduled time and ends solved with no mistakes

For any mount time and any sequence of tick timestamps with a fake clock, the `TourRunner` opens the board at `mount + 2.0 s`, places Strand k in Slot k at `mount + 3.0 s + (k - 1) * 0.2 s` with a tolerance of 0 ms, presses the crimp 0.5 s after the 8th strand, and the controller then reaches phase `solved` with 0 mistakes and requests Floor 1 at `solved + 1.6 s`, 8.0 s after the mount.

**Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7**

### Property 17: A new controller starts clean

For any previous controller state (any phase, placement, Selection, mistakes), a newly created and mounted controller is in phase `walking` with no placement, no Selection, 0 mistakes and a door locked. For any seed, two new controllers given the same seed use the same shuffle on their first board open.

**Validates: Requirements 1.8**

### Property 18: Pin names and pairs come from one table

For any Strand_Id n from 1 to 8, the label shown for the strand is `T568B_PINS[n - 1]`, which is one of the exact spellings of requirement 6.7, and the 1000BASE-T pairs derived from `T568B_PAIRS` are orange 1 and 2, blue 4 and 5, green 3 and 6, brown 7 and 8.

**Validates: Requirements 3.4, 6.1, 6.7, 9.4**

## Testing Strategy

**Dual approach.** Unit tests cover examples, wiring and edge cases. Property tests cover the universal properties above. Both run under Vitest in the `node` environment with `fast-check`, at least 100 iterations per property. Each property test carries the tag `Feature: prologue-gameplay, Property N: <title>`.

**Required test (req 12.1, 12.2).** `src/floors/prologue/__tests__/judge.test.ts`: asserts the exact `T568B_PINS` table, Property 1 on the solved placement and on at least one swap of two pins, with no DOM and no WebGL, run by `npm test`. This is the only required test. Every other test in the task list is optional and marked with `*` (req 12.3).

**Property tests (optional, marked `*`).**

| Property | File | Generators |
|---|---|---|
| 1, 2 | `judge.test.ts` (required) | permutations of 1 to 8, pairs of pins |
| 3, 18 | `judge.errors.test.ts` | arrays with nulls, duplicates and wrong lengths, Strand_Ids 1 to 8 |
| 4 | `shuffle.test.ts` | integer seeds |
| 5 | `placement.invariant.test.ts` | tray permutations, operation sequences with valid and invalid slots |
| 6 | `placement.swap.test.ts` | placement states, strands, filled and empty slots |
| 7 (state part) | `placement.invalid.test.ts` | non-integer and out-of-range slot numbers |
| 7 (controller part) | `controller.phases.test.ts` | fake ports, controllers in `walking` and `solved` |
| 8 | `phase.test.ts` | all pairs of phases |
| 9 (view part) | `boardViewModel.lever.test.ts` | placement states |
| 9 (controller part) | `controller.cancel.test.ts` | fake ports, strands removed or placed while `crimping` |
| 10 | `crimpHold.test.ts` | start time, increasing timestamp lists, release points |
| 11 | `controller.verdict.test.ts` | full placements, fake ports, fake clock |
| 12 | `controller.failed.test.ts` | wrong placements, placement changes after a failure |
| 13 | `controller.reopen.test.ts` | operation sequences, close and reopen |
| 14 | `format.test.ts` | ascending pin lists, token values with null, empty, NaN, lines with and without fallback |
| 15 | `boardViewModel.wrong.test.ts` | wrongPins subsets, flash mode, reduced motion |
| 16 | `tour.test.ts` | mount times, tick sequences with the fake clock |
| 17 | `controller.fresh.test.ts` | previous controller states, seeds |

**Unit and example tests (optional, marked `*`).**

- The inert factory (`floor.test.ts`): `createPrologue()` without deps mounts the greybox, adds no Board_View and makes no network call (req 1.3).
- `App` (`src/ui/__tests__/app.prologue.test.ts`) registers `createPrologue(deps)` for `prologue` when no override is given, and keeps an override when one is given (req 1.5).
- Exact Doctor line text and the fallback of `fail1` (req 2.1, 2.4, 7.5 to 7.7, 8.3, 8.5).
- The Board_View in a DOM test (`src/ui/prologue/__tests__/boardView.test.tsx`, jsdom, only for this file): 8 numbered slots, labels, the sprite `error` swap, focus order, Escape order (clear Selection, then close), the aria-live announcement.
- Unmount (`floor.test.ts`): no listener, timer, geometry, material or texture left, and no callback after `dispose()` (req 1.7, 11.4). Uses counters on fake ports and `scope` disposal counts.
- A source scan (smoke, in `floor.test.ts`) that `src/floors/prologue/` and `src/ui/prologue/` contain no `Math.random` and no `fetch`, `WebSocket` or adapter import (req 11.5, 11.6).
- The `Door` (`src/engine/__tests__/door.direction.test.ts`) with `direction: 'up'` moves up, and `'down'` keeps the current behaviour.

**Not automated.** The 60 FPS and 4 draw call budget (req 11.3) is checked by hand on a mid-range laptop with the existing perf overlay, and by the `threejs-perf-auditor` review.
