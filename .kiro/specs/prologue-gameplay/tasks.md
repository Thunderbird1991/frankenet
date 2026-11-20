# Implementation Plan: Prologue Gameplay

## Overview

Language: TypeScript (strict), Vitest in the `node` environment, `fast-check` for property tests. The plan builds the pure core first (judge, placement, shuffle, strings, phase machine, crimp hold, view model, ports), then the controller and the Judge Tour, then the engine seam (door direction), the Three.js visuals and floor factory, the DOM board, and finally the wiring in `src/ui/app.ts`.

Only task 1.2 (the T568B judging test) is required. Every other test sub-task is marked `*` and is optional.

All new floor code lives in `src/floors/prologue/`, all new DOM code in `src/ui/prologue/`. The Prologue makes no network call and shows no telemetry, so no provenance badge, snapshot or adapter is involved.

## Tasks

- [x] 1. Judge and config
  - [x] 1.1 Create `config.ts` and `judge.ts`
    - `src/floors/prologue/config.ts`: frozen `PROLOGUE_CONFIG` (crimp hold 1.5 s, tour timings, flash, shuffle seed, sprite files)
    - `src/floors/prologue/judge.ts`: `StrandId`, frozen `T568B_PINS` (White/Orange, Orange, White/Green, Blue, White/Blue, Green, White/Brown, Brown), `T568B_PAIRS`, `judgeT568B` returning `{ ok, correct, wrongPins }` or `{ ok: false, error }`
    - Pure: no DOM, no clock, no randomness
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 9.4_

  - [x] 1.2 Write the T568B judging test (required)
    - `src/floors/prologue/__tests__/judge.test.ts`, runs in `node` through `npm test`
    - Assert the exact `T568B_PINS` table of requirement 6.1
    - **Property 1: T568B judge is exactly "slot n holds strand n"** (fast-check over permutations, plus the solved placement)
    - **Property 2: Swapping two pins of the T568B order flags exactly those two pins** (fast-check over pairs, plus at least one fixed swap example)
    - **Validates: Requirements 6.1, 6.2, 6.3, 12.1, 12.2**

  - [ ]* 1.3 Write property tests for judge errors and pin table
    - `src/floors/prologue/__tests__/judge.errors.test.ts`
    - **Property 3: Judge rejects incomplete or duplicated placements**
    - **Property 18: Pin names and pairs come from one table**
    - **Validates: Requirements 3.4, 6.1, 6.5, 6.7, 9.4**

- [x] 2. Placement and shuffle
  - [x] 2.1 Implement the placement model
    - `src/floors/prologue/placement.ts`: `PlacementState`, `initialState`, `positionOf`, `filledCount`, `isFull`, `place` (swap semantics), `returnToTray`
    - Immutable, returns the same object when nothing changes, invalid slot numbers are no-ops
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.7, 4.8, 4.9_

  - [ ]* 2.2 Write property test for the one-position invariant
    - `src/floors/prologue/__tests__/placement.invariant.test.ts`
    - **Property 5: Every strand is in exactly one position after any operation**
    - **Validates: Requirements 4.1, 4.5, 4.7, 4.8**

  - [ ]* 2.3 Write property test for swap semantics
    - `src/floors/prologue/__tests__/placement.swap.test.ts`
    - **Property 6: Placing into a filled slot swaps the strands**
    - **Validates: Requirements 4.1, 4.3, 4.4, 4.5**

  - [ ]* 2.4 Write property test for invalid drops (state part)
    - `src/floors/prologue/__tests__/placement.invalid.test.ts`
    - **Property 7: Invalid drops and invalid phases change nothing** (the `place` part with non-integer or out-of-range slots)
    - **Validates: Requirements 4.9**

  - [x] 2.5 Implement the seeded shuffle
    - `src/floors/prologue/shuffle.ts`: `shuffleStrands(seed)` with the engine `mulberry32` (`src/engine/prng.ts`), Fisher-Yates, rotate by one when the result equals [1..8]
    - Never `Math.random()`
    - _Requirements: 3.1, 3.2, 11.5_

  - [ ]* 2.6 Write property test for the shuffle
    - `src/floors/prologue/__tests__/shuffle.test.ts`
    - **Property 4: Shuffle is a seeded non-identity permutation**
    - **Validates: Requirements 3.1, 3.2**

