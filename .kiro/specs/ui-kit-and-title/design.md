# UI Kit and Title: Design

## Overview

This spec adds `src/ui/`: an app shell with a loading screen and a title screen, plus a small UI kit (clay button, clay-smear transition, subtitle bar, accessibility settings, data-mode badge). It is plain TypeScript and DOM/CSS laid over the existing Three.js canvas. No framework is added. The existing engine is reused through a few small, backward-compatible seams (section 6).

Design priorities, from `product.md`: it always runs, network facts are correct, it looks handmade, it is fast. For this spec that gives five rules:

1. **Logic is separate from the DOM.** The Screen_State machine, the button state logic, the smear geometry, subtitle pagination, the settings parser, the Data_Mode mapping, the preload counter and the START/QUIT flow (through ports) are pure or port-based modules. The vitest environment is `node` (no jsdom), so these carry the property tests. Thin DOM wrappers (`ClayButton`, `ClaySmear`, `SubtitleBar`, the screens) call them and are checked by hand.
2. **One config, one strings file, one theme.** `src/ui/config.ts` holds every tuning value, `src/ui/strings.ts` every visible sentence, `src/ui/theme.ts` every colour and font token. Tests read the config.
3. **Missing art never blocks the game.** Every image has a CSS fallback. A failed asset is counted as settled and the screen still works.
4. **Reuse, do not copy.** One `SensitivityStore`, one `HudView`, one `Fader` interface, one stop-motion function, one seeded generator.
5. **No invented data.** The only numbers on these screens are real asset counts and the data-mode badge, which comes from one real adapter call.

### 1.1 Decisions

| # | Decision | Why |
|---|---|---|
| U1 | The `Engine` is created when START EXORCISM is pressed, not at page load. | The title costs no GPU work, and the engine's HUD ("Click to enter") cannot show over the title. |
| U2 | Cursor hotspot is x 8, y 1. | Measured from the processed `cursor-hand.png` (64 by 64) and recorded in `ASSETS.md`. The storyboard table was updated to match. |
| U3 | The Judge Tour flag is kept in `ScreenState` and is not saved. The URL parameter `?tour=1` turns it on at load. | A judge who reloads gets the normal title, and a shared link with `?tour=1` opens with the tour on. "Stored in state" is met. |
| U4 | Reduce flashing defaults to ON only when `prefers-reduced-motion: reduce` is set and nothing is stored. | Safe default for players who already asked their OS for less motion. |
| U5 | The data-mode badge comes from one RIPEstat RPKI call with `preferLive: true`. Two extra texts exist: `CHECKING` and `NO DATA`. | The three modes must be real. Before the first result, or when nothing is available, the badge must not claim one. |
| U6 | Charcoal clay `#1c1a1f` is a UI neutral outside the seven Palette colours. | Section 11 asks for dark charcoal plates. It is now listed in `.kiro/steering/art-style.md` as "charcoal clay #1c1a1f (UI plates and panels)". Everything else uses `PALETTE`. |
| U7 | The smear is two halves of 0.4 s (cover, swap, reveal), drawn with `clip-path` polygons, and implements the engine `Fader`. | Matches the existing 0.4 s floor fade and removes the plain-fade `DomFader` from the game. |
| U8 | The button uses the native `click` event for activation. The state logic is visual only. | The browser already gets Enter, Space and "release outside does not click" right. |
| U9 | The App owns one `SensitivityStore` and passes it to the Engine. | One value, one storage key, live updates. |
| U10 | In-game, a SETTINGS button shows while pointer lock is off. | The player needs a way to the settings after pressing Esc. |
| U11 | START and QUIT run through a flow object with ports (screens, smear, game host, wait). | The order of steps and the failure path can be tested without a browser. |
| U12 | No web font is bundled yet. System font stacks fill both roles. | Needs a licence check first. Tokens and `@font-face` slots are ready. |

## Architecture

```mermaid
flowchart TB
  main[main.ts] --> App
  subgraph App[src/ui]
    State[screenState.ts<br/>pure reducer] --> Flow[flow.ts<br/>ports + order]
    Flow --> Screens[screens/*<br/>loading, title, placeholder, farewell]
    Flow --> Smear[claySmear.ts + smear.ts]
    Flow --> Host[gameHost.ts]
    Screens --> Btn[clayButton.ts + button.ts]
    Screens --> Badge[dataModeBadge.ts + dataMode.ts]
    Screens --> Panel[settingsPanel.ts]
    Panel --> Set[settings.ts]
    Sub[subtitleBar.ts + subtitles.ts]
    Assets[assets.ts<br/>paths, preload counter]
    Cfg[config.ts / strings.ts / theme.ts]
  end
  Host --> Engine[src/engine Engine]
  Smear -. implements Fader .-> Engine
  Panel --> Sens[SensitivityStore]
  Host --> Sens
  Badge --> Adapters[src/adapters getRpkiValidation]
```

Screen flow (the `game` state has no Screen: the UI_Root is transparent):

```mermaid
stateDiagram-v2
  [*] --> boot
  boot --> title: assets settled
  title --> loading_game: START EXORCISM
  loading_game --> game: engine ready
  loading_game --> title: engine failed (notice)
  title --> possessed_placeholder: IS YOUR NETWORK POSSESSED?
  possessed_placeholder --> title: BACK
  title --> farewell: QUIT
  farewell --> title: after hold
```

Layers, from the bottom: canvas (no z-index), engine HUD (`z-index` 5), UI_Root (10), clay smear (20, same as the old `DomFader`), engine debug overlay (30).

