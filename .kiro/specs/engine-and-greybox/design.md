# Engine and Greybox: Design

## Overview

This spec builds `src/engine/` (renderer, loop, scene manager, controller, interaction, clay material, stop-motion clock, lighting rig, GLB loader, debug overlay) and `src/floors/` (four greybox floors). No network calls and no telemetry are involved, so `src/adapters/` is not touched.

Design priorities, from `product.md`: it always runs, network facts are correct, it looks handmade, 60 FPS on a mid-range laptop. For this spec that gives five rules:

1. **Logic is separated from Three.js and the DOM.** Everything that can be decided without a GPU lives in a pure module (`stopMotion`, `movement`, `collision`, `sensitivity`, `flicker`, `hud`, `interaction`, `lightSelection`, `layout` files). The vitest environment is `node` (`vitest.config.ts`), with no jsdom, so these pure modules carry the property tests. Thin wrappers (`Controller`, `Renderer`, `HudView`, `DebugOverlay`) call them and are checked manually.
2. **One tuning file.** Every tuning value lives in `src/engine/config.ts`. Where `requirements.md` cites an exact number for one of them (3.0 m/s, 1.6 m, 0.3 m, 0.05 s, 2.5 m, 85 degrees, 0.2 to 3.0, 0.8 to 1.2), the config is the source of truth. Tests read the config and assert behaviour, not decimals.
3. **Disposal is structural.** Floors create GPU resources only through a per-floor `FloorScope`. `dispose()` is `scope.disposeAll()`, so a floor cannot forget a resource it created through the scope.
4. **Missing assets never break the game.** Every `.glb` is optional. Greybox blocks are always present.
5. **No invented numbers.** No `Math.random()` in `src/engine/` or `src/floors/`. Noise and flicker come from a seeded generator.

### 1.1 Decisions from the requirements review

| # | Decision | Where it shows up |
|---|---|---|
| D1 | `getStopMotionTime` returns `0` for `NaN`, negative, `Infinity` and `-Infinity`. It never throws. | 5.1, Property 4 |
| D2 | Crosshair and prompt hide when pointer lock is lost and return when it is regained. | 5.5, Property 16 |
| D3 | Default clay colour is bone `#d9cfb8`. Candle flicker factor stays within 0.8 to 1.2 of base intensity. | 5.3, 5.7, Property 9 |
| D4 | All tuning values in one config file. Tests read the config. | 5.2, Testing Strategy |
| D5 | Frame delta is clamped to `CONFIG.player.maxDelta` (0.05 s) before any movement. | 3.3, Property 5, Property 21 |
| D6 | `getStopMotionTime` uses an epsilon snap: `floor(x * 12 + EPS) / 12`. | 3.2, Properties 1 to 3 |

### 1.2 Approved design choices

- **Bump map built from a byte array (5.3).** The pure function `generateBumpBytes(seed, size)` returns a `Uint8Array` (value noise plus thumbprint ovals). The texture is a `THREE.DataTexture` built from those bytes. No external image is used, the result is seeded and identical on every run, and it can be tested in `node`, which has no canvas.
- **Stop-motion epsilon snap (5.10).** `getStopMotionTime` returns `Math.floor(nowSeconds * fps + EPS) / fps`. `EPS` is `CONFIG.stopMotion.epsilon`. The step-bound is asserted with a tolerance of `1e-9` because the snap can raise the result above `nowSeconds` by at most `EPS / fps`.
- **Game-complete through a lever stub (10.8a, 11.5).** The Finale has no exit Door. Activating the `exorcism-lever` Interactable fires `game-complete` through the Scene_Manager. This is a stub that the later Finale spec replaces with the real exorcism.
- **Shadow-casting lights (1.4).** Point-light shadows render six faces. The two shadow casters per floor are the cold rim light (spot) and, at most, one candle point light chosen by the Floor. Hero props only.
- **Per-floor layout tests (16.8).** Each floor has its own layout test file.

## Architecture

```mermaid
flowchart TB
  main[main.ts] --> Engine
  subgraph Engine[src/engine]
    Loop[GameLoop<br/>one rAF] --> Ctl[Controller]
    Loop --> SM[SceneManager]
    Loop --> Int[InteractionSystem]
    Loop --> Rnd[Renderer]
    Loop --> Dbg[DebugOverlay]
    Ctl --> Mv[movement.ts<br/>pure]
    Ctl --> Col[collision.ts<br/>pure]
    Ctl --> Sens[sensitivity.ts<br/>pure]
    Int --> Hud[hud.ts pure + HudView]
    SM --> Reg[Registry<br/>colliders / interactables / zones]
    SM --> Rig[LightingRig]
    SM --> Glb[GlbLoader]
    Rig --> Fl[flicker.ts + lightSelection.ts<br/>pure]
    Clock[StopMotionClock] --> stop[stopMotion.ts pure]
    Cfg[config.ts]
  end
  SM -->|mount ctx / dispose| Floors[src/floors/*<br/>prologue floor1 floor2 finale]
  Floors --> Lay[layout.ts per floor<br/>plain data]
```

Frame order (Requirement 1.5), one `requestAnimationFrame` callback:

```
dtRaw = (now - last) / 1000
dt    = min(dtRaw, config.player.maxDelta)
clock.tick(now)               // reads performance.now() once, steps to 1/12 s
controller.update(dt)         // raw time, not stepped
sceneManager.update(clock)    // floor animation, door animation, rig flicker
interaction.update()          // ray cast, HUD state
renderer.render()
debug.update(dtRaw, now)      // no work while hidden
```

### 2.1 Module layout