- [x] 3. Strings, phase machine and crimp hold
  - [x] 3.1 Implement Doctor lines and formatting
    - `src/floors/prologue/strings.ts`: `DoctorLine`, `DOCTOR_LINES` (intro, board, fail1 with fallback, fail2, solved, doorOpen with the exact texts of the requirements), `PROLOGUE_TEXT`
    - `src/floors/prologue/format.ts`: `formatPinList` ("3, 4 and 6"), `fillTemplate` with the token guard (fallback when a token is missing, empty or not finite, and `null` when the line has no fallback, so the line is not shown)
    - _Requirements: 7.5, 7.6, 7.7, 9.1, 9.3, 9.4, 9.5, 9.6_

  - [ ]* 3.2 Write property test for pin list formatting and token guard
    - `src/floors/prologue/__tests__/format.test.ts`
    - **Property 14: Wrong-pin list formatting and token guard**
    - Also check that a line with no fallback gives `null`, and that the pin numbers of the `fail2` line match `T568B_PAIRS`
    - **Validates: Requirements 7.5, 7.6, 9.3, 9.4, 9.6**

  - [x] 3.3 Implement the phase machine
    - `src/floors/prologue/phase.ts`: `ProloguePhase`, the transition table of requirement 1.1, `canTransition`, `PhaseMachine.request` (returns false, never throws, changes nothing on a rejected request)
    - _Requirements: 1.1, 1.2_

  - [ ]* 3.4 Write property test for phase requests
    - `src/floors/prologue/__tests__/phase.test.ts`
    - **Property 8: Phase requests outside the table are rejected without effect**
    - **Validates: Requirements 1.1, 1.2**

  - [x] 3.5 Implement the crimp hold
    - `src/floors/prologue/crimpHold.ts`: `CrimpHold` with `press`, `release`, `cancel`, `step`, integer percent 0 to 100, `complete` returned once per press, timestamps from the injected clock only
    - _Requirements: 5.4, 5.5, 5.6, 5.7, 5.8_

  - [ ]* 3.6 Write property test for the crimp hold
    - `src/floors/prologue/__tests__/crimpHold.test.ts`
    - **Property 10: Crimp hold judges once, only after the full hold time**
    - **Validates: Requirements 5.4, 5.5, 5.6, 5.7, 5.8**

- [x] 4. Board view model and ports
  - [x] 4.1 Implement the board view model
    - `src/floors/prologue/boardViewModel.ts`: `StrandView`, `SlotView`, `BoardView`, pure `buildBoardView` (labels from `T568B_PINS`, sprite URLs from config, accessible names, `lever.visible` = full board, `wrong` and `flash` per phase, flash mode and reduced motion)
    - _Requirements: 3.3, 3.4, 3.6, 3.8, 4.2, 4.10, 5.1, 5.2, 7.3, 7.8, 7.9, 11.1_

  - [ ]* 4.2 Write property test for wrong-slot marking
    - `src/floors/prologue/__tests__/boardViewModel.wrong.test.ts`
    - **Property 15: Board view marks wrong slots without relying on colour**
    - **Validates: Requirements 7.3, 7.8, 7.9, 11.1**

  - [ ]* 4.3 Write property test for lever visibility (view part)
    - `src/floors/prologue/__tests__/boardViewModel.lever.test.ts`
    - **Property 9: The lever is shown if and only if all 8 slots are filled** (the `buildBoardView` part)
    - **Validates: Requirements 5.1, 5.2**

  - [x] 4.4 Define the ports and deps
    - `src/floors/prologue/deps.ts`: `FlashMode`, `PrologueDeps`, `PrologueUiPort`, `BoardHandlers`, `PrologueVisualsPort`
    - _Requirements: 1.4, 1.6_