### 2.1 Module layout

```
src/ui/
  config.ts          UI_CONFIG (frozen): smear, titleZoom, badge, subtitles, quit, buttons, breakpoint
  strings.ts         every visible sentence
  theme.ts           colour and font tokens, contrast helper
  style.css          the one CSS file (extends the existing one)
  assets.ts          asset paths, pickBackdrop, backdropSources, PreloadCounter, preloadAssets
  settings.ts        parseBool, SettingsStore, lightFlashMode
  screenState.ts     ScreenState, Action, reduce (pure)
  flow.ts            AppFlow: START, POSSESSED, BACK, QUIT through ports
  button.ts          ButtonState, reduceButton, visualOf, buttonImage (pure)
  clayButton.ts      ClayButton (DOM): Image_Button and Plate_Button
  smear.ts           smearFrame, smearPolygon, toClipPath (pure)
  claySmear.ts       ClaySmear (DOM), implements Fader
  subtitles.ts       paginate, pageSeconds, hasUnresolvedToken (pure)
  subtitleBar.ts     SubtitleBar (DOM)
  dataMode.ts        toDataMode, DataModeMonitor (no DOM)
  gameHost.ts        GameHost interface, EngineGameHost
  app.ts             App: builds the UI_Root, screens, flow, stores
  screens/
    loadingScreen.ts  titleScreen.ts  placeholderScreen.ts  farewellScreen.ts
    settingsPanel.ts  gameOverlay.ts  dataModeBadge.ts
  __tests__/
src/engine/storage.ts   safeLocalStorage (moved out of engine.ts)
```

## Components and Interfaces

### 3.1 Config, strings, theme

```ts
export const UI_CONFIG = Object.freeze({
  breakpointPx: 1400,                       // below this, use the 1280 backdrops
  titleZoom: { from: 1.0, to: 1.02, seconds: 30 },
  buttons: { startMaxWidthPx: 420, possessedMaxWidthPx: 480, quitMaxWidthPx: 180, hoverScale: 1.04 },
  cursor: { hotspotX: 8, hotspotY: 1 },
  smear: {
    seconds: 0.8,                           // total
    rows: 12,                               // polygon rows
    wobblePercent: 6,                       // A, see 3.6
    rimPercent: 1.5,
    seed: 0xc1a7,
    reducedMotionHalfSeconds: 0.2,
  },
  subtitles: { maxLines: 2, maxCharsPerLine: 52, minSeconds: 2, charsPerSecond: 15, minFontPx: 20 },
  quit: { holdSeconds: 2 },
  badge: {
    probe: { asn: 'AS13335', prefix: '1.1.1.0/24' },   // a real, small RIPEstat call
    timeoutMs: 4000,
    recheckSeconds: 60,
  },
} as const);
```

`strings.ts` exports `TITLE`, `BUTTONS` (START EXORCISM, IS YOUR NETWORK POSSESSED?, QUIT, BACK, CLOSE, SETTINGS), `LOADING` (boot status template, game status), `FAREWELL = 'The Doctor will wait.'`, `POSSESSED_PLACEHOLDER`, `SETTINGS`, `BADGE` (the five texts and tooltip templates), `ERRORS` (reuses `UI.webglRequired` from the engine).

`theme.ts` exports `COLORS` (`charcoal`, and `amber`, `bone`, `blood`, `purple` from `PALETTE`), `FONTS` (`display`, `body`, `mono` as system stacks), `contrastRatio(hexA, hexB)` (WCAG relative luminance) and a function that writes the tokens as CSS custom properties on the UI_Root. Fonts: display role for titles and button labels, body role for everything readable, mono for IPs (not used yet). The display role is never applied to the badge, subtitles or numbers.

### 3.2 Assets (`assets.ts`)

```ts
export const ASSETS = {
  buttons: {
    start:     { idle: '/assets/ui/btn-start.png',     hover: '/assets/ui/btn-start-hover.png',     pressed: '/assets/ui/btn-start-pressed.png' },
    possessed: { idle: '/assets/ui/btn-possessed.png',  hover: '/assets/ui/btn-possessed-hover.png',  pressed: '/assets/ui/btn-possessed-pressed.png' },
    quit:      { idle: '/assets/ui/btn-quit.png',       hover: '/assets/ui/btn-quit-hover.png',       pressed: '/assets/ui/btn-quit-pressed.png' },
  },
  plate: '/assets/ui/btn-plate-blank.png',                       // optional, not in the repo yet
  cursor: '/assets/ui/cursor-hand.png',
  backdrops: { title: ['/assets/bg/title-mansion-1280.jpg', '/assets/bg/title-mansion-1920.jpg'],
               loading: ['/assets/bg/loading-mansion-1280.jpg', '/assets/bg/loading-mansion-1920.jpg'] },
} as const;

export function pickBackdrop(widthPx: number, name: 'title' | 'loading'): string;   // < breakpoint: 1280, else 1920, NaN: 1920
export class PreloadCounter { constructor(ids: readonly string[]); settle(id: string, ok: boolean): void; get settled(): number; get total(): number; get progress(): number; get done(): boolean; get failed(): readonly string[] }
export function preloadAssets(urls: readonly string[], counter: PreloadCounter, loadImage?: (url: string) => Promise<void>): Promise<void>;
```

The title screen uses `<picture>` with a `media="(max-width: 1399px)"` source, so the browser downloads one file. `pickBackdrop` is the pure rule behind it and is what the property test checks. The preload list is the loading backdrop (first), the title backdrop for the current width, the nine button PNGs and the cursor. The optional plate image is probed once with `Image` and never counted in the total. `preloadAssets` takes a `loadImage` function so tests need no DOM.