```
src/engine/
  config.ts            all tuning values (one file)
  strings.ts           prompt and placeholder text (Requirement 15.3)
  palette.ts           seven Palette constants
  prng.ts              mulberry32 and hash32 (seeded, no Math.random)
  stopMotion.ts        getStopMotionTime, StopMotionClock
  clayMaterial.ts      createClayMaterial, bump map, material tracking
  bumpMap.ts           generateBumpBytes (pure)
  movement.ts          computeMove, clampDelta, clampPitch, KeyState
  collision.ts         resolveMove (circle versus AABB list, swept per axis)
  sensitivity.ts       parseSensitivity, SensitivityStore
  controller.ts        Controller (PointerLockControls wrapper)
  registry.ts          Collider, Interactable, TriggerZone registry
  interaction.ts       InteractionSystem, EKey edge detector
  hud.ts               computeHud (pure) and HudView (DOM)
  flicker.ts           flickerFactor (pure)
  lightSelection.ts    selectCandleLights (pure)
  lightingRig.ts       LightingRig
  floorScope.ts        FloorScope (tracked disposables)
  sceneManager.ts      SceneManager, FLOOR_ORDER
  door.ts              Door state machine
  glbLoader.ts         GlbLoader, isGlb
  renderer.ts          Renderer, WebGL failure message
  debugOverlay.ts      DebugOverlay, FpsAverager
  events.ts            typed event emitter
  engine.ts            wires everything, owns the loop
  __tests__/           unit and property tests
src/floors/
  prologue/layout.ts   prologue/index.ts
  floor1/layout.ts     floor1/index.ts
  floor2/layout.ts     floor2/index.ts
  finale/layout.ts     finale/index.ts
  shared/              block builders, instanced helpers
  __tests__/
scripts/copy-draco.mjs   copies decoders from node_modules/three to public/draco/
public/draco/            generated, gitignored decoder files
```

## Components and Interfaces

### 3.1 Config (`src/engine/config.ts`)

One exported, frozen object. Nothing else in `src/engine/` or `src/floors/` contains a tuning literal.

```ts
export const CONFIG = Object.freeze({
  player: {
    walkSpeed: 3.0,        // m/s
    eyeHeight: 1.6,        // m
    radius: 0.3,           // m, horizontal circle
    maxDelta: 0.05,        // s, frame delta clamp, applied before movement (3.19)
    interactRange: 2.5,    // m
    pitchLimitDeg: 85,
  },
  sensitivity: { min: 0.2, max: 3.0, default: 1.0, storageKey: 'frankenet.settings.mouseSensitivity' },
  stopMotion: { fps: 12, epsilon: 1e-9 },   // EPS for the snap in getStopMotionTime
  flicker: { min: 0.8, max: 1.2, seed: 0x5eed },   // factor of base intensity
  lighting: { maxPointLights: 8, maxShadowLights: 2, shadowMapSize: 1024, ambientMax: 0.15 },
  renderer: { maxPixelRatio: 2 },
  glb: { maxConcurrent: 2, propsPath: '/assets/props/', dracoPath: '/draco/' },
  door: { openSeconds: 1.0, openSecondsReducedMotion: 0.1, fadeSeconds: 0.4 },
  debug: { fpsWindow: 30, updateHz: 4, lowFps: 55 },
  perf: { maxDrawCalls: 80, maxTriangles: 150_000, maxTexturesPerFloor: 3, slowMountMs: 500 },
  clay: { roughness: 0.88, metalness: 0.08, defaultColor: 0xd9cfb8, bumpSeed: 0xc1a7, bumpSize: 256 },
  hud: { minPromptPx: 20 },
} as const);
```

The numbers above are the starting values taken from the requirements. They can change without editing a test. Two limits stay fixed by the requirement text and are config values only for convenience: `lighting.maxPointLights` (6.4) and `door.openSeconds` must stay between 0.5 and 1.5 (11.3, checked by one example test against the config).

### 3.2 Stop motion (`stopMotion.ts`)

```ts
export function getStopMotionTime(nowSeconds: number): number {
  if (!Number.isFinite(nowSeconds) || nowSeconds < 0) return 0;     // D1
  const { fps, epsilon } = CONFIG.stopMotion;
  return Math.floor(nowSeconds * fps + epsilon) / fps;               // D6: epsilon snap
}

export class StopMotionClock {
  time = 0;                                   // stepped seconds, read by floors via ctx.clock
  tick(nowMs: number): void { this.time = getStopMotionTime(nowMs / 1000); }
}
```

The epsilon snap makes the function return the same value when applied to its own result. The function is pure and reads no clock (5.14). `StopMotionClock.tick` is the only caller that touches `performance.now()`, and the loop passes the value in, so tests supply time.

### 3.3 Movement and collision (pure)

```ts
export interface KeyState { w: boolean; a: boolean; s: boolean; d: boolean }

/** Writes the world-space XZ displacement for this frame into `out`. Length is 0 or walkSpeed * dt. */
export function computeMove(keys: KeyState, yaw: number, dt: number, out: { x: number; z: number }): void;
export function clampDelta(dtRaw: number): number;          // [0, config.player.maxDelta], NaN and negative -> 0
export function clampPitch(pitchRad: number): number;       // +/- config.player.pitchLimitDeg
```

`computeMove` builds the local vector from the keys (`forward = w - s`, `strafe = d - a`), normalises it when its length is above zero, multiplies by `walkSpeed * dt`, and rotates it by `yaw`. Opposite keys cancel to zero, so the length is `0` or `walkSpeed * dt`, never more.

```ts
export interface Aabb { minX: number; maxX: number; minZ: number; maxZ: number }
export interface Circle { x: number; z: number }

/**
 * Moves `pos` by (dx, dz), X axis first and then Z axis, each axis swept against every
 * collider expanded by `radius`. Writes the result into `out`. A box whose expanded
 * interior the move would cross stops the move at the box face, so a step longer than a
 * thin wall cannot jump it.
 */
export function resolveMove(pos: Circle, dx: number, dz: number, colliders: readonly Aabb[], radius: number, out: Circle): void;
```

