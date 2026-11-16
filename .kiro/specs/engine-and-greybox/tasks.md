# Implementation Plan: Engine and Greybox

## Overview

The plan builds the engine from the bottom up so `npm run typecheck` and `npm test` pass after every task. Order: pure logic with property tests, renderer and scene manager, controller and HUD, clay material and lighting, one floor at a time, GLB loader, debug overlay, then performance and leak checks and `docs/PROGRESS.md` notes.

Language: TypeScript (strict, no `any`) in `src/engine/` and `src/floors/`. Tests use Vitest and fast-check in the `node` environment.

Rules that apply to every task:

- Every tuning value lives in `src/engine/config.ts`. Tests import `CONFIG` and assert behaviour and bounds computed from it, never exact decimals. The one exception is the flicker range example test (0.8 to 1.2), because that range is a requirement.
- No `Math.random()` in `src/engine/` or `src/floors/`. Randomness comes from `prng.ts`.
- No puzzle logic, no telemetry, no network calls except optional `.glb` fetches.
- Run commands only through `npm` scripts (`npm run typecheck`, `npm test`). Do not call `scripts/copy-draco.mjs` directly outside the npm script.
- Each property test uses `numRuns: 200` and carries the comment `// Feature: engine-and-greybox, Property N: <title>`.
- Interfaces for `rig` and `glb` on `FloorContext` are declared early (task 3.1) as minimal types. The scene manager uses no-op implementations until tasks 6.6 and 10.5 replace them, so nothing is orphaned and the build stays green.

## Tasks