### 3.3 Settings (`settings.ts`)

```ts
export interface AppSettings { subtitles: boolean; reduceFlashing: boolean }
export function parseBool(raw: unknown): boolean | null;            // 'true' -> true, 'false' -> false, anything else -> null
export class SettingsStore {
  constructor(storage: StorageLike | null, prefersReducedMotion: boolean);   // StorageLike comes from the engine
  get(): Readonly<AppSettings>;
  set(patch: Partial<AppSettings>): void;       // writes inside try/catch, notifies subscribers
  subscribe(fn: (s: Readonly<AppSettings>) => void): () => void;
}
export function lightFlashMode(s: AppSettings): 'strobe' | 'pulse';
```

Defaults: `subtitles: true`, `reduceFlashing: prefersReducedMotion` when nothing valid is stored. Keys: `frankenet.settings.subtitles`, `frankenet.settings.reduceFlashing`. Sensitivity is not in this store: the panel reads and writes the engine's `SensitivityStore` (`value`, `set`), whose range, default and key come from `CONFIG.sensitivity`. `App` applies the class `fn-reduce-flashing` on `<html>` from a subscription.

### 3.4 Screen state and flow

```ts
export type ScreenId = 'boot' | 'title' | 'loading-game' | 'game' | 'possessed-placeholder' | 'farewell';
export interface ScreenState { screen: ScreenId; settingsOpen: boolean; judgeTour: boolean; busy: boolean; notice: string | null }
export type Action =
  | { type: 'boot-done' } | { type: 'start' } | { type: 'game-ready' } | { type: 'game-failed'; reason: string }
  | { type: 'open-possessed' } | { type: 'back' } | { type: 'quit' } | { type: 'farewell-done' }
  | { type: 'toggle-tour' } | { type: 'open-settings' } | { type: 'close-settings' }
  | { type: 'set-busy'; busy: boolean };
export function reduce(s: ScreenState, a: Action): ScreenState;     // pure, never throws
export function parseTourParam(search: string): boolean;             // true only when the query has tour=1
export function initialState(opts?: { judgeTour?: boolean }): ScreenState;
```

`parseTourParam` reads the query string with `URLSearchParams` and returns true only when `tour` is present and its value is exactly `1`. Any other value (`0`, `true`, empty, repeated keys whose first value is not `1`), a missing parameter, or a malformed string gives false, and it never throws. It works in every build, not only development builds, so a shared link opens with the tour on. `App` calls `initialState({ judgeTour: parseTourParam(location.search) })`, so the Judge_Tour_Toggle shows ON from the first paint. The toggle can still be switched off and on afterwards. The parameter is read once at load and is not written back to the URL.

Rules: `boot-done` only from `boot`. `start`, `open-possessed`, `quit` only from `title`. `back` only from `possessed-placeholder`. `game-ready` and `game-failed` only from `loading-game`; failure goes to `title` with the reason as `notice`. `farewell-done` only from `farewell`. `toggle-tour` only on `title`. `open-settings` only on `title` or `game`, and only when closed. While `busy`, every action except `set-busy`, `game-ready`, `game-failed`, `boot-done`, `farewell-done` and `close-settings` is ignored. A disallowed action returns the same state object. `judgeTour` starts false. `notice` clears on `start`.

`AppFlow` runs the sequences. It never touches the DOM: it uses ports.

```ts
export interface Ports {
  showScreen(id: ScreenId, state: ScreenState): void;      // swaps the DOM, or hides it for 'game'
  smear: { cover(): Promise<void>; reveal(): Promise<void> };
  game: { start(opts: { judgeTour: boolean }): Promise<{ ok: true } | { ok: false; reason: string }> };
  wait(seconds: number): Promise<void>;
}
export class AppFlow {
  constructor(ports: Ports, initial?: ScreenState);
  get state(): ScreenState;
  subscribe(fn: (s: ScreenState) => void): () => void;
  dispatch(a: Action): void;                                // direct, for toggles and settings
  startExorcism(): Promise<void>;
  openPossessed(): Promise<void>;
  back(): Promise<void>;
  quit(): Promise<void>;
  boot(preload: () => Promise<void>): Promise<void>;
}
```

Sequences (each sets `busy` true first and false last, and each ends in `finally` so a throwing port cannot leave the UI busy):

- **START:** `start` -> `smear.cover()` -> `showScreen('loading-game')` -> `game.start({ judgeTour })` -> on ok: `game-ready`, `showScreen('game')`, `smear.reveal()`; on failure: `game-failed`, `showScreen('title')`, `smear.reveal()`.
- **POSSESSED / BACK:** `cover` -> `showScreen(target)` -> `reveal`.
- **QUIT:** `cover` -> `showScreen('farewell')` -> `reveal` -> `wait(quit.holdSeconds)` -> `cover` -> `showScreen('title')` -> `reveal`.
- **boot:** `showScreen('boot')`, `await preload()`, `boot-done`, `showScreen('title')` (no smear, the page has just opened).

The seam for the intro cutscene is `ports.game.start`: the later spec replaces `EngineGameHost.start` with a function that plays the cutscene, then mounts the Prologue. The title screen does not change.

### 3.5 Clay button (`button.ts`, `clayButton.ts`)