- [x] 5. Judge Tour and controller
  - [x] 5.1 Implement the tour runner
    - `src/floors/prologue/tourScript.ts`: `TourActions` (`interactHeart`, `placeStrand`, `pressCrimp`, `goToFloor1`), `TourRunner` with `step` and `solvedAt`, schedule from `PROLOGUE_CONFIG.tour` (board at 2.0 s, strand k at 3.0 s + (k - 1) * 0.2 s, crimp 0.5 s after the 8th strand, Floor 1 request 1.6 s after the solve), each action once, injected clock only
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 5.2 Implement the controller
    - `src/floors/prologue/controller.ts`: `PrologueController` with `mount`, `tick`, `setInZone`, `interactHeart`, `closeBoard` (from `failed` goes through `board`), `select`, `clearSelection`, `placeStrand`, `returnToTray`, `pressCrimp`, `releaseCrimp`, `onDoorOpened`, `dispose`
    - `placeStrand` and `returnToTray` are allowed in `board`, `failed` and `crimping`. In `crimping`, a change cancels the hold and returns to `board` without judging. In `walking` and `solved` they return false and change nothing
    - A Doctor line whose `fillTemplate` result is `null` is not shown (subtitles or aria-live)
    - `completeCrimp` uses `judgeT568B` as the only verdict source: solved path (LED, HUD text, Doctor line, close board, resume input, unlock door) and failed path (mistake +1, wrong pins, strands kept, fail1 or fail2 line)
    - Tour wiring: `interactHeart` ignores `inZone` in the tour, no mistake in the tour, `goToFloor1` after the solve
    - No DOM, no Three.js import. A disposed controller ignores every call
    - _Requirements: 1.1, 1.2, 1.6, 1.7, 1.8, 2.1, 2.3, 2.4, 2.5, 2.6, 4.2, 4.6, 4.11, 4.12, 5.3, 5.6, 6.6, 7.1, 7.4, 7.5, 7.6, 7.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 9.2, 9.6, 10.4, 10.7_

  - [ ]* 5.3 Write property test for invalid phases (controller part)
    - `src/floors/prologue/__tests__/controller.phases.test.ts`
    - **Property 7: Invalid drops and invalid phases change nothing** (the `placeStrand` and `returnToTray` part in `walking` and `solved`)
    - **Validates: Requirements 8.7**

  - [ ]* 5.4 Write property test for crimp cancel when a strand is removed
    - `src/floors/prologue/__tests__/controller.cancel.test.ts`
    - **Property 9: The lever is shown if and only if all 8 slots are filled** (the controller part: removing or placing a strand while `crimping` cancels the hold, returns to `board`, judges nothing)
    - **Validates: Requirements 5.3**

  - [ ]* 5.5 Write property test for the crimp verdict
    - `src/floors/prologue/__tests__/controller.verdict.test.ts`
    - **Property 11: The verdict of a crimp is the judge's verdict, and a wrong crimp keeps the board**
    - **Validates: Requirements 6.6, 7.1, 7.4, 8.1**

  - [ ]* 5.6 Write property test for recovery after a failure
    - `src/floors/prologue/__tests__/controller.failed.test.ts`
    - **Property 12: Any placement change after a failure returns to the board and clears the flash**
    - **Validates: Requirements 4.12**

  - [ ]* 5.7 Write property test for close and reopen
    - `src/floors/prologue/__tests__/controller.reopen.test.ts`
    - **Property 13: Closing and reopening the board keeps the work**
    - **Validates: Requirements 2.5, 2.6, 3.7**

  - [ ]* 5.8 Write property test for a clean start
    - `src/floors/prologue/__tests__/controller.fresh.test.ts`
    - **Property 17: A new controller starts clean**
    - Two new controllers with the same seed use the same shuffle on their first board open
    - **Validates: Requirements 1.8**

  - [ ]* 5.9 Write property test for the Judge Tour
    - `src/floors/prologue/__tests__/tour.test.ts`
    - **Property 16: The Judge Tour places strand k at its scheduled time and ends solved with no mistakes**
    - Fake clock, tolerance 0 ms
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7**

- [x] 6. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Engine seam: door direction
  - [x] 7.1 Add the `direction` option to the door
    - `src/engine/door.ts`: `DoorOptions.direction?: 'up' | 'down'`, default `'down'` keeps the current behaviour, `'up'` moves the mesh by `+progress * drop`
    - `src/floors/shared/blocks.ts`: `BlockBuilder.door` accepts and forwards `opts.direction`
    - _Requirements: 8.4_

  - [ ]* 7.2 Write unit test for door direction
    - `src/engine/__tests__/door.direction.test.ts`
    - `'up'` moves up, `'down'` and the default keep the existing behaviour
    - _Requirements: 8.4_