- [ ] 1. Foundation: config, constants and pure logic
  - [ ] 1.1 Create config, palette, strings, prng, events and shared types
    - `src/engine/config.ts`: one frozen `CONFIG` object with every tuning value in design section 3.1 (player including `maxDelta = 0.05`, sensitivity, stopMotion including `epsilon`, flicker, lighting, renderer, glb, door, debug, perf, clay, hud)
    - `src/engine/palette.ts`: the seven Palette hex constants from the art-style steering, and `PALETTE.bone` as the source of `CONFIG.clay.defaultColor`
    - `src/engine/strings.ts`: `PROMPTS` and `UI` constants (including `UI.interactKeyLabel = 'E'`, `UI.clickToEnter`, `UI.webglRequired`)
    - `src/engine/prng.ts`: seeded `mulberry32` and `hash32`
    - `src/engine/events.ts`: typed emitter for `interact`, `trigger-enter`, `game-complete`
    - `src/floors/types.ts`: `Vec3`, `PropSpec`, `ZoneSpec`, `FloorLayout` (no Three.js import)
    - _Requirements: 5.6, 15.3, 3.11, 3.19, 3.20, 6.7_

  - [ ] 1.2 Implement `getStopMotionTime` and `StopMotionClock`
    - `src/engine/stopMotion.ts`: pure function returning `0` for `NaN`, negative, `Infinity` and `-Infinity` (decision D1), otherwise `Math.floor(now * fps + CONFIG.stopMotion.epsilon) / fps` with fps and epsilon from config (decision D6)
    - `StopMotionClock.tick(nowMs)` is the only place that receives wall time, supplied by the caller
    - _Requirements: 5.9, 5.10, 5.10a, 5.14, 5.15_

  - [ ]* 1.3 Write property test for stop-motion step bound
    - **Property 1: Stop-motion step bound**
    - File: `src/engine/__tests__/stopMotion.pbt.test.ts`. Assert the upper bound with a tolerance of `1e-9`, because the epsilon snap can raise the result above `nowSeconds` by at most `epsilon / fps`
    - **Validates: Requirements 5.10, 5.11**

  - [ ]* 1.4 Write property test for stop-motion idempotence
    - **Property 2: Stop-motion idempotence**
    - The epsilon snap from task 1.2 is what makes this hold for every float input
    - **Validates: Requirements 5.12**

  - [ ]* 1.5 Write property test for stop-motion monotonic
    - **Property 3: Stop-motion monotonic**
    - **Validates: Requirements 5.13**

  - [ ]* 1.6 Write property test for stop-motion invalid input
    - **Property 4: Stop-motion invalid input**
    - Covers `NaN`, negative values and both infinities, returns `0`, never throws. Add an example test for `StopMotionClock.tick`
    - **Validates: Requirements 5.9, 5.10**

  - [ ] 1.7 Implement movement and collision
    - `src/engine/movement.ts`: `KeyState`, `computeMove` (normalised, yaw rotated, scaled by dt), `clampDelta` (result in `[0, CONFIG.player.maxDelta]`, `NaN` and negative give 0), `clampPitch`
    - `src/engine/collision.ts`: `Aabb`, `Circle`, `resolveMove` with per-axis swept resolution, X then Z, and depenetration for a start inside a collider
    - Reuse scratch objects, no per-call allocations
    - _Requirements: 3.3, 3.4, 3.5, 3.7, 3.8, 3.9, 3.10, 3.19, 14.8_

  - [ ]* 1.8 Write property test for no tunnelling
    - **Property 5: No tunnelling**
    - File: `src/engine/__tests__/collision.pbt.test.ts`. Include boxes thinner than one frame step, move lengths up to `CONFIG.player.walkSpeed * CONFIG.player.maxDelta`, and a slide example (a diagonal move into a wall keeps the parallel component)
    - **Validates: Requirements 3.8, 3.9, 3.10**

  - [ ]* 1.9 Write property test for diagonal normalisation
    - **Property 6: Diagonal normalisation**
    - File: `src/engine/__tests__/movement.pbt.test.ts`
    - **Validates: Requirements 3.3, 3.4**

  - [ ]* 1.10 Write property test for frame-rate independence
    - **Property 7: Frame-rate independence**
    - Also asserts `clampDelta` stays within `[0, CONFIG.player.maxDelta]`
    - **Validates: Requirements 3.5, 3.10, 3.19**

  - [ ]* 1.11 Write property test for pitch clamp
    - **Property 8: Pitch clamp**
    - **Validates: Requirements 3.7**

  - [ ] 1.12 Implement sensitivity parsing and store
    - `src/engine/sensitivity.ts`: `parseSensitivity` (out of range or non-numeric returns the default), `StorageLike`, `SensitivityStore` (clamps in `set`, ignores `NaN`, try/catch around storage, accepts `null` storage)
    - Storage key and range come from config
    - _Requirements: 3.11, 3.12, 3.13, 3.14, 3.15_

  - [ ]* 1.13 Write property test for sensitivity parsing
    - **Property 13: Sensitivity parsing**
    - File: `src/engine/__tests__/sensitivity.pbt.test.ts`
    - **Validates: Requirements 3.11, 3.14**

  - [ ]* 1.14 Write property test for sensitivity persistence round trip
    - **Property 14: Sensitivity persistence round trip**
    - Includes fake storages whose `getItem` or `setItem` throws
    - **Validates: Requirements 3.12, 3.13, 3.15**

  - [ ] 1.15 Implement flicker and candle light selection
    - `src/engine/flicker.ts`: stateless `flickerFactor(tick, lightIndex)` from `hash32` and `mulberry32`, always inside `CONFIG.flicker.min` to `max` (0.8 to 1.2, decision D3)
    - `src/engine/lightSelection.ts`: `selectCandleLights(candles, spawn, max)` returning `lit` and `emissiveOnly` index lists
    - _Requirements: 6.4, 6.5, 6.6, 6.7_

  - [ ]* 1.16 Write property test for flicker range
    - **Property 9: Flicker range**
    - File: `src/engine/__tests__/flicker.pbt.test.ts`. Add one example test that the configured range sits within 0.8 to 1.2
    - **Validates: Requirements 6.6, 6.7**

  - [ ]* 1.17 Write property test for flicker stepping and determinism
    - **Property 10: Flicker steps at the stop-motion rate and is deterministic**
    - **Validates: Requirements 6.6, 6.7**

  - [ ]* 1.18 Write property test for nearest candles get real lights
    - **Property 19: Nearest candles get the real lights**
    - **Validates: Requirements 6.4, 6.5**

  - [ ] 1.19 Implement pure HUD state and E-key edge detector
    - `src/engine/hud.ts`: `computeHud(input)` where `crosshairVisible = locked`, `clickToEnterVisible = !locked`, `promptVisible = locked && target`; a locked target shows its locked prompt and no `E` label (decision D2: hide on pointer lock loss, return on regain, no stored state)
    - `EKey` edge detector: true only on the first non-repeat `keydown`
    - _Requirements: 3.17, 4.1, 4.2, 4.3, 4.6, 4.7, 4.8_

  - [ ]* 1.20 Write property test for HUD following pointer lock
    - **Property 16: HUD follows pointer lock**
    - File: `src/engine/__tests__/hud.pbt.test.ts`
    - **Validates: Requirements 3.17, 4.1, 4.2, 4.3, 4.7, 4.8**

  - [ ]* 1.21 Write property test for interact firing once per key press
    - **Property 17: Interact fires once per key press**
    - **Validates: Requirements 4.4, 4.5, 4.6, 4.7**

  - [ ]* 1.22 Write property test for stalled frame never tunnelling
    - **Property 21: Stalled frame never tunnels**
    - File: `src/engine/__tests__/collision.pbt.test.ts` (same file as task 1.8). Raw frame deltas include 1 s and 60 s. Apply `clampDelta`, `computeMove` and `resolveMove`, then assert the circle is outside every box (including thin walls) and the displacement is at most `CONFIG.player.walkSpeed * CONFIG.player.maxDelta`
    - **Validates: Requirements 3.19, 16.12**