```ts
export type Visual = 'idle' | 'hover' | 'pressed' | 'disabled';
export interface ButtonState { hover: boolean; pointerDown: boolean; keyDown: boolean; focusVisible: boolean; disabled: boolean }
export type ButtonEvent =
  | { type: 'pointerenter' } | { type: 'pointerleave' } | { type: 'pointerdown' } | { type: 'pointerup' }
  | { type: 'keydown'; key: string; repeat: boolean } | { type: 'keyup'; key: string }
  | { type: 'focus'; visible: boolean } | { type: 'blur' } | { type: 'disabled'; value: boolean };
export function reduceButton(s: ButtonState, e: ButtonEvent): ButtonState;
export function visualOf(s: ButtonState): Visual;
export function buttonImage(set: { idle: string; hover: string; pressed: string }, v: Visual): string;
```

`visualOf` priority: `disabled`, then `pressed` (pointer down while hovering, or Enter or Space down), then `hover` (hovering, or keyboard focus), then `idle`. `buttonImage` maps `disabled` to the idle image (the desaturation is CSS). Only Enter and Space count as key presses.

```ts
export interface ClayButtonOptions {
  label: string;                                   // accessible name, also the Plate_Button text
  images?: { idle: string; hover: string; pressed: string };   // omitted: Plate_Button
  maxWidthPx?: number;
  onActivate(): void;
  onHover?(): void; onPress?(): void;              // empty hooks for the sound spec
}
export class ClayButton {
  readonly element: HTMLButtonElement;
  constructor(opts: ClayButtonOptions, doc?: Document);
  setDisabled(value: boolean): void;
  focus(): void;
  destroy(): void;
}
```

DOM: `<button class="fn-btn" type="button" aria-label="START EXORCISM"><img alt="" ...></button>`. The `img` has an empty `alt` because the label is baked into the PNG and the button carries the accessible name. `data-visual` on the button drives the CSS (scale 1.04 on `hover`, desaturate on `disabled`). Activation is the native `click` event, guarded by `disabled`. A disabled button also gets `aria-disabled="true"` and an `aria-describedby` pointing to a visually hidden "unavailable" text. If the image fires `error`, the button switches to the Plate_Button look with the same label. The Plate_Button is a CSS plate, or the optional `btn-plate-blank.png` as a `background-image` when it loaded. The focus ring is `outline: 3px solid var(--fn-amber); outline-offset: 4px` on `:focus-visible`, and keyboard focus also shows the hover image.

### 3.6 Clay smear (`smear.ts`, `claySmear.ts`)

Pure core:

```ts
export type Phase = 'cover' | 'reveal';
export interface SmearFrame { step: number; progress: number }
export function smearFrame(elapsedSeconds: number, halfSeconds: number): SmearFrame;
export type Point = readonly [number, number];                 // percent of the viewport
export function smearPolygon(progress: number, step: number, phase: Phase, cfg?: SmearGeometry): Point[];
export function smearRimPolygon(progress: number, step: number, phase: Phase, cfg?: SmearGeometry): Point[];
export function coveredArea(poly: readonly Point[]): number;   // fraction of the viewport, 0..1
export function toClipPath(poly: readonly Point[]): string;    // 'polygon(0% 0%, ...)'
```

`smearFrame`: `progress = elapsed >= half ? 1 : getStopMotionTime(elapsed) / half` (clamped at 0 for negative or NaN), and `step = Math.round(getStopMotionTime(elapsed) * fps)`. With the 0.4 s half this gives progress values 0, 0.208, 0.417, 0.625, 0.833, then 1.

`smearPolygon` builds `rows + 1` points down the left edge of the wipe. For row `i` (`y = i * 100 / rows`): `noise = mulberry32(hash32(seed, step, i))() * 2 - 1`, and `edge = clamp(progress * (100 + 2A) - A + A * noise, 0, 100)` where `A = wobblePercent`. In the cover phase the covered region lies to the left of the edge: `(0,0), (edge_0, y_0), ..., (edge_rows, y_rows), (0,100)`. In the reveal phase the covered region lies to the right: `(100,0), (edge_0, y_0), ..., (100,100)`. Because the edge uses `progress * (100 + 2A) - A`, progress 0 puts every edge at 0 or below (nothing covered in the cover phase, everything covered in the reveal phase) and progress 1 puts every edge at 100 or above (everything covered, nothing covered). The wobble changes with `step`, so the edge boils at 12 FPS like stop motion.

Monotonic rule: between two consecutive steps the edge moves by `delta * (100 + 2A)` where `delta` is the progress increment, and the wobble can move it back by at most `2A`. The edge never goes backwards if `2A < delta * (100 + 2A)`. With 12 steps per second and a 0.4 s half, `delta = 1/(12 * 0.4) = 0.208`, so `A` must stay below about 13. The default is 6. A test checks the inequality for both the normal and the reduced-motion half.

`smearRimPolygon` is the same polygon with each edge point moved outward by `rimPercent` (right of the cover edge, left of the reveal edge), drawn under the clay layer so that a thin amber band shows along the edge.

DOM wrapper:

```ts
export class ClaySmear implements Fader {
  constructor(doc?: Document, opts?: { now?: () => number });
  cover(halfSeconds?: number): Promise<void>;
  reveal(halfSeconds?: number): Promise<void>;
  fadeOut(seconds: number): Promise<void>;      // = cover(seconds)
  fadeIn(seconds: number): Promise<void>;       // = reveal(seconds)
  run(swap: () => void | Promise<void>): Promise<void>;
  dispose(): void;
}
```