- [x] 8. Floor visuals and factory
  - [x] 8.1 Add the heart LED and spark anchor to the layout
    - `src/floors/prologue/layout.ts`: LED and spark anchor props near `heart-machine`, keep the existing zones (`heart-machine-zone`, `crypt-door-zone`) and the spawn outside every zone
    - _Requirements: 7.2, 8.2_

  - [x] 8.2 Implement the Three.js visuals
    - `src/floors/prologue/visuals.ts`: `PrologueVisuals` implements `PrologueVisualsPort` (`playFailure`, `playSuccess`, `setLinkLed`, `unlockDoor`, `showDoorOpen`) and `update(clockTime)`
    - One shared LED material, one reused spark geometry and material, stepped heart twitch, at most 4 added draw calls, animation from the Stop_Motion_Clock, noise from `mulberry32`, everything created through `ctx.scope`
    - Reduced motion skips the spark and twitch and shows the open door and green LED with no animation. `pulse` flash mode changes at most once per second
    - Forward `door.isOpen` once to `controller.onDoorOpened()`
    - _Requirements: 7.2, 7.8, 7.9, 8.2, 8.4, 8.8, 11.3, 11.4, 11.5_

  - [x] 8.3 Implement `createPrologue(deps?)` and register it
    - `src/floors/prologue/index.ts`: `createPrologue(deps?)`, keep `createPrologueFloor` as an alias. Without deps it builds the greybox exactly as today. `BlockBuilder.door` gets `{ exit: true, zone: 'crypt-door-zone', direction: 'up' }`
    - With deps: create visuals and controller, subscribe to `interact` (name `heart-machine` calls `interactHeart`), keep the `heart-machine-zone` entry of `ctx.registry.zones`, call `controller.mount()`
    - `update()`: `controller.setInZone(heartZone?.inside ?? false)`, then `controller.tick(deps.now())`, then `visuals.update(...)`. The engine has no zone-leave event, so the zone state is read from the registry `inside` flag, not from `trigger-enter`
    - `dispose()`: `controller.dispose()`, remove the subscription, `scope.disposeAll()`
    - `src/floors/index.ts`: `FLOORS.prologue = createPrologue`
    - _Requirements: 1.3, 1.4, 1.7, 2.2, 2.3, 8.4, 8.6_

  - [ ]* 8.4 Write unit tests for the inert factory and the source scan
    - `src/floors/prologue/__tests__/floor.test.ts`
    - `createPrologue()` without deps mounts the greybox with no board, no strands and no network call
    - Dispose leaves no listener and no callback runs afterwards
    - Source scan: `src/floors/prologue/` and `src/ui/prologue/` contain no `Math.random`, `fetch`, `WebSocket` or adapter import
    - _Requirements: 1.3, 1.7, 11.5, 11.6_