- [ ] 2. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [ ] 3. Renderer and scene manager
  - [ ] 3.1 Implement FloorScope, Registry and the floor contract types
    - `src/engine/floorScope.ts`: `FloorScope` with tracked `geometry`, `material`, `texture`, `object`, `listener` and an idempotent `disposeAll()` in the order listeners, objects, geometries, materials, textures (never the shared bump map)
    - `src/engine/registry.ts`: `Collider`, `Interactable` (with `instanceId` and `enabled`), `TriggerZone`, `Registry` with `clear()` and `counts()`
    - `FloorContext` (including `completeGame(): void`) and `FloorModule` types, with minimal `RigLike` and `GlbLike` interfaces for later tasks
    - _Requirements: 2.3, 2.4, 2.11, 8.5_

  - [ ] 3.2 Implement the Renderer wrapper
    - `src/engine/renderer.ts`: `clampPixelRatio`, shadow maps on, resize handler that updates size, aspect and pixel ratio together, WebGL creation failure shows `UI.webglRequired` text without throwing, `webglcontextlost` and `webglcontextrestored` pause and resume
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 1.8_

  - [ ] 3.3 Implement SceneManager and floor order
    - `src/engine/sceneManager.ts`: `FLOOR_ORDER`, `GoToResult`, serialised `goTo` (promise chain), unknown id returns an error value, a throwing `mount` disposes partial work and keeps the previous floor id, spawn placement, `nextFloor`, `completeGame()` (emits `game-complete` through the events emitter and never calls `goTo`), `update`
    - Dispose order: floor, registry clear, rig dispose, GLB cancel. Use no-op `rig` and `glb` objects for now
    - Log mount duration in development builds when it exceeds `CONFIG.perf.slowMountMs`
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.8, 2.9, 2.10, 2.12, 11.1, 11.5, 14.7_

  - [ ]* 3.4 Write property test for leak-free scene manager
    - **Property 11: Leak-free scene manager**
    - File: `src/engine/__tests__/sceneManager.pbt.test.ts`. Use a `ResourceTracker` over `FloorScope` and stub floors that allocate geometries, materials, textures, objects and listeners; sequences of 20 or more `goTo` calls
    - **Validates: Requirements 2.1, 2.3, 2.4, 2.5, 2.6, 2.7**

  - [ ]* 3.5 Write property test for double dispose
    - **Property 12: Double dispose is harmless**
    - **Validates: Requirements 2.11**

  - [ ]* 3.6 Write example tests for scene manager behaviour
    - Unknown id keeps the current floor, throwing mount returns an error and leaves the previous id, overlapping `goTo` calls run in order, spawn placement, `completeGame()` emits `game-complete` and never calls `goTo`
    - File: `src/engine/__tests__/sceneManager.test.ts`
    - _Requirements: 2.8, 2.9, 2.10, 2.12, 11.5_

  - [ ] 3.7 Implement the engine loop and wire it into main
    - `src/engine/engine.ts`: single `requestAnimationFrame` loop in the order clock tick, controller, scene manager, interaction, render, debug; `dtRaw` clamped with `clampDelta` to `CONFIG.player.maxDelta`; `visibilitychange` pause and resume that resets the last timestamp
    - `src/main.ts`: start the engine with a stub floor so `npm run dev` shows a lit empty room
    - _Requirements: 1.5, 1.6, 3.19, 5.15, 5.17_

  - [ ]* 3.8 Write example tests for the renderer helpers
    - `clampPixelRatio` never exceeds the config maximum; the failure message path does not throw when the context factory throws
    - _Requirements: 1.1, 1.7_