A `<div class="fn-smear" aria-hidden="true">` holds two child layers (rim, clay), full viewport, `z-index: 20`, `pointer-events: auto` while a smear runs (blocks input) and `display: none` when idle. A `requestAnimationFrame` loop exists only while a half is running. On each frame it calls `smearFrame`; it writes `clip-path` on the two layers only when `step` changed (at most 12 writes a second). After the cover half the layers stay fully covering until `reveal` starts. Reduced motion shortens each half to `reducedMotionHalfSeconds` and keeps the stepped look. The `halfSeconds` argument from the `Fader` calls (the engine passes 0.4) wins when given. Colours: clay layer charcoal, rim layer candle amber. Neither layer fades: opacity is always 1, so it is never a plain fade (the brightness changes only along the moving edge).

### 3.7 Subtitles (`subtitles.ts`, `subtitleBar.ts`)

```ts
export function paginate(text: string, maxCharsPerLine: number, maxLines: number): string[][];   // pages -> lines
export function pageSeconds(lines: readonly string[]): number;     // max(minSeconds, chars / charsPerSecond)
export function hasUnresolvedToken(text: string): boolean;         // true when the text contains '{' or '}'
export interface SubtitleLine { text: string; speaker?: string }   // speaker defaults to "The Doctor"
export class SubtitleBar {
  constructor(settings: SettingsStore, doc?: Document);
  show(line: SubtitleLine): Promise<void>;     // resolves after the last page, or at once when skipped
  clear(): void;
  dispose(): void;
}
```

`paginate` collapses runs of whitespace, splits into words, hard-splits any word longer than `maxCharsPerLine`, fills lines greedily, and groups lines `maxLines` at a time. The characters of all pages, with whitespace removed, equal the characters of the input with whitespace removed. `show` returns early (and shows nothing) when subtitles are off, or when `hasUnresolvedToken` is true (one `console.warn`, once per distinct text). The bar is `<div class="fn-subtitles" role="status" aria-live="polite">` with `pointer-events: none`, bottom centre, `z-index` above the HUD and below the smear, bone text on a charcoal plate at `minFontPx` or larger, in the body font. Each page uses one `setTimeout` (no per-frame work). A new `show` call cancels the line in progress and resolves its promise.

### 3.8 Data mode (`dataMode.ts`, `screens/dataModeBadge.ts`)

```ts
export type DataMode = 'LIVE' | 'CACHED' | 'GHOST';
export function toDataMode(b: ProvenanceBadge): DataMode;
export type BadgeState =
  | { kind: 'checking' }
  | { kind: 'mode'; mode: DataMode; provenance: Provenance }
  | { kind: 'no-data' };
export class DataModeMonitor {
  constructor(probe: (signal: AbortSignal) => Promise<TelemetryResult<unknown>>, opts?: { setInterval?; clearInterval? });
  get state(): BadgeState;
  start(): void;          // checks now and every recheckSeconds
  stop(): void;           // clears the timer, aborts the call in flight
  check(): Promise<void>; // one call; a result from an older call is ignored
  subscribe(fn: (s: BadgeState) => void): () => void;
}
```

The default `probe` calls `getRpkiValidation(UI_CONFIG.badge.probe, { preferLive: true, timeoutMs, signal })` from `src/adapters/`. It does not matter what the validation says: only `result.telemetry.provenance` is used. A result with `ok: false` gives `no-data`. A thrown error also gives `no-data`. The state is `checking` until the first result. Every call gets a sequence number, and only the newest call may set the state. `stop()` is called when the title is left, so no call or timer runs during the game. The title calls `start()` when it is shown, which also covers the return from QUIT or BACK.

The badge (`dataModeBadge.ts`) is a reusable component: `new DataModeBadge(source: { state, subscribe })`. It renders an icon glyph (a filled dot for LIVE, a small box for CACHED, a ghost outline for GHOST, a ring for CHECKING and a slash for NO DATA, as small inline SVG) and the text. Its `title` and `aria-label` read, for example, `Data mode LIVE. Source: RIPEstat rpki-validation. Captured 2026-11-16 14:02 UTC.` plus the note when present. The font is the body font.

### 3.9 Screens

- **LoadingScreen**(backdrop, statusText, indicator): `<section aria-busy="true">`, a `<picture>` backdrop, a status line in an `aria-live="polite"` element, and an indicator drawn with a CSS `steps(12)` animation (three bouncing clay dots) that is static under `prefers-reduced-motion`. `setStatus(text)` and `setProgress(settled, total)` update the text with the counts of the preload counter.
- **TitleScreen**: backdrop `<picture>` with the zoom animation `animation: fn-zoom <seconds>s steps(<seconds*12>, end) forwards` (stepped at 12 FPS, scale 1.00 to 1.02, disabled under reduced motion); a visually hidden `<h1>FRANKENET</h1>`; the three Image_Buttons in a column; below them the Judge_Tour_Toggle; the badge top right; the SETTINGS Plate_Button bottom left; a notice line (`role="alert"`) for start failures. Focus goes to START EXORCISM on show.
- **JudgeTourToggle** (inside the title module): `<button role="switch" aria-checked>` using the Plate_Button look, text `90 SECOND JUDGE TOUR` and `ON` or `OFF`.
- **PlaceholderScreen**: the loading-style backdrop with a clay plate holding the Doctor line and a BACK Plate_Button.
- **FarewellScreen**: solid black, the text `The Doctor will wait.` in the display font, in an `aria-live="assertive"` region.
- **SettingsPanel**: modal dialog (`role="dialog"`, `aria-modal`, `aria-labelledby`), two switches (subtitles, reduce flashing) with ON/OFF text, a range input (`min`, `max`, `step 0.1` from `CONFIG.sensitivity`) with the value as text, and a CLOSE Plate_Button. Focus moves in on open, Tab wraps inside, Escape closes, focus returns to the opener. A backdrop dims the screen behind it.
- **GameOverlay**: shown while the state is `game`. It holds the SubtitleBar mount point and a SETTINGS Plate_Button at the bottom right, visible only while `engine.controller` reports pointer lock off (`onLockChange`). The overlay root has `pointer-events: none`, and only the button has `pointer-events: auto`, so clicks reach the canvas.