Algorithm per axis (X shown, Z is symmetric): for each collider with `minZ - r < z < maxZ + r` (open interval on the other axis), if moving in `+x` and `x0 <= minX - r` and `x1 > minX - r`, set `x1 = minX - r`. If moving in `-x` and `x0 >= maxX + r` and `x1 < maxX + r`, set `x1 = maxX + r`. After clamping, the position is on the boundary of the expanded box, which is not strictly inside it, so the Z move then slides along the face (3.9). Treating each collider as a square expanded by `radius` is conservative at the corners (the circle can never be inside a box), and the sweep is what removes tunnelling at the largest per-frame step that `maxDelta` allows (`walkSpeed * maxDelta`, 0.15 m with the defaults). The Controller applies `clampDelta` before `computeMove`, so a stalled frame with a huge delta moves the player by at most that step.

Spawn points must start outside every expanded collider. A layout test checks this (see the per-floor layout tests in the Testing Strategy). `resolveMove` also contains a one-time depenetration step used only when a start position is already inside a collider (door removal or a bad layout): it pushes the circle out along the shortest axis. The no-tunnelling property starts from valid positions.

Doors: a closed Door owns a Collider in the registry. Removing it at the end of the opening animation removes it from the list passed to `resolveMove`.

### 3.4 Sensitivity (`sensitivity.ts`)

```ts
export function parseSensitivity(raw: unknown): number;   // always in [min, max]; invalid -> default

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class SensitivityStore {
  constructor(storage: StorageLike | null);               // null when localStorage itself is unavailable
  get value(): number;
  set(v: number): void;   // clamps into range, ignores NaN, writes inside try/catch
}
```

`parseSensitivity` accepts a number or a string, uses `Number(...)` on strings after `trim()`, requires `Number.isFinite`, and rejects values outside `[min, max]` by returning the default (3.14: outside the range means default, not clamp). `set` clamps because it is called from the settings UI, not from stored data. A throwing `getItem` or `setItem` is caught and the in-memory value stays (3.15).

### 3.5 Controller (`controller.ts`)

Wraps `PointerLockControls`. Responsibilities: pointer-lock request on canvas click (3.1), WASD key state, mouse-look scaled by `SensitivityStore.value` (applied on the next mouse movement because it is read at event time), pitch clamp, collision, eye height, `setEnabled(boolean)`, and `onLockChange(locked)`. On lock loss it clears `KeyState` (3.16). While disabled or while a floor transition runs it ignores movement and interact input (3.18, 11.6).

Scratch objects (`Vector3`, move vector, circle) are allocated once in the constructor and reused (14.8).

### 3.6 Registry (`registry.ts`)

```ts
export interface Collider extends Aabb { id: string; enabled: boolean }
export interface Interactable {
  name: string;                 // Prop_Name
  object: THREE.Object3D;       // mesh used for the ray cast
  instanceId?: number;          // for InstancedMesh targets such as lanterns
  prompt: string;
  lockedPrompt?: string;
  locked: boolean;
  enabled: boolean;             // false for greybox lanterns (8.5): registered, no prompt
}
export interface TriggerZone extends Aabb { name: string; inside: boolean }

export class Registry {
  addCollider(c: Collider): void;  removeCollider(id: string): void;
  addInteractable(i: Interactable): void;  addZone(z: TriggerZone): void;
  clear(): void;                   // called by SceneManager when a floor is disposed (2.4)
  counts(): { colliders: number; interactables: number; zones: number };   // debug overlay (13.8)
}
```

### 3.7 Interaction and HUD

```ts
export interface HudInput { locked: boolean; target: { prompt: string; lockedPrompt?: string; locked: boolean } | null }
export interface HudState {
  crosshairVisible: boolean;
  clickToEnterVisible: boolean;
  promptVisible: boolean;
  promptText: string;           // includes the "E" label unless the target is locked
}
export function computeHud(input: HudInput): HudState;
```

Rules: `crosshairVisible = locked`. `clickToEnterVisible = !locked`. `promptVisible = locked && target !== null`. A locked target shows `lockedPrompt` and no `E` label. This is what makes D2 hold: when pointer lock is lost the crosshair and prompt hide on that frame, and when it returns they show again with no extra state to reset.

`HudView` applies a `HudState` to three DOM elements. It writes to the DOM only when the state differs from the previous one (a small shallow compare), so there is no per-frame DOM work.

```ts
export class EKey {                       // edge detector (4.6)
  onKeyDown(repeat: boolean): boolean;    // true only on the first keydown of a press
  onKeyUp(): void;
}
```

`InteractionSystem.update()` casts one ray from the screen centre (`Raycaster.setFromCamera` with a reused `Vector2(0, 0)`), limited to `CONFIG.player.interactRange`, against the enabled interactable objects only. It resolves an `InstancedMesh` hit through `instanceId`. When `E` is pressed with a non-locked target it emits `interact { name }` on the typed emitter. In development builds it also logs the name (4.11).

### 3.8 Clay material (`clayMaterial.ts`, `bumpMap.ts`, `palette.ts`)

```ts
export interface ClayOptions { color?: THREE.ColorRepresentation; map?: THREE.Texture | null; emissive?: THREE.ColorRepresentation }
export function createClayMaterial(options?: ClayOptions): THREE.MeshStandardMaterial;
export function disposeClayMaterials(materials: Iterable<THREE.Material>): void;   // never touches the bump map
export function disposeSharedBumpMap(): void;                                      // Engine shutdown only
export function generateBumpBytes(seed: number, size: number): Uint8Array;
```

The default colour is bone `#d9cfb8` (D3), taken from `PALETTE.bone`, not repeated as a literal. Roughness and metalness come from `CONFIG.clay`. The bump map is created lazily on the first call and held in a module-level variable, so 100 calls give one texture (5.4). `bumpScale` is a config value. Materials created through the factory are added to a `WeakSet` so a floor can tell them from foreign materials during GLB material replacement (12.11).