- [ ] 4. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [ ] 5. Controller and HUD
  - [ ] 5.1 Implement the Controller
    - `src/engine/controller.ts`: wraps `PointerLockControls`, click to lock, WASD key state, mouse look scaled by `SensitivityStore.value` at event time, pitch clamp, fixed eye height, collisions through `resolveMove` against enabled colliders, `setEnabled(boolean)`, clear key state on lock loss, ignore input during transitions
    - Apply `clampDelta(dt)` (`CONFIG.player.maxDelta`) before `computeMove`, so a stalled frame moves the player by at most one clamped step
    - Read the stored sensitivity at construction; allocate scratch objects once
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8, 3.12, 3.13, 3.16, 3.18, 3.19, 11.6, 14.8_

  - [ ] 5.2 Implement InteractionSystem and HudView
    - `src/engine/interaction.ts`: one reused ray cast from screen centre limited to `CONFIG.player.interactRange` against enabled interactables only, `InstancedMesh` hits resolved by `instanceId`, `interact` event once per key press, locked targets emit nothing, console log of `interact` in development builds
    - `src/engine/hudView.ts` and styles: HTML crosshair, prompt and "Click to enter" elements, written only when the `computeHud` state changes, prompt font at or above `CONFIG.hud.minPromptPx`, system cursor hidden while locked, text label on every prompt
    - _Requirements: 3.17, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 15.4_

  - [ ] 5.3 Wire Controller, InteractionSystem and HudView into the engine
    - Update `src/engine/engine.ts` so the loop calls `controller.update(dt)` then `interaction.update()`; expose `setEnabled` through the engine
    - _Requirements: 1.5, 3.1, 4.1_