Cursor: `.fn-ui, .fn-ui * , .fn-btn { cursor: url(/assets/ui/cursor-hand.png) 8 1, auto; }` is written from `UI_CONFIG.cursor`, so the hotspot is one value. The engine's `HudView` sets `body.style.cursor = 'none'` while pointer lock is active, and the UI_Root has no interactive element during `game` except the SETTINGS button, which is hidden while locked.

### 3.10 Game host (`gameHost.ts`)

```ts
export interface GameHost {
  start(opts: { judgeTour: boolean }): Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly engine: Engine | null;
}
export class EngineGameHost implements GameHost { constructor(deps: { canvas: HTMLCanvasElement; sensitivity: SensitivityStore; smear: Fader; floors: ... }) }
```

`start` creates the `Engine` with `{ canvas, floors: FLOORS, sensitivity, fader: smear, onWebglUnavailable: () => {} }`, awaits `engine.start('prologue')`, and returns `{ ok: false, reason: UI.webglRequired }` when the engine has no renderer (`start` returned `null`), `{ ok: false, reason: error }` when `goTo` failed, and `{ ok: true }` otherwise. A second call after success returns `{ ok: true }` without creating another engine. `judgeTour` is stored on the host (`host.judgeTour`) for the Judge Tour spec.

## 6. Engine seams

The only engine changes, all optional and backward compatible:

| Change | File | Effect |
|---|---|---|
| `safeLocalStorage()` moves out | `src/engine/storage.ts` (new), `engine.ts` imports it | App and Engine share one guard around `localStorage` |
| `EngineOptions.sensitivity?: SensitivityStore` | `engine.ts` | `this.sensitivity = opts.sensitivity ?? new SensitivityStore(safeLocalStorage())` |
| `EngineOptions.fader?: Fader` | `engine.ts` | used for the `SceneManager` fader instead of the `DomFader`; the `DomFader` is only created when no fader is given |
| `EngineOptions.onWebglUnavailable?: () => void` | `engine.ts` | passed to `createWebGLRenderer(canvas, undefined, show)` so the App shows its own notice |

`HudView`, `Controller`, `SceneManager` and the floors do not change. `src/ui/style.css` gains the UI styles. `index.html` gets one empty `<div id="ui-root">` (the unused `#hud` div stays) and the page title stays "FRANKENET". `src/main.ts` becomes: build the `App` with the canvas and call `app.boot()`.

## Data Models

```ts
// assets.ts
type ButtonImages = { idle: string; hover: string; pressed: string };
// screenState.ts   ScreenState, Action, ScreenId (3.4)
// settings.ts      AppSettings (3.3)
// dataMode.ts      DataMode, BadgeState (3.8)
// subtitles.ts     SubtitleLine, pages: string[][] (3.7)
```

Persisted state: three `localStorage` keys. `frankenet.settings.mouseSensitivity` already exists (engine). New: `frankenet.settings.subtitles`, `frankenet.settings.reduceFlashing`. The Judge Tour flag is not stored. It starts from the `?tour=1` URL parameter, else off.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, a formal statement about what the system should do. Properties are the bridge between human-readable requirements and machine-verifiable correctness.*

All properties read their limits from `UI_CONFIG` and `CONFIG`.

### Property 1: Smear progress is stepped, monotonic and complete

For any `halfSeconds` in the normal and reduced-motion values and any non-decreasing sequence of elapsed times, `smearFrame` returns progress values that never decrease, that are 0 at elapsed 0, that equal 1 at and after `halfSeconds`, and that, below `halfSeconds`, take only values `getStopMotionTime(t) / halfSeconds`. The number of distinct progress values in one half is at most `ceil(halfSeconds * fps) + 1`. Negative and NaN elapsed time give progress 0.

**Validates: Requirements 9.2, 9.3**

### Property 2: Smear polygon is valid, deterministic and covers correctly

For any `progress` in `[0, 1]`, any integer `step` and either phase, every point of `smearPolygon` lies inside `[0, 100]` on both axes, the result is identical on a second call, and the covered area is `0` for cover at progress 0 and for reveal at progress 1, and `1` for cover at progress 1 and for reveal at progress 0. For two consecutive steps of a half, the covered area of the cover phase never decreases and the covered area of the reveal phase never increases. The config satisfies `2 * wobblePercent < delta * (100 + 2 * wobblePercent)` for the normal and reduced-motion halves.

**Validates: Requirements 9.4, 9.5**

### Property 3: Backdrop choice follows the breakpoint

For any viewport width, `pickBackdrop` returns the 1280 file when the width is finite and below `UI_CONFIG.breakpointPx`, and the 1920 file otherwise (including NaN and Infinity), for both backdrop names. The choice never decreases in resolution as the width grows.

**Validates: Requirements 2.2**

### Property 4: Button visual follows the events

For any sequence of `ButtonEvent`s, `visualOf` is `disabled` whenever `disabled` is set, is never `pressed` unless the pointer is down while hovering or Enter or Space is down, is `hover` or `pressed` while hovering, is `hover` while keyboard-focused and not pressed, and returns to `idle` after the matching `pointerleave`, `pointerup`, `keyup` and `blur` events when nothing else holds it. `disabled` never produces `pressed`.