`generateBumpBytes` uses `mulberry32(seed)`: value noise from a lattice of random values with smooth interpolation, plus 40 to 60 thumbprint ovals (elliptical rings with a slight tilt) drawn additively. Same seed, same size, same bytes.

### 3.9 Lighting rig (`lightingRig.ts`, `flicker.ts`, `lightSelection.ts`)

```ts
export function flickerFactor(tick: number, lightIndex: number): number;
//   rng = mulberry32(hash32(CONFIG.flicker.seed, lightIndex, tick))
//   return min + rng() * (max - min)         // always within [config.flicker.min, config.flicker.max]

export function selectCandleLights(candles: readonly Vec3[], spawn: Vec3, max: number):
  { lit: number[]; emissiveOnly: number[] };   // indices; lit = the `max` nearest to spawn
```

`tick = Math.round(clock.time * CONFIG.stopMotion.fps)`, so the factor changes 12 times per second and stays the same between ticks. It is stateless (a hash of seed, light index and tick), which makes it testable and replayable, and uses no `Math.random()` (6.7).

`LightingRig` creates, per floor: point lights in `PALETTE.amberCandle` at the lit candle positions; one cold blue-white rim light (spot or directional) with intensity lower than the combined candle base intensity; one hemisphere light with intensity at or below `CONFIG.lighting.ambientMax`; `setMood('calm')` (the type is `'calm'` now and later specs widen it). Shadow casters are limited to `CONFIG.lighting.maxShadowLights` with `shadow.mapSize` at `CONFIG.lighting.shadowMapSize`. `dispose()` removes every light from the scene and calls `light.shadow.map?.dispose()`.

### 3.10 FloorScope and Floor contract (`floorScope.ts`)

```ts
export class FloorScope {
  geometry<T extends THREE.BufferGeometry>(g: T): T;     // tracks and returns
  material<T extends THREE.Material>(m: T): T;
  texture<T extends THREE.Texture>(t: T): T;
  object<T extends THREE.Object3D>(o: T): T;             // added to the scene, removed on dispose
  listener(target: EventTarget, type: string, fn: EventListener): void;   // removed on dispose
  disposeAll(): void;                                    // idempotent (2.11)
}

export interface FloorContext {
  camera: THREE.PerspectiveCamera;
  clock: StopMotionClock;
  scope: FloorScope;
  clay: (options?: ClayOptions) => THREE.MeshStandardMaterial;   // creates through createClayMaterial and tracks in scope
  registry: Registry;
  rig: LightingRig;
  glb: GlbLoader;
  events: EngineEvents;
  completeGame(): void;   // fires game-complete through the Scene_Manager (Finale lever stub)
  reducedMotion: boolean;
}

export interface FloorModule {
  readonly layout: FloorLayout;                           // plain data, no WebGL
  mount(scene: THREE.Scene, ctx: FloorContext): void;
  dispose(): void;
}
```

`disposeAll()` runs in this order: remove listeners, remove objects from their parents, dispose geometries, dispose materials (never the shared bump map), dispose textures (never the shared bump map), then clear the lists. A second call finds empty lists and does nothing.

### 3.11 Scene manager (`sceneManager.ts`)

```ts
export const FLOOR_ORDER = ['prologue', 'floor1', 'floor2', 'finale'] as const;
export type FloorId = typeof FLOOR_ORDER[number];

export type GoToResult =
  | { ok: true; floor: FloorId }
  | { ok: false; error: string; current: FloorId | null };   // current: floor mounted afterwards, or null

export class SceneManager {
  readonly current: FloorId | null;
  goTo(id: string): Promise<GoToResult>;      // calls are chained, so a second call waits for the first (2.10)
  nextFloor(id: FloorId): FloorId | null;     // null for 'finale'
  completeGame(): void;                       // emits game-complete, never calls goTo (11.5)
  update(): void;
}
```

`goTo(id)`:

1. Unknown id: return `{ ok: false, error: 'unknown floor id: <id>' }`, current floor unchanged (2.8).
2. Dispose current floor (`floor.dispose()`, `registry.clear()`, `rig.dispose()`, `glb.cancelAll()`).
3. Create a fresh `FloorScope` and `LightingRig`, call `floor.mount(scene, ctx)` inside `try/catch`. On a throw, `scope.disposeAll()`, `rig.dispose()`, `registry.clear()`, then remount the previous floor with the same steps. If the remount succeeds, return `{ ok: false, error, current: <previous id> }` and the current id stays the previous id. If the remount also throws, clean up again, set the current id to `null`, report `null` to the overlay, and return `{ ok: false, error, current: null }` with both messages in `error`. A failed first mount has no previous floor, so the current id is `null`. The current id therefore never names a floor that is not mounted (2.9).
4. Place the camera at `layout.spawn`, report the id to the overlay (2.12, 2.2), start GLB loading for that floor (12.3, 12.4).
5. Log the mount time when it is over `CONFIG.perf.slowMountMs` in development builds (14.7).

The transition (fade out 0.4 s, `goTo`, fade in 0.4 s) is driven by `startExitTransition()`, which disables the Controller for its duration (11.4, 11.6). The Finale has no exit Door (10.8a). Its `exorcism-lever` Interactable handler calls `ctx.completeGame()`, which is `SceneManager.completeGame()`: it emits `game-complete` and does not call `goTo` (11.5). This is a stub; the later Finale spec replaces it with the real exorcism.

### 3.12 Doors (`door.ts`)

```ts
export class Door {
  constructor(opts: { name: string; collider: Collider; locked: boolean; exit: boolean; mesh: THREE.Object3D; onOpened: () => void });
  lock(): void;  unlock(): void;  isLocked(): boolean;
  update(clockTime: number): void;      // stepped opening animation
}
```