- [ ] 6. Clay material and lighting
  - [ ] 6.1 Implement bump map and clay material factory
    - `src/engine/bumpMap.ts`: pure `generateBumpBytes(seed, size)` (seeded value noise plus thumbprint ovals, length `size * size`)
    - `src/engine/clayMaterial.ts`: `createClayMaterial` with roughness and metalness from config, default colour bone, optional `color`, `map`, `emissive`; one lazily created shared `DataTexture` bump map; `WeakSet` tracking of created materials; `disposeClayMaterials` that never disposes the bump map; `disposeSharedBumpMap`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.8_

  - [ ]* 6.2 Write property test for bump map determinism
    - **Property 18: Bump map determinism**
    - File: `src/engine/__tests__/clayMaterial.test.ts`
    - **Validates: Requirements 5.3, 5.5**

  - [ ]* 6.3 Write example tests for the clay material factory
    - 100 calls give one bump map instance; roughness and metalness equal the config values; the default colour is bone; `disposeClayMaterials` leaves the bump map alive; `disposeSharedBumpMap` releases it
    - _Requirements: 5.1, 5.4, 5.7, 5.8_

  - [ ] 6.4 Implement the LightingRig
    - `src/engine/lightingRig.ts`: warm point lights in candle amber at the lit candle positions (at most `CONFIG.lighting.maxPointLights`), emissive-only meshes for the rest, one cold rim light dimmer than the combined candle intensity, hemisphere light at or below `CONFIG.lighting.ambientMax`, at most `CONFIG.lighting.maxShadowLights` shadow casters at `CONFIG.lighting.shadowMapSize`, stop-motion flicker through `flickerFactor`, `setMood('calm')`, `dispose()` that removes lights and shadow maps
    - _Requirements: 1.3, 1.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_

  - [ ]* 6.5 Write example tests for the LightingRig
    - Ambient intensity at or below the config cap, rim lighter than combined candle intensity, more than 8 candles gives 8 point lights and the rest emissive, shadow casters within the config limit, `dispose` removes every light
    - File: `src/engine/__tests__/lightingRig.test.ts`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.9, 1.4_

  - [ ] 6.6 Wire clay material and lighting rig into FloorContext
    - Replace the no-op `rig` in `SceneManager` and `engine.ts` with `LightingRig`; add `ctx.clay` that creates through `createClayMaterial` and tracks the material in the floor scope; call `disposeSharedBumpMap` on engine shutdown; update stub ctx helpers in existing tests
    - _Requirements: 2.5, 5.7, 5.8, 5.16, 6.9_