**Validates: Requirements 5.2, 5.4, 5.5, 5.6, 5.7**

### Property 5: Button image choice

For any `Visual`, `buttonImage` returns one of the three paths of the set. `idle` and `disabled` return the idle path, `hover` the hover path, `pressed` the pressed path, and the three paths of each title button are distinct. The pressed image is used without any extra scale (the CSS scale is 1 for `pressed`).

**Validates: Requirements 5.2**

### Property 6: Boolean settings

For any `unknown` raw value, `parseBool` returns `true` only for the string `true`, `false` only for the string `false`, and `null` otherwise. For any stored values and any `prefersReducedMotion`, `SettingsStore.get()` returns the parsed value when valid, otherwise `subtitles: true` and `reduceFlashing: prefersReducedMotion`. For any `set` sequence on a storage that works, a new store over the same storage returns the last values. For storage whose `getItem` or `setItem` throws, or `null` storage, no call throws and `get()` returns the last accepted values. `lightFlashMode` is `pulse` exactly when `reduceFlashing` is true.

**Validates: Requirements 11.1, 11.2, 11.3, 11.9**

### Property 7: Subtitle pagination keeps every character

For any text, `maxCharsPerLine >= 1` and `maxLines >= 1`, every page has at most `maxLines` lines, every line has at most `maxCharsPerLine` characters, no line is empty, the characters of all lines with whitespace removed equal the input with whitespace removed, and `pageSeconds` of any page is at least `minSeconds` and at least `chars / charsPerSecond`.

**Validates: Requirements 10.3, 10.4**

### Property 8: Unresolved tokens are never shown

For any text with no `{` or `}`, `hasUnresolvedToken` is false. For any text that contains a `{word}` span, it is true. A `SubtitleBar` fed a flagged line shows nothing, warns once for the same text, and resolves at once. A `SubtitleBar` with subtitles off shows nothing for any text.

**Validates: Requirements 10.6, 10.7**

### Property 9: Screen state machine

For any sequence of actions from the initial state: exactly one screen is current; a disallowed action returns the same state object; `judgeTour` changes only on `toggle-tour` while on `title` and not busy; `game-ready` is only accepted from `loading-game`; `game-failed` always lands on `title` with a notice; `start` is accepted only from `title` and not busy; while `busy`, `start`, `open-possessed`, `quit`, `back`, `toggle-tour` and `open-settings` change nothing; the screen after `farewell-done` is `title`. No sequence throws.

**Validates: Requirements 1.2, 1.4, 1.6, 1.7, 7.3, 7.5**

### Property 10: Data mode mapping and latest result wins

`toDataMode` maps `LIVE_STREAM` to `LIVE`, `CACHED_SNAPSHOT` to `CACHED` and `HISTORICAL_GHOST` to `GHOST`, and is injective. For any list of probe outcomes (each a provenance badge, a failure or a throw) that resolve in any order, the final state of `DataModeMonitor` equals the state derived from the outcome of the call that started last. The state is `checking` before any result. The state is `mode LIVE` only when that last outcome carried `LIVE_STREAM`. A failure or throw gives `no-data`. After `stop()`, no call is made and no state changes.

**Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.7, 8.8**

### Property 11: Preload progress

For any list of asset ids and any sequence of `settle` calls (including repeats and unknown ids), `progress` is always in `[0, 1]`, never decreases, equals `settled / total`, counts each id once, `done` is true exactly when every id has settled, and a failed asset counts as settled and is listed in `failed`. `preloadAssets` with a `loadImage` that rejects for some urls still ends with `done` true and never rejects.

**Validates: Requirements 2.3, 2.4, 3.2, 3.4**

### Property 12: START and QUIT flow order

With fake ports, for any outcome of `game.start`: START calls the ports in the order `cover`, `showScreen('loading-game')`, `game.start`, then (ok) `showScreen('game')` and `reveal`, or (failure) `showScreen('title')` and `reveal`; the final state is `game` or `title` with a notice; `busy` is false at the end, also when a port throws. QUIT calls `cover`, `showScreen('farewell')`, `reveal`, `wait(quit.holdSeconds)`, `cover`, `showScreen('title')`, `reveal`. POSSESSED and BACK each call `cover`, `showScreen(target)`, `reveal`. A second action started while `busy` runs no port call. `game.start` receives the `judgeTour` value of the state.

**Validates: Requirements 1.6, 6.1, 6.3, 6.4, 6.5, 6.7**

### Property 13: Tour URL parameter

For any query string, `parseTourParam` never throws and returns true exactly when the parsed query contains `tour` and its first value is the string `1`. For any other value of `tour`, any other parameters, an empty string, or a malformed string, it returns false. `initialState({ judgeTour: parseTourParam(s) }).judgeTour` equals the result, starts on the `boot` screen, and is not busy. Adding unrelated parameters before or after `tour=1` does not change the result.

**Validates: Requirements 7.2, 7.7**

## Error Handling