New doors start locked unless the dev flag `?unlock=1` is set (11.2). `unlock()` starts an animation of `door.openSeconds` (or `openSecondsReducedMotion` when reduced motion is on, 15.5) that reads the Stop_Motion_Clock, so the swing moves in 1/12 s steps. At the end it sets `collider.enabled = false` and removes it from the registry. Floor 1 creates `target-door-a/b/c` unlocked (11.8). The Finale creates no Door.

### 3.13 GLB loader (`glbLoader.ts`)

```ts
export function isGlb(bytes: ArrayBuffer): boolean;     // first four bytes are "glTF" (0x46546C67)

export interface GltfParserLike { parse(data: ArrayBuffer, path: string): Promise<{ scene: THREE.Object3D }> }
export interface GlbDeps { fetch: typeof fetch; makeParser: () => GltfParserLike; warn: (msg: string) => void }

export class GlbLoader {
  constructor(deps: GlbDeps);
  loadFloor(placeholders: PlaceholderRef[]): void;       // queue, 2 concurrent
  swap(propName: string, model: THREE.Object3D): boolean;
  cancelAll(): void;                                      // abort fetches, ignore late results, dispose them
}
```

Flow for each placeholder: `fetch('/assets/props/<name>.glb', { signal })`, then `arrayBuffer()`, then `isGlb(bytes)`. If the status is not OK, the fetch throws, or `isGlb` is false (this covers the dev server's HTML 200 for a missing path, 12.8), the loader calls `warn` once with the Prop_Name and keeps the block. Only then does it parse. The parser (`GLTFLoader` with a lazily created `DRACOLoader`, 12.2) is built on the first request. `makeParser` is injected so tests use a stub.

`swap(propName, model)`: fits the model into the placeholder bounding box (uniform scale to fit, centred on the placeholder position, same rotation), replaces non-clay materials by clay materials that keep `map` (12.11), sets `castShadow` only if the placeholder was a Hero_Prop (12.12), adds the model to the floor scope, disposes the placeholder geometry, and leaves registry entries pointing at the new object (12.6). A result that arrives after `cancelAll()` is disposed and never added (12.9).

`scripts/copy-draco.mjs` copies `node_modules/three/examples/jsm/libs/draco/gltf/*` to `public/draco/` (12.15). It is wired as an npm `predev` and `prebuild` script.

### 3.14 Debug overlay (`debugOverlay.ts`)

```ts
export class FpsAverager { push(dtSeconds: number): void; get fps(): number }   // ring of CONFIG.debug.fpsWindow frames
export class DebugOverlay {
  toggle(): void;                                  // F3, preventDefault, keeps pointer lock
  update(dtRaw: number, nowMs: number): void;      // returns at once while hidden
}
```

While hidden, `update` returns on its first line: no DOM writes and no string formatting (13.6). While visible it pushes the frame time into the averager every frame and rewrites the text at most `CONFIG.debug.updateHz` times per second. Below `CONFIG.debug.lowFps` the FPS line carries the text marker `LOW`. The text region has `pointer-events: none`. The dev-only buttons (four floors, `unlockAllDoors()`) sit in a separate element that does take pointer events and are stripped from production builds with `import.meta.env.DEV`. The overlay shows engine statistics only (13.12).

### 3.15 Renderer (`renderer.ts`)

`clampPixelRatio(dpr) = Math.min(dpr, CONFIG.renderer.maxPixelRatio)`. A resize handler sets size, aspect and pixel ratio in one call (1.2). Creation is wrapped in `try/catch`, and on failure it writes the "WebGL is required" message into the page (1.7). `webglcontextlost` calls `preventDefault()` and pauses the loop, and `webglcontextrestored` resumes it (1.8). The `visibilitychange` handler pauses and resumes the loop and resets `last` so that the first frame after resume has a clamped delta (1.6).

### 3.16 Events (`events.ts`)

A small typed emitter: `interact { name }`, `trigger-enter { zone }`, `game-complete {}`. `game-complete` is emitted only by `SceneManager.completeGame()`. It is not a `window` event, so later specs subscribe through `ctx.events`, and tests do not need a DOM.

## Floor Layouts

Each floor has `layout.ts`, plain data with no Three.js import: room size, ceiling height, spawn (position and yaw), a list of `PropSpec` (name, kind, position, size, hero, interactable prompt, locked prompt), `ColliderSpec[]`, `ZoneSpec[]`, candle positions and instanced-group descriptions. `index.ts` turns the layout into meshes. This keeps requirements 7 to 10 testable in `node` (16.8).

Names in the four floors:

| Floor | Room (m) | Named props, doors, zones |
|---|---|---|
| prologue | 10 x 8, ceiling 3.2 | `heart-machine` (hero, "Rewire the heart"), `heart-machine-zone` (footprint plus 1.5), `crypt-door` (locked, "The door is sealed"), 6 or more candles (one `InstancedMesh`), hanging cables (one `InstancedMesh`) |
| floor1 | hall 10 x 8, 3 corridors 2.5 x 18 | `corridor-a/b/c`, `route-sign-a/b/c`, lanterns `lantern-<a/b/c>-<1..8>` (instanced, `enabled: false`), `packet-ghost` (hero, y = 1.4), `target-door-a/b/c`, `target-zone-a/b/c` |
| floor2 | 12 x 10, ceiling 3.6 | `ouija-table` (hero, 3 x 2 top), `planchette` (hero), `side-table`, `tarot-power`, `tarot-firewall`, `tarot-bgp`, `candle-bgp`, `candle-probing`, `candle-telescope`, `ouija-zone` (footprint plus 1.2), `finale-door` (locked, "The way is sealed") |
| finale | 14 x 12, ceiling 4 | `operating-table`, `monster` (hero), server racks (instanced) and rack cables (instanced), `crt-oscilloscope` (hero), `lectern`, `grimoire` ("Open the Grimoire"), `exorcism-lever` (hero, "Pull the lever", fires `game-complete` through the Scene_Manager as a stub), `lectern-zone`, `lever-zone`. No exit Door. |

Floor 2 exports `setFlameHeight(name: 'candle-bgp' | 'candle-probing' | 'candle-telescope', normalised: number)`, which clamps the input to 0..1 and scales the flame mesh. It documents that a later spec drives it from data (9.7).

Name generation for lanterns is one function, `lanternName(corridor: 'a' | 'b' | 'c', hop: number): string`, returning `lantern-<letter>-<hop>`, used by the layout and by Property 15.

### 4.1 Draw call and texture budget

Shared geometries and materials are created once per floor and reused. Repeated objects use `InstancedMesh`: candles, hanging cables, lanterns (one mesh for all corridors, instance index per lantern), server racks, rack cables. A rough count for Floor 1 with the hall in view: walls and floor (about 6 merged or shared-material meshes), 3 route signs, 3 arch blocks, 3 doors, packet ghost, lantern instanced mesh, candle or lamp mesh, about 20 draw calls, well under 60 (8.11) and 80 (14.1). The textures per floor are the shared bump map plus at most two others (14.6). The Debug_Overlay shows the real numbers, and the manual 60 FPS check goes into `docs/PROGRESS.md` (16.11).

## Data Models

### 5.1 Types

```ts
export type Vec3 = readonly [number, number, number];

export interface PropSpec {
  name: string;                       // Prop_Name: /^[a-z0-9]+(-[a-z0-9]+)*$/, unique within the floor
  kind: 'box' | 'door' | 'instanced-member';
  position: Vec3;  size: Vec3;  yaw?: number;
  hero: boolean;                      // only hero props cast shadows
  solid: boolean;                     // registers a Collider
  prompt?: string;  lockedPrompt?: string;  locked?: boolean;
}
export interface ZoneSpec { name: string; center: Vec3; size: Vec3 }
export interface FloorLayout {
  id: FloorId;
  room: { width: number; depth: number; height: number };
  spawn: { position: Vec3; yaw: number };
  props: PropSpec[];
  colliders: Array<Aabb & { id: string }>;
  zones: ZoneSpec[];
  candles: Vec3[];
}
```

### 5.2 Strings (`strings.ts`)

Prompts and placeholder text are exported as plain constants (15.3): `PROMPTS.rewireHeart`, `PROMPTS.cryptDoorLocked`, `PROMPTS.finaleDoorLocked`, `PROMPTS.openGrimoire`, `PROMPTS.pullLever`, `PROMPTS.tarotPower`, `PROMPTS.tarotFirewall`, `PROMPTS.tarotBgp`, `UI.clickToEnter`, `UI.webglRequired`, and `UI.interactKeyLabel = 'E'`. Prompt elements use a font size from `CONFIG.hud.minPromptPx` or larger (15.4).

### 5.3 Persisted state

Only one `localStorage` key: `frankenet.settings.mouseSensitivity`, a stringified number. Anything else stored there is treated as missing.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection before listing: the prework found about twenty testable criteria. Requirements 2.6 and 2.7 collapse into one leak-free property, 3.2 to 3.4 into the sensitivity and movement properties, and 4.1, 4.2, 4.3, 4.7, 3.17 and 4.8 into one HUD property. 5.9 and 5.10 are covered by the four stop-motion properties. Requirement 2.11 (double dispose) is kept separate because it checks a different thing (no change on a second call) than the multi-floor sequence does. The properties below read their limits from `CONFIG`.

### Property 1: Stop-motion step bound

For any finite `nowSeconds >= 0`, `getStopMotionTime(nowSeconds)` is less than or equal to `nowSeconds` and greater than `nowSeconds - 1/CONFIG.stopMotion.fps`, within a tolerance of `1e-9`.

**Validates: Requirements 5.10, 5.11**

### Property 2: Stop-motion idempotence

For any finite `nowSeconds >= 0`, applying `getStopMotionTime` to its own result returns the same value. The epsilon snap of D6 is what guarantees this.

**Validates: Requirements 5.10, 5.12**

### Property 3: Stop-motion monotonic

For any finite `a` and `b` with `0 <= a <= b`, `getStopMotionTime(a) <= getStopMotionTime(b)`.

**Validates: Requirements 5.13**

### Property 4: Stop-motion invalid input

For any input that is `NaN`, negative, `Infinity` or `-Infinity`, `getStopMotionTime` returns `0` and does not throw.

This is decision D1.

**Validates: Requirements 5.10a**

### Property 5: No tunnelling

For any list of non-overlapping or overlapping boxes (including boxes thinner than one frame step), any start position of radius `CONFIG.player.radius` that begins outside every box, any sequence of move vectors whose length per frame is at most `CONFIG.player.walkSpeed * CONFIG.player.maxDelta` (the delta clamp of 3.19), `resolveMove` leaves the player circle outside every box after every step (distance from the circle centre to each box is at least the radius minus `1e-9`), and no step moves the player to the other side of a box it was outside of.

**Validates: Requirements 3.8, 3.9, 3.10, 3.19**

### Property 6: Diagonal normalisation

For any key combination of W, A, S, D, any yaw and any `dt` in `[0, CONFIG.player.maxDelta]`, the length of the displacement from `computeMove` is either `0` (no keys, or opposite keys that cancel) or equal to `CONFIG.player.walkSpeed * dt` within `1e-9`. A diagonal combination therefore moves at the same speed as a single key.

**Validates: Requirements 3.3, 3.4**

### Property 7: Frame-rate independence

For any total duration `T` and any two frame counts `n1` and `n2` where `T / n1` and `T / n2` are both at most `CONFIG.player.maxDelta`, moving with a fixed key state and yaw through open space (no colliders) for `n1` frames of `T / n1` and for `n2` frames of `T / n2` gives the same final position within a tolerance of `1e-6`. For any `dtRaw`, `clampDelta(dtRaw)` is in `[0, CONFIG.player.maxDelta]`.

**Validates: Requirements 3.5, 3.10**

### Property 8: Pitch clamp

For any sequence of pitch deltas, the pitch after `clampPitch` is always within `+/- CONFIG.player.pitchLimitDeg` degrees, and a pitch already inside the range is unchanged.

**Validates: Requirements 3.7**

### Property 9: Flicker range

For any integer `tick >= 0` and any non-negative integer `lightIndex`, `flickerFactor(tick, lightIndex)` lies within `[CONFIG.flicker.min, CONFIG.flicker.max]`. One example test also checks that the configured range itself sits within 0.8 to 1.2 (decision D3).

**Validates: Requirements 6.6, 6.7**

### Property 10: Flicker steps at the stop-motion rate and is deterministic

For any `lightIndex` and any two clock times that map to the same stop-motion tick, the flicker factor is identical. Calling `flickerFactor` twice with the same arguments returns the same value.

**Validates: Requirements 6.6, 6.7**

### Property 11: Leak-free scene manager

For any sequence of 20 or more `goTo` calls over the four floor ids (floors that allocate tracked geometries, materials, textures, objects and listeners through `FloorScope`), after the sequence the live geometry, material, texture, listener and scene-child counts equal the counts of the final floor mounted once from a fresh start, and every resource created by a disposed floor has had `dispose` called exactly once.

**Validates: Requirements 2.1, 2.3, 2.4, 2.5, 2.6, 2.7**

### Property 12: Double dispose is harmless

For any floor mounted by the Scene_Manager, calling `dispose()` a second time does not throw and leaves every tracked count unchanged.

**Validates: Requirements 2.11**

### Property 13: Sensitivity parsing

For any value of type `unknown` (numbers including `NaN` and infinities, strings, `null`, `undefined`, objects), `parseSensitivity` returns a finite number within `[CONFIG.sensitivity.min, CONFIG.sensitivity.max]`. For any finite number or numeric string inside the range, it returns that number. For any other input it returns `CONFIG.sensitivity.default`.

**Validates: Requirements 3.11, 3.14**

### Property 14: Sensitivity persistence round trip

For any number `v` in range, `SensitivityStore.set(v)` on one store and then reading a new store over the same storage returns `v`. For any storage whose `getItem` or `setItem` throws, no call on the store throws, and `value` reflects the last accepted `set`.

**Validates: Requirements 3.12, 3.13, 3.15**

### Property 15: Prop_Name uniqueness and format

For any corridor letter in `a`, `b`, `c` and hop number from 1 to the layout's lantern count, `lanternName` returns a string matching `^[a-z0-9]+(-[a-z0-9]+)*$`, and the set of names is unique. For each of the four floor layouts, all `PropSpec` names, zone names and lantern names together are unique within the floor and match the pattern.

**Validates: Requirements 8.4, 16.7**

### Property 16: HUD follows pointer lock

For any `HudInput`, `crosshairVisible` equals `locked`, `clickToEnterVisible` equals `!locked`, and `promptVisible` is true only when `locked` is true and a target exists. Applying a sequence of lock and unlock inputs ends in the state that matches the last input alone (hide on lock loss, return on regain, no memory). A locked target shows its locked prompt and no `E` label.

This is decision D2.

**Validates: Requirements 3.17, 4.1, 4.2, 4.3, 4.7, 4.8**

### Property 17: Interact fires once per key press

For any sequence of `keydown` (with a `repeat` flag) and `keyup` events for E, with a target state that is known at each event, the number of `interact` events equals the number of non-repeating `keydown` events that happen while an unlocked target exists, and no `interact` is emitted when there is no target or the target is locked.

**Validates: Requirements 4.4, 4.5, 4.6, 4.7**

### Property 18: Bump map determinism

For any seed and size, `generateBumpBytes(seed, size)` called twice returns byte-identical arrays, and the array length equals `size * size`.

**Validates: Requirements 5.3, 5.5**

### Property 19: Nearest candles get the real lights

For any list of candle positions and spawn point, `selectCandleLights(candles, spawn, CONFIG.lighting.maxPointLights)` returns `min(n, max)` lit indices with no index in both lists, together covering every candle exactly once, and no emissive-only candle is closer to the spawn than a lit one.

**Validates: Requirements 6.4, 6.5**

### Property 20: Non-GLB bytes never replace a placeholder

For any byte array that does not start with the `glTF` magic (including an HTML page and an empty buffer), the GLB_Loader keeps the placeholder, logs exactly one warning naming the Prop_Name, and does not throw. The registry entries are unchanged.

**Validates: Requirements 12.7, 12.8**

### Property 21: Stalled frame never tunnels

For any box layout (including thin walls), any valid start position, any held-key state and yaw, and any raw frame delta `dtRaw` (including values far above `CONFIG.player.maxDelta`, such as 1 s or 60 s), applying `clampDelta`, then `computeMove`, then `resolveMove` leaves the player circle outside every box, and the displacement length is at most `CONFIG.player.walkSpeed * CONFIG.player.maxDelta`.

**Validates: Requirements 3.10, 3.19, 16.12**

## Error Handling

| Situation | Behaviour |
|---|---|
| WebGL unavailable | `Renderer` catches the throw, writes "WebGL is required" into the page, the engine does not start (1.7) |
| Context lost and restored | Loop pauses, then resumes on the current floor (1.8) |
| Unknown floor id | `goTo` returns `{ ok: false, error }`, current floor stays (2.8) |
| Floor throws in `mount` | Scope disposed, registry and rig cleared, previous floor remounted, error returned, current id stays the previous id. If the remount also fails, current id is `null` and both errors are reported (2.9) |
| `goTo` during a transition | Chained behind the running call (2.10) |
| `localStorage` throws or holds junk | In-memory value, default 1.0 (3.14, 3.15) |
| Frame stall (tab switch, breakpoint) | `dt` clamped to `maxDelta`, the sweep prevents tunnelling (3.10) |
| `.glb` missing, HTML 200, bad bytes, parse error | One warning with the Prop_Name, block kept (12.7, 12.8) |
| Floor disposed during a `.glb` request | Request aborted, late result disposed unattached (12.9) |
| Spawn inside a collider | Depenetration at mount, and the per-floor layout test fails the build before that |
| Invalid time passed to `getStopMotionTime` | Returns 0 (D1) |
| Reduced motion | Door opens in 0.1 s, monster pulse off (15.5) |

## Performance Notes

- Scratch objects for every per-frame calculation (14.8). The interaction ray cast tests only enabled interactables, not the whole scene.
- Shared geometry and materials per floor, `InstancedMesh` for repeats, shadows on hero props only and at most two shadow lights.
- HUD and debug overlay write to the DOM only when state changed (HUD) or at 4 Hz while visible (debug).
- GLB loading is lazy per floor, two at a time, and Draco decoders are only fetched when the first `.glb` arrives.

## Testing Strategy

### 9.1 Approach

Property-based testing applies to the pure modules (stop motion, movement, collision, sensitivity, flicker, light selection, HUD state, key edge detection, bump bytes, name generation, GLB byte check) and to the Scene_Manager's resource accounting. It does not apply to renderer setup, DOM overlays, camera feel or the 60 FPS budget. Those use example tests where logic exists and a manual check where it does not.

- **Library:** `vitest` with `fast-check` (already in `package.json`). No hand-written property runner.
- **Environment:** `node` (existing `vitest.config.ts`). Tests that need Three.js classes use geometry, material, texture and `Box3` objects, which do not need WebGL. Tests that need `localStorage` pass a fake `StorageLike`.
- **Runs:** `numRuns: 200` for each property test (the minimum is 100). The seed is printed on failure.
- **Tag:** each property test carries a comment `// Feature: engine-and-greybox, Property N: <title>`.
- **One property test per property.**
- **Config:** tests import `CONFIG` and compute bounds from it. No test contains a literal such as `3.0`, `0.3`, `1.6` or `85`. The one exception is Property 9's example test, which asserts the configured flicker range is within 0.8 to 1.2 because that range is a requirement, not a tuning choice.

### 9.2 Test files

| File | Covers |
|---|---|
| `src/engine/__tests__/stopMotion.pbt.test.ts` | Properties 1 to 4, `StopMotionClock` example |
| `src/engine/__tests__/collision.pbt.test.ts` | Properties 5 and 21, slide example (a diagonal move into a wall keeps the parallel component) |
| `src/engine/__tests__/movement.pbt.test.ts` | Properties 6 to 8 |
| `src/engine/__tests__/flicker.pbt.test.ts` | Properties 9, 10, 19, ambient and rim intensity examples |
| `src/engine/__tests__/sceneManager.pbt.test.ts` | Properties 11, 12, plus examples for unknown id, throwing mount, serialised calls, spawn placement, `completeGame()` emits `game-complete` and never calls `goTo` |
| `src/engine/__tests__/sensitivity.pbt.test.ts` | Properties 13, 14 |
| `src/engine/__tests__/hud.pbt.test.ts` | Properties 16, 17 |
| `src/engine/__tests__/clayMaterial.test.ts` | 100 calls give one bump map, roughness and metalness from config, default colour is bone, `disposeClayMaterials` keeps the bump map, Property 18 |
| `src/engine/__tests__/glbLoader.test.ts` | Property 20, plus swap keeps position and registrations, missing file, HTML 200, abort on dispose, concurrency 2, `castShadow` only for hero props, material replacement keeps `map` |
| `src/floors/__tests__/prologue.layout.test.ts`, `floor1.layout.test.ts`, `floor2.layout.test.ts`, `finale.layout.test.ts` | One file per floor: room size, spawn point, named prop list from requirements 7 to 10, spawn outside every collider, instanced groups present. The Finale file also asserts there is no Door and that `exorcism-lever` is an Interactable. |
| `src/floors/__tests__/layouts.test.ts` | Property 15 across the four layouts |
| `src/engine/__tests__/sourceRules.test.ts` | No `Math.random` in `src/engine/` and `src/floors/` outside lines commented as clay grain (15.1); no `any` in those folders; `tsc --noEmit` passes (16.10); prompts come from `strings.ts` (15.3) |
| `src/engine/__tests__/debugOverlay.test.ts` | `FpsAverager` over 30 frames, update throttle at 4 Hz, hidden means no work |

### 9.3 Leak test design

A `ResourceTracker` wraps `FloorScope` in tests. It counts creation and listens for the `dispose` event that Three.js fires on `BufferGeometry`, `Material` and `Texture`. A stub renderer reports `info.memory.geometries` and `info.memory.textures` as the live tracked counts. Stub floors allocate a random mix of geometries, materials and textures through the scope. Real `renderer.info.memory` only counts resources after upload, so the overlay's live numbers (13.5) are the manual cross-check.

### 9.4 Manual checks (recorded in `docs/PROGRESS.md`)

Pointer lock, crosshair hide and return on `Esc`, walking through all four floors, F3 overlay, draw calls and triangles per floor, a 10 second walk at 58 FPS or above on a mid-range laptop (14.5), resize, tab hide and resume, a `.glb` dropped into `public/assets/props/` replacing a block.

### 9.5 Where property testing is not used, and why

Renderer setup, resize, context loss, HUD DOM, the debug overlay layout, door animation and the monster pulse are side-effect or visual behaviour with no input space worth generating. They use example tests where there is logic (door state machine, `clampPixelRatio`, reduced-motion duration) and manual checks otherwise.

## Open Items for the Task List

1. The later Finale spec replaces the `exorcism-lever` `game-complete` stub with the real exorcism.
2. The `copy-draco` script is wired to `predev` and `prebuild`. The rules say to run npm scripts only, so the task that adds it should run `npm run` and not call the script directly.