- [ ] 7. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [ ] 8. Greybox floors, one at a time
  - [ ] 8.1 Implement doors, shared block builders and the floor registry
    - `src/engine/door.ts`: `Door` state machine with `lock()`, `unlock()`, `isLocked()`, stepped opening animation using the Stop_Motion_Clock, duration from `CONFIG.door` (0.1 s under reduced motion), removes the blocking collider at the end; locked at start unless `?unlock=1`
    - Exit transition in `SceneManager`: fade out, `goTo(next)`, fade in over `CONFIG.door.fadeSeconds`, controller disabled throughout (exit doors only, the Finale has none); dev-only `unlockAllDoors()`
    - `src/floors/shared/`: block builder that creates a clay box, registers collider, interactable and placeholder reference (through `ctx.glb`), shared instanced helpers, room shell builder
    - `src/floors/index.ts`: floor registry map, starting with the stub floor
    - _Requirements: 11.2, 11.3, 11.4, 11.6, 11.7, 14.3, 14.4, 15.5_

  - [ ]* 8.2 Write unit tests for doors
    - Starts locked, `unlock` then `isLocked` is false, opening duration from config lies within 0.5 to 1.5 s, reduced motion gives the short duration, collider removed only at the end of the animation
    - File: `src/engine/__tests__/door.test.ts`
    - _Requirements: 11.2, 11.3, 15.5_

  - [ ] 8.3 Implement the Prologue floor (Cable Crypt)
    - `src/floors/prologue/layout.ts` and `index.ts`: room, four wall colliders, `heart-machine` (hero, interactable "Rewire the heart"), `heart-machine-zone`, `crypt-door` locked with "The door is sealed" and a blocking collider, 6 or more candles as one `InstancedMesh`, hanging cables as one `InstancedMesh`, spawn opposite the machine
    - Register in `src/floors/index.ts`. No puzzle UI, strand objects, crimp lever or T568B logic
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 15.2_

  - [ ]* 8.4 Write layout test for the Prologue
    - Room size, spawn, required names, door locked, spawn outside every expanded collider
    - File: `src/floors/__tests__/prologue.layout.test.ts`
    - _Requirements: 7.1 to 7.9, 16.8_

  - [ ] 8.5 Implement Floor 1 (Routing Labyrinth)
    - `src/floors/floor1/layout.ts` and `index.ts`: hall with 3 archways, corridors `corridor-a/b/c`, `route-sign-a/b/c`, one `lanternName` function and lanterns as an `InstancedMesh` registered as disabled interactables, `packet-ghost` (hero, floating), `target-door-a/b/c` unlocked exit doors to `floor2`, `target-zone-a/b/c` emitting `trigger-enter` only, wall colliders so each corridor is reachable only through its archway
    - Register in `src/floors/index.ts`. No traceroute handling, hop cards or scoring
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.12, 11.8_

  - [ ]* 8.6 Write layout test for Floor 1
    - Dimensions, 3 corridors, 24 lantern names, spawn outside colliders, `target-door-*` unlocked, no collider closes an archway
    - File: `src/floors/__tests__/floor1.layout.test.ts`
    - _Requirements: 8.1 to 8.10, 16.8_

  - [ ] 8.7 Implement Floor 2 (Seance Ward)
    - `src/floors/floor2/layout.ts` and `index.ts`: room, `ouija-table` (hero, collider), `planchette` (hero), `side-table`, three tarot interactables with the card names, three signal candles each with a point light and a flame mesh, `setFlameHeight(name, normalised)` that clamps to 0..1, `ouija-zone`, locked `finale-door` with "The way is sealed", spawn at the entrance
    - Register in `src/floors/index.ts`. Planchette idle sway reads the Stop_Motion_Clock. No IODA handling, verdict or card placement
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 5.16_

  - [ ]* 8.8 Write layout test for Floor 2
    - Dimensions, names, tarot prompt text, candle count, `setFlameHeight` clamps, door locked, spawn outside colliders
    - File: `src/floors/__tests__/floor2.layout.test.ts`
    - _Requirements: 9.1 to 9.10, 16.8_

  - [ ] 8.9 Implement the Finale floor (Operating Theater)
    - `src/floors/finale/layout.ts` and `index.ts`: room, `operating-table`, `monster` (hero), server racks and rack cables as two `InstancedMesh`, `crt-oscilloscope` (hero), `lectern` and `grimoire` ("Open the Grimoire"), `exorcism-lever` (hero, interactable "Pull the lever"), `lectern-zone`, `lever-zone`, chest pulse driven by the Stop_Motion_Clock and disabled under reduced motion, spawn at the entrance
    - The Finale has no exit Door. The `interact` handler for `exorcism-lever` calls `ctx.completeGame()` (stub, the later Finale spec replaces it with the real exorcism)
    - Register in `src/floors/index.ts`. No RIS Live, RPKI data, Grimoire overlay or lever logic beyond the `completeGame()` stub
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.8a, 10.9, 10.10, 10.11, 15.5_

  - [ ]* 8.10 Write layout test for the Finale
    - Dimensions, names, prompts, two instanced groups, spawn outside colliders, no Door, `exorcism-lever` is an Interactable
    - File: `src/floors/__tests__/finale.layout.test.ts`
    - _Requirements: 10.1 to 10.8, 10.8a, 10.10, 16.8_

  - [ ]* 8.12 Write tests for the exorcism-lever stub
    - Activating `exorcism-lever` (an `interact` event with that name) calls `ctx.completeGame()` once. With a real `SceneManager`, `completeGame()` emits `game-complete` and `goTo` is never called
    - File: `src/floors/__tests__/finale.lever.test.ts`
    - _Requirements: 10.8a, 11.5_

  - [ ]* 8.11 Write property test for Prop_Name uniqueness and format
    - **Property 15: Prop_Name uniqueness and format**
    - File: `src/floors/__tests__/layouts.test.ts`. Covers `lanternName` for all letters and hops, and all names across the four layouts. Also asserts no layout contains a numeric telemetry-looking string
    - **Validates: Requirements 8.4, 16.7, 15.2**