| Situation | Behaviour |
|---|---|
| Button PNG fails to load | The Image_Button becomes a Plate_Button with the same label (2.5) |
| Backdrop fails to load | Solid charcoal background, controls stay (2.6) |
| `btn-plate-blank.png` missing | CSS plate (2.7) |
| Any asset fails during boot | Counted as settled, one warning, boot continues (2.4) |
| WebGL unavailable at START | `game.start` returns `ok: false`, flow returns to the title with the notice (6.3) |
| `Engine.start` or `goTo` fails | Same: notice on the title, not stuck on loading |
| A flow port throws | `busy` is cleared in `finally`, the state returns to a Screen with controls (Property 12) |
| `localStorage` throws or holds junk | In-memory value, default (11.3) |
| Data-mode call fails, times out or throws | Badge shows `NO DATA`, title still works (8.5, 14.4) |
| Data-mode result arrives late | Ignored when a newer call has started (8.7) |
| Subtitle line with `{token}` left in | Not shown, one warning (10.6) |
| `prefers-reduced-motion` | No title zoom, static loading indicator, shorter smear halves, still stepped (3.7, 4.2, 9.11) |
| Smear started while another runs | The second waits for the first (queued promise chain), so the screen never swaps mid-wipe |
| Settings opened during a transition | Ignored while `busy` (1.6) |

## Performance Notes

- Idle title: no `requestAnimationFrame`, no timer faster than the 60 s badge recheck. The zoom and the loading indicator are CSS `steps()` animations.
- The smear loop runs only while a half is running, and writes the DOM at most 12 times a second.
- The Engine, its renderer, shadow maps and floors do not exist until START (U1).
- Screens remove their DOM nodes and listeners when left (14.3). The title is rebuilt on each return; it is small.
- Images are preloaded once and swapped by `src`, so hover and press do not trigger network requests or layout shifts. Images keep their intrinsic aspect ratio through `width` and `height` attributes.
- The badge probe is one small request every minute, only while the title is visible.

## Testing Strategy

### 9.1 Approach

Property-based tests cover the pure modules: smear, backdrop choice, button logic, settings, subtitle pagination, screen state, data-mode mapping, preload counter, and the flow with fake ports. DOM wrappers, CSS and the look are checked by the manual list in `docs/PROGRESS.md`.

- **Library:** `vitest` with `fast-check`. **Environment:** `node`. No jsdom is added.
- **Runs:** `numRuns: 200`. **Tag:** each property test carries `// Feature: ui-kit-and-title, Property N: <title>`.
- **Config:** tests import `UI_CONFIG` and `CONFIG`. The literals allowed are the requirement values themselves: total 0.8 s, 12 FPS, breakpoint 1400, hotspot 8 and 1, the farewell text, the button labels.
- **Pure modules import no DOM global at load.** A test imports each of them in `node` and asserts that `typeof document === 'undefined'` still holds.

### 9.2 Test files

| File | Covers |
|---|---|
| `src/ui/__tests__/smear.pbt.test.ts` | Properties 1 and 2, the config inequality, `toClipPath` format |
| `src/ui/__tests__/assets.test.ts` | Properties 3 and 11, the asset list matches `ASSETS.md` file names, the cursor CSS string |
| `src/ui/__tests__/button.pbt.test.ts` | Properties 4 and 5 |
| `src/ui/__tests__/settings.pbt.test.ts` | Property 6 |
| `src/ui/__tests__/subtitles.pbt.test.ts` | Properties 7 and 8 (the bar with a fake document-free sink) |
| `src/ui/__tests__/screenState.pbt.test.ts` | Properties 9 and 13, and examples: `?tour=1` gives ON, `?tour=0`, `?tour=true` and no parameter give OFF, the flag can be toggled off after a `?tour=1` load, START passes the flag on |
| `src/ui/__tests__/dataMode.pbt.test.ts` | Property 10 |
| `src/ui/__tests__/flow.test.ts` | Property 12 and the exact farewell text, QUIT, failure path |
| `src/ui/__tests__/theme.test.ts` | Contrast: bone on charcoal at least 7, amber on charcoal at least 4.5 |
| `src/engine/__tests__/engineOptions.test.ts` | The new `EngineOptions` fall back to the old behaviour when not given |
| `src/engine/__tests__/sourceRules.test.ts` | Extended to scan `src/ui/` |

`SubtitleBar` is split so that its timing and page logic take a small `SubtitleSink` (`setText`, `setVisible`) and a `schedule` function. The DOM sink is the thin part.

### 9.3 Manual checks (recorded in `docs/PROGRESS.md`)

Title at 1280 and 1920 widths (backdrop file used, zoom, button size), hover and pressed images, Tab-only run through every control, cursor hotspot on the fingertip, smear look at 0.8 s, subtitles at 2 lines, settings dialog focus trap, START into the Prologue then Esc then SETTINGS, QUIT message and return, reduced motion on, badge text with the network on and off, `?tour=1` opens with the toggle ON.

## Review Outcome

The open items of the first draft were reviewed and settled:

1. **Charcoal** `#1c1a1f` stays. It is recorded in `.kiro/steering/art-style.md` as "charcoal clay #1c1a1f (UI plates and panels)" (U6).
2. **Cursor hotspot** stays at 8,1, measured from the processed PNG. The storyboard reference was updated (U2).
3. **Badge probe** approved: one RIPEstat call on the title page, target `AS13335 1.1.1.0/24` (U5).
4. **Judge Tour** stays in app state, plus `?tour=1` to turn it on at load (U3, Requirement 7.7, Property 13).
5. **Missing art** (clay hourglass, blank plate, cracked disabled look): CSS fallbacks approved. The real files are dropped in later, and the blank plate is picked up automatically.
6. **Fonts**: no web font is bundled for now (U12).
7. **Intro cutscene** comes later through the `game.start` seam.
8. **Pause menu with Return to title** comes in a later spec. Until then the player reloads the page to get back to the title.