- [x] 9. DOM overlay
  - [x] 9.1 Implement the board DOM
    - `src/ui/prologue/boardView.ts`: `role="dialog"` with `aria-modal="true"`, tray (`role="list"` of buttons), RJ45 connector with 8 numbered slot buttons, close button (Clay_Button style), crimp lever (`hidden` until `lever.visible`) with text and bar progress
    - Strand `<img>` with an `error` swap to a clay swatch that keeps the label. Pointer-event drag and drop with `document.elementFromPoint`, snap back on a drop outside every target
    - Click-to-place, keys 1 to 8, Escape clears a Selection first and then closes, Enter or Space on strands, slots and the lever, lever release on `pointerup`, `pointercancel`, `blur` and `keyup`
    - Tab trapped with `trapTab(e, container, doc)` from `src/ui/finale/focusTrap.ts` (verified present), called from the board's own keydown handler
    - Visible focus outline, accessible names from the view model, "selected" and "wrong" as text with icon
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.8, 4.1, 4.2, 4.3, 4.4, 4.6, 4.7, 4.9, 4.10, 5.1, 5.2, 5.4, 5.5, 7.3, 11.1, 11.2_

  - [x] 9.2 Implement the UI port and link HUD
    - `src/ui/prologue/linkHud.ts`: `LINK UP 1000BASE-T FULL DUPLEX` with an icon and text
    - `src/ui/prologue/prologueUi.ts`: `PrologueUi` implements `PrologueUiPort` (`openBoard`, `updateBoard`, `closeBoard`, `setLinkHud`, `announce` through one `role="status"` aria-live region, `dispose`). Elements are created lazily so one instance serves every mount
    - _Requirements: 1.7, 4.11, 8.2, 9.2_

  - [x] 9.3 Add the Prologue styles
    - `src/ui/style.css`: `fn-prologue-*` classes for the board, strands, slots, glow, selected outline, wrong icon, lever and HUD. Body font, visible focus, flash styles for `red` and `pulse`, none under reduced motion
    - _Requirements: 3.6, 7.3, 7.8, 7.9, 11.1, 11.2_

  - [ ]* 9.4 Write DOM tests for the board
    - `src/ui/prologue/__tests__/boardView.test.tsx` (jsdom for this file only)
    - 8 numbered slots, labels, sprite `error` swap, focus order, Escape order (clear Selection, then close), aria-live announcement, lever hidden until full
    - _Requirements: 3.3, 3.4, 3.5, 4.2, 4.6, 4.10, 4.11, 5.1, 5.2_

- [x] 10. Wiring
  - [x] 10.1 Implement the deps builder
    - `src/ui/prologueDeps.ts`: `PrologueDepsSources`, `buildPrologueDeps` with `now`, `seed` (config seed plus a run counter, no `Math.random()`), subtitles, `flashMode`, `reducedMotion`, `judgeTour`, `ui: new PrologueUi(...)`, engine ports (`suspendInput`, `resumeInput`, `goToFloor1` with the rejection swallowed)
    - _Requirements: 1.4, 1.8, 7.8, 7.9, 10.1_

  - [x] 10.2 Register the Prologue in the app
    - `src/ui/app.ts`: cached `prologueDeps()` next to `finaleDepsCache`, override `floors.prologue` with `createPrologue(this.prologueDeps())` unless `opts.floors?.prologue` is set
    - _Requirements: 1.5_

  - [ ]* 10.3 Write unit tests for the app registration
    - `src/ui/__tests__/app.prologue.test.ts`
    - The App registers `createPrologue(deps)` when no override is given and keeps an override when one is given
    - _Requirements: 1.5_

- [x] 11. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Only task 1.2 is required among the tests. All other test sub-tasks are marked `*` and may be skipped (requirement 12.3).
- Design change made while writing this plan: the engine emits `trigger-enter` with the payload `{ zone: string }` only on entry and has no leave event (`src/engine/events.ts`, `SceneManager.updateZones`). The floor therefore reads `inside` from the `heart-machine-zone` entry of `ctx.registry.zones` every frame (design decision P10 updated).
- `src/ui/finale/focusTrap.ts` exists and exports `trapTab(e, container, doc)` and `installTrap`, so the design assumption holds.
- The 60 FPS and 4 draw call budget (requirement 11.3) is checked by hand and by the `threejs-perf-auditor` review, not by an automated task.
- Out of scope: the Floor 1 prefetch, real sound, the intro cutscene, the Autopsy wiring of the mistake count, router config output.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "7.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.5", "3.1", "3.3", "3.5", "7.2", "8.1"] },
    { "id": 2, "tasks": ["1.3", "2.2", "2.3", "2.4", "2.6", "3.2", "3.4", "3.6", "4.1", "5.1"] },
    { "id": 3, "tasks": ["4.2", "4.3", "4.4"] },
    { "id": 4, "tasks": ["5.2", "8.2", "9.1"] },
    { "id": 5, "tasks": ["5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "8.3", "9.2", "9.3"] },
    { "id": 6, "tasks": ["8.4", "9.4", "10.1"] },
    { "id": 7, "tasks": ["10.2"] },
    { "id": 8, "tasks": ["10.3"] }
  ]
}
```