- [ ] 9. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [ ] 10. GLB loader and Draco decoder copy
  - [ ] 10.1 Add the Draco decoder copy script
    - `scripts/copy-draco.mjs`: copies the decoder files from `node_modules/three/examples/jsm/libs/draco/gltf/` to `public/draco/`, creates the folder, fails with a clear message if the source is missing
    - `package.json`: add `copy:draco`, and `predev` and `prebuild` entries that run it. Add `public/draco/` to `.gitignore`
    - _Requirements: 12.1, 12.15_

  - [ ] 10.2 Implement the GlbLoader
    - `src/engine/glbLoader.ts`: `isGlb` magic check, injected `fetch`, `makeParser` and `warn`, lazy `DRACOLoader` on the first request, queue limited to `CONFIG.glb.maxConcurrent`, only the mounted floor's props requested, one warning per failed prop (404, fetch error, HTML 200, parse error), `swap(propName, object3d)` fitting into the placeholder bounding box, non-clay materials replaced by clay materials keeping `map`, `castShadow` only for hero props, placeholder geometry disposed, registry entries kept, `cancelAll()` aborts and disposes late results
    - _Requirements: 12.1 to 12.14_

  - [ ]* 10.3 Write property test for non-GLB bytes
    - **Property 20: Non-GLB bytes never replace a placeholder**
    - File: `src/engine/__tests__/glbLoader.test.ts`
    - **Validates: Requirements 12.7, 12.8**

  - [ ]* 10.4 Write example tests for the GlbLoader
    - Swap keeps position, rotation and registrations; missing file and HTML 200 keep the block with one warning; abort on dispose never adds the model; concurrency never exceeds 2; `castShadow` only for hero props; replaced materials keep the base colour map; model resources disposed with the floor
    - _Requirements: 12.5, 12.6, 12.7, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14_

  - [ ] 10.5 Wire the GlbLoader into mount and dispose
    - Replace the no-op `glb` in `SceneManager`: start `loadFloor` after a floor mounts, `cancelAll` before dispose; floors' block builder registers placeholders; the Engine builds the loader with real `fetch` and a parser that creates `GLTFLoader` and `DRACOLoader` on first use with `CONFIG.glb.dracoPath`
    - With no `.glb` files present the greybox still shows with only the per-prop warnings
    - _Requirements: 12.2, 12.3, 12.4, 12.16_

- [ ] 11. Debug overlay
  - [ ] 11.1 Implement the DebugOverlay
    - `src/engine/debugOverlay.ts`: `FpsAverager` over `CONFIG.debug.fpsWindow` frames, `DebugOverlay` hidden at start, F3 toggle with `preventDefault` and no pointer lock change, `update` returns on its first line while hidden, text rewritten at most `CONFIG.debug.updateHz` times per second, shows FPS, draw calls, triangles, geometries, textures, floor id and registry counts, `LOW` marker below `CONFIG.debug.lowFps`, `pointer-events: none` on the text region, dev-only buttons for the four floors and `unlockAllDoors()` behind `import.meta.env.DEV`, no telemetry values or provenance badges
    - _Requirements: 13.1 to 13.12_

  - [ ]* 11.2 Write tests for the DebugOverlay logic
    - `FpsAverager` averages the last window of frames, throttle gives at most the configured updates per second, hidden state performs no formatting call, `LOW` marker appears below the threshold
    - File: `src/engine/__tests__/debugOverlay.test.ts`
    - _Requirements: 13.3, 13.4, 13.6, 13.7_

  - [ ] 11.3 Wire the DebugOverlay into the engine
    - Call `debug.update(dtRaw, now)` last in the loop, report floor id from `SceneManager`, feed `renderer.info` and `registry.counts()`, hook floor jump buttons to `goTo` and the unlock button to `unlockAllDoors()`
    - _Requirements: 2.2, 13.3, 13.5, 13.8, 13.9, 11.7_

- [ ] 12. Performance and leak checks, then docs
  - [ ]* 12.1 Write source rule tests
    - File: `src/engine/__tests__/sourceRules.test.ts`. No `Math.random` in `src/engine/` and `src/floors/` outside lines commented as clay grain; no `any`; prompts come from `strings.ts`; `npm run typecheck` equivalent (`tsc --noEmit`) passes under strict mode
    - _Requirements: 15.1, 15.3, 16.10_

  - [ ]* 12.2 Write leak test over the four real floors
    - Mount and dispose each real floor with a tracking `FloorScope` and a stub ctx, 20 or more `goTo` calls in a fixed order, then assert tracked geometry, material and texture counts equal a single fresh mount of the final floor and every created resource was disposed once, including GLB models swapped in through `swap`
    - File: `src/floors/__tests__/floors.leak.test.ts`
    - _Requirements: 2.3, 2.6, 2.7, 12.10, 16.6_

  - [ ]* 12.3 Write performance budget tests
    - File: `src/floors/__tests__/floors.budget.test.ts`. For each floor, count renderable draw units (non-instanced meshes plus instanced meshes) and assert they are at most `CONFIG.perf.maxDrawCalls`, Floor 1 at most 60; distinct textures per floor at most `CONFIG.perf.maxTexturesPerFloor`; triangle estimate at most `CONFIG.perf.maxTriangles`; only hero props have `castShadow`; instanced groups exist for candles, hanging cables, lanterns and racks
    - _Requirements: 1.3, 8.11, 14.1, 14.2, 14.3, 14.4, 14.6_

  - [ ] 12.4 Record notes in `docs/PROGRESS.md`
    - Add an engine-and-greybox section: what was built, decisions D1 to D4, the design differences listed in design section 1.2, and the manual check list (pointer lock, crosshair hides on `Esc` and returns, walk all four floors, F3 overlay, draw calls and triangles per floor, the 10 second walk at 58 FPS or above on a Mid_Range_Laptop, resize, tab hide and resume, dropping a `.glb` into `public/assets/props/`). Leave the measured results blank for the human to fill in
    - Note the open item: the later Finale spec replaces the `exorcism-lever` `game-complete` stub with the real exorcism
    - _Requirements: 14.5, 16.11_

- [ ] 13. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. The property tests are optional but cover Properties 1 to 21 from the design.
- Each task references the requirement clauses it satisfies.
- Property tests that share a file are placed in later waves than the task before them, so no two tasks write the same file at once.
- Per-floor layout tests use one file per floor, with cross-floor checks in `layouts.test.ts`. The design lists a single `layouts.test.ts`. This split keeps each floor task independently checkable.
- Manual checks (60 FPS, pointer lock feel, visual look) are documented in task 12.4 and are not automated.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.7", "1.12", "1.15", "1.19", "10.1"] },
    { "id": 2, "tasks": ["1.3", "1.8", "1.9", "1.13", "1.16", "1.20", "3.1", "6.1"] },
    { "id": 3, "tasks": ["1.4", "1.10", "1.14", "1.17", "1.22", "1.21", "3.2", "3.3", "6.2", "6.4", "10.2", "11.1"] },
    { "id": 4, "tasks": ["1.5", "1.11", "1.18", "3.4", "3.7", "3.8", "5.1", "5.2", "6.3", "6.5", "10.3", "11.2"] },
    { "id": 5, "tasks": ["1.6", "3.5", "5.3", "10.4"] },
    { "id": 6, "tasks": ["6.6"] },
    { "id": 7, "tasks": ["3.6", "8.1"] },
    { "id": 8, "tasks": ["8.2", "8.3"] },
    { "id": 9, "tasks": ["8.4", "8.5"] },
    { "id": 10, "tasks": ["8.6", "8.7"] },
    { "id": 11, "tasks": ["8.8", "8.9"] },
    { "id": 12, "tasks": ["8.10", "8.11", "8.12", "10.5"] },
    { "id": 13, "tasks": ["11.3", "12.1", "12.2", "12.3"] },
    { "id": 14, "tasks": ["12.4"] }
  ]
}
```
