# Implementation Plan: UI Kit and Title

## Overview

The plan builds the UI from the bottom up, so `npm run typecheck` and `npm test` pass after every task. Order: config, strings, theme and asset helpers; settings and the screen state machine; the clay button; the clay smear; the subtitle bar; small engine seams; the data-mode monitor; the screens; the app, flow and `main.ts`; then source rules, docs and the manual checks.

Language: TypeScript (strict, no `any`) in `src/ui/`, with a few small edits in `src/engine/`. Tests use Vitest and fast-check in the `node` environment. No UI framework and no new dependency.

Rules that apply to every task:

- Every tuning value lives in `src/ui/config.ts` (`UI_CONFIG`) or, for engine values, `src/engine/config.ts` (`CONFIG`). Tests import them and assert behaviour computed from them. The allowed literals are the requirement values themselves: 0.8 s smear total, 12 FPS, the 1400 px breakpoint, the cursor hotspot 8 and 1, the farewell text and the button labels.
- Every visible sentence comes from `src/ui/strings.ts`. Existing engine strings (`UI.webglRequired`) are imported, not repeated.
- No `Math.random()` in `src/ui/`. The smear wobble uses `mulberry32` and `hash32` from `src/engine/prng.ts`.
- Reuse, do not copy: `SensitivityStore`, `StorageLike`, `HudView`, `Fader`, `getStopMotionTime`, `PALETTE`, `CONFIG`.
- Pure modules (`config`, `strings`, `theme`, `assets`, `settings`, `screenState`, `flow`, `button`, `smear`, `subtitles`, `dataMode`) import no DOM global at load. DOM wrappers (`clayButton`, `claySmear`, `subtitleBar`, `gameHost`, `app`, `screens/*`) take `document` as a parameter with a default, so they are not evaluated in `node` tests.
- Network calls only through `src/adapters/` (the data-mode probe).
- Each property test uses `numRuns: 200` and carries the comment `// Feature: ui-kit-and-title, Property N: <title>`.
- Run commands only through `npm` scripts (`npm run typecheck`, `npm test`, `npm run build`).

## Tasks

- [x] 1. Foundation: config, strings, theme and asset helpers
  - [x] 1.1 Create config, strings and theme
    - `src/ui/config.ts`: frozen `UI_CONFIG` (breakpoint, title zoom, button widths and hover scale, cursor hotspot, smear, subtitles, quit hold, badge probe) as in design section 3.1
    - `src/ui/strings.ts`: `TITLE`, `BUTTONS`, `LOADING`, `FAREWELL = 'The Doctor will wait.'`, `POSSESSED_PLACEHOLDER`, `SETTINGS`, `BADGE`, `ERRORS`
    - `src/ui/theme.ts`: `COLORS` (charcoal plus `PALETTE` colours), `FONTS` (system stacks for display, body and mono), `contrastRatio(a, b)`, and `applyTheme(root)` that writes CSS custom properties
    - _Requirements: 12.1, 12.2, 12.3, 12.4_

  - [x]* 1.2 Write contrast and config tests
    - File: `src/ui/__tests__/theme.test.ts`. Bone on charcoal contrast at least 7, amber on charcoal at least 4.5, the display font is not used for the badge or subtitle tokens, the smear config satisfies `2 * wobblePercent < delta * (100 + 2 * wobblePercent)` for the normal and reduced-motion halves
    - _Requirements: 10.8, 12.2, 9.4_

  - [x] 1.3 Implement asset paths, backdrop choice and the preload counter
    - `src/ui/assets.ts`: `ASSETS` with the file names from `public/assets/ASSETS.md`, `pickBackdrop(widthPx, name)`, `backdropSources(name)`, `cursorCss()` returning `url(/assets/ui/cursor-hand.png) 8 1, auto` from `UI_CONFIG.cursor`, `PreloadCounter`, `preloadAssets(urls, counter, loadImage?)` (never rejects, a failure settles the asset and logs one warning)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 4.6_

  - [x]* 1.4 Write property test for the backdrop choice
    - **Property 3: Backdrop choice follows the breakpoint**
    - File: `src/ui/__tests__/assets.test.ts`. Include a check that every path in `ASSETS` exists in `public/assets/` (the plate image is the only optional one) and the exact cursor CSS string
    - **Validates: Requirements 2.2, 4.6**

  - [x]* 1.5 Write property test for preload progress
    - **Property 11: Preload progress**
    - File: `src/ui/__tests__/assets.test.ts` (same file as task 1.4)
    - **Validates: Requirements 2.3, 2.4, 3.2, 3.4**

- [x] 2. Settings and screen state
  - [x] 2.1 Implement the settings store
    - `src/ui/settings.ts`: `parseBool`, `SettingsStore` (storage keys `frankenet.settings.subtitles` and `frankenet.settings.reduceFlashing`, default reduce flashing from `prefersReducedMotion`, try/catch around storage, accepts `null` storage, `subscribe`), `lightFlashMode`. `StorageLike` is imported from `src/engine/sensitivity.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.9, 11.10_

  - [x]* 2.2 Write property test for the boolean settings
    - **Property 6: Boolean settings**
    - File: `src/ui/__tests__/settings.pbt.test.ts`. Include fake storages whose `getItem` or `setItem` throws
    - **Validates: Requirements 11.1, 11.2, 11.3, 11.9**

  - [x] 2.3 Implement the screen state machine
    - `src/ui/screenState.ts`: `ScreenId`, `ScreenState`, `Action`, `initialState(opts?)`, `reduce` and `parseTourParam(search)` as in design section 3.4. A disallowed action returns the same object. `parseTourParam` uses `URLSearchParams`, returns true only for `tour=1`, never throws
    - _Requirements: 1.2, 1.4, 1.6, 1.7, 7.2, 7.3, 7.4, 7.7, 7.8_

  - [x]* 2.4 Write property test for the screen state machine
    - **Property 9: Screen state machine**
    - **Property 13: Tour URL parameter**
    - File: `src/ui/__tests__/screenState.pbt.test.ts`. Example tests: `?tour=1` gives `judgeTour` true, `?tour=0`, `?tour=true`, an empty string and a malformed query give false, other parameters around `tour=1` do not change the result, the flag can be toggled off after a `?tour=1` load, and START passes the flag on (with the fake ports of task 2.6)
    - **Validates: Requirements 1.2, 1.4, 1.6, 1.7, 7.2, 7.3, 7.5, 7.7, 7.8**

  - [x] 2.5 Implement the app flow with ports
    - `src/ui/flow.ts`: `Ports`, `AppFlow` with `boot`, `startExorcism`, `openPossessed`, `back`, `quit`, `dispatch`, `subscribe`. Each sequence sets `busy` and clears it in `finally`. `game.start` receives `judgeTour`
    - _Requirements: 1.3, 1.6, 6.1, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [x]* 2.6 Write the flow tests
    - **Property 12: START and QUIT flow order**
    - File: `src/ui/__tests__/flow.test.ts`. Recording fake ports; example tests for the exact farewell text, the failure path returning to the title with a notice, a throwing port clearing `busy`, and a second action while `busy` running nothing
    - **Validates: Requirements 1.6, 6.1, 6.3, 6.4, 6.5, 6.7**

- [x] 3. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [x] 4. Clay button
  - [x] 4.1 Implement the button state logic
    - `src/ui/button.ts`: `ButtonState`, `ButtonEvent`, `reduceButton`, `visualOf`, `buttonImage`. Only Enter and Space count as key presses. Key repeats are ignored
    - _Requirements: 5.2, 5.4, 5.5, 5.6, 5.7, 5.11_

  - [x]* 4.2 Write property tests for the button logic
    - **Property 4: Button visual follows the events**
    - **Property 5: Button image choice**
    - File: `src/ui/__tests__/button.pbt.test.ts`
    - **Validates: Requirements 5.2, 5.4, 5.5, 5.6, 5.7**

  - [x] 4.3 Implement the ClayButton component and its CSS
    - `src/ui/clayButton.ts`: native `<button>` with `aria-label`, the `<img alt="">` for the Image_Button, the Plate_Button (CSS plate, optional `btn-plate-blank.png`), `data-visual`, hover scale from `UI_CONFIG`, focus ring, disabled look and `aria-disabled`, image `error` fallback to the plate, empty `onHover` and `onPress` hooks, `destroy()`. Activation through the native `click`, guarded by `disabled`
    - `src/ui/style.css`: `.fn-btn`, `.fn-plate`, `.fn-ui` cursor rule built from `cursorCss()`, focus ring, reduced-motion rules
    - _Requirements: 5.1, 5.3, 5.7, 5.8, 5.9, 5.10, 2.5, 2.7, 4.6_

- [x] 5. Clay smear
  - [x] 5.1 Implement the smear geometry
    - `src/ui/smear.ts`: `smearFrame`, `smearPolygon`, `smearRimPolygon`, `coveredArea`, `toClipPath` as in design section 3.6. Uses `getStopMotionTime`, `mulberry32`, `hash32` and `UI_CONFIG.smear`
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6_

  - [x]* 5.2 Write property tests for the smear
    - **Property 1: Smear progress is stepped, monotonic and complete**
    - **Property 2: Smear polygon is valid, deterministic and covers correctly**
    - File: `src/ui/__tests__/smear.pbt.test.ts`. Include the `toClipPath` format and the reduced-motion half
    - **Validates: Requirements 9.2, 9.3, 9.4, 9.5**

  - [x] 5.3 Implement the ClaySmear DOM component
    - `src/ui/claySmear.ts`: `cover`, `reveal`, `run`, `dispose`, implements `Fader` (`fadeOut` is cover, `fadeIn` is reveal, the `seconds` argument is the half). Two layers (rim and clay), input blocking while running, a `requestAnimationFrame` loop only while a half runs, DOM writes only when the step changes, calls queued so two smears never overlap, reduced-motion half from `UI_CONFIG`
    - `src/ui/style.css`: `.fn-smear` (z-index 20), layer colours
    - _Requirements: 9.1, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 13.5_

- [x] 6. Subtitle bar
  - [x] 6.1 Implement subtitle pagination and the guard
    - `src/ui/subtitles.ts`: `paginate`, `pageSeconds`, `hasUnresolvedToken`, `SubtitleLine`, and the `SubtitleController` (settings check, token guard with one warning per distinct text, page timing through an injected `schedule`, cancel on a new `show`, `clear`) that talks to a `SubtitleSink`
    - _Requirements: 10.3, 10.4, 10.5, 10.6, 10.7_

  - [x]* 6.2 Write property tests for subtitles
    - **Property 7: Subtitle pagination keeps every character**
    - **Property 8: Unresolved tokens are never shown**
    - File: `src/ui/__tests__/subtitles.pbt.test.ts`. The controller is tested with a recording sink and a fake scheduler
    - **Validates: Requirements 10.3, 10.4, 10.6, 10.7**

  - [x] 6.3 Implement the SubtitleBar DOM sink and CSS
    - `src/ui/subtitleBar.ts`: `role="status"` and `aria-live="polite"`, speaker label "The Doctor", at least 20 px body font, `pointer-events: none`, bottom centre
    - `src/ui/style.css`: `.fn-subtitles`
    - _Requirements: 10.1, 10.2, 10.8, 10.9, 10.10_

- [x] 7. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test`. Ask the user if questions arise.

- [x] 8. Engine seams
  - [x] 8.1 Move the storage guard and add the optional engine options
    - `src/engine/storage.ts`: `safeLocalStorage()` moved out of `engine.ts`
    - `src/engine/engine.ts`: `EngineOptions.sensitivity?`, `fader?`, `onWebglUnavailable?`. Without them the engine behaves as before: its own `SensitivityStore`, the `DomFader`, the built-in WebGL message. Create the `DomFader` only when no fader is given
    - _Requirements: 13.1, 13.2, 13.7_

  - [x]* 8.2 Write tests for the engine options
    - File: `src/engine/__tests__/engineOptions.test.ts`. The options type-checks both with and without the new fields; `safeLocalStorage` returns `null` when `localStorage` is missing or throws (stubbed global); a given `Fader` is the one used by the `SceneManager` transition (use `SceneManager` directly with the same wiring rule, since `Engine` needs a canvas)
    - _Requirements: 13.1, 13.2, 13.5, 13.7_

- [x] 9. Data mode
  - [x] 9.1 Implement the data-mode monitor
    - `src/ui/dataMode.ts`: `toDataMode`, `BadgeState`, `DataModeMonitor` (sequence numbers so only the newest call sets the state, `start`, `stop` aborting the call and clearing the timer, `check`, `subscribe`), and `defaultProbe` that calls `getRpkiValidation(UI_CONFIG.badge.probe, { preferLive: true, timeoutMs, signal })` from `src/adapters/`
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.7, 8.8_

  - [x]* 9.2 Write property test for the data mode
    - **Property 10: Data mode mapping and latest result wins**
    - File: `src/ui/__tests__/dataMode.pbt.test.ts`. A fake probe with controllable resolution order, a fake interval, and a check that `stop()` ends calls
    - **Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.7, 8.8**

  - [x] 9.3 Implement the DataModeBadge component
    - `src/ui/screens/dataModeBadge.ts`: reusable component fed by `{ state, subscribe }`; icon glyph (inline SVG) plus text for `LIVE`, `CACHED`, `GHOST`, `CHECKING`, `NO DATA`; `title` and `aria-label` with the source, `capturedAt` in UTC and the note; body font
    - _Requirements: 8.1, 8.6, 8.9, 8.10, 12.7_

- [x] 10. Screens
  - [x] 10.1 Implement the loading screen
    - `src/ui/screens/loadingScreen.ts`: `loading-mansion` `<picture>` backdrop (solid charcoal on failure), status line in an `aria-live="polite"` region, `aria-busy`, a stepped CSS indicator (`steps(12)`, static under reduced motion), `setStatus`, `setProgress(settled, total)`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 2.6_

  - [x] 10.2 Implement the title screen
    - `src/ui/screens/titleScreen.ts`: `title-mansion` `<picture>` with the stepped 2% zoom (disabled under reduced motion), hidden `<h1>FRANKENET</h1>`, the three Image_Buttons in order with the widths from `UI_CONFIG`, the Judge_Tour_Toggle (`role="switch"`, ON/OFF text), the SETTINGS Plate_Button, the badge in the top right, a `role="alert"` notice line, focus on START EXORCISM when shown, `dispose()` removing nodes and listeners
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.8, 4.9, 4.10, 6.9, 7.1, 7.6, 14.3, 14.5_

  - [x] 10.3 Implement the placeholder, farewell and settings screens
    - `src/ui/screens/placeholderScreen.ts` (Doctor line plus BACK Plate_Button), `src/ui/screens/farewellScreen.ts` (black, `The Doctor will wait.`, `aria-live="assertive"`), `src/ui/screens/settingsPanel.ts` (modal dialog, subtitles and reduce-flashing switches with ON/OFF text, sensitivity range from `CONFIG.sensitivity` writing to the shared `SensitivityStore` and showing the value as text, CLOSE button, focus trap, Escape, focus return)
    - _Requirements: 6.4, 6.5, 6.8, 11.4, 11.5, 11.7, 11.8, 11.11_

  - [x] 10.4 Implement the game overlay
    - `src/ui/screens/gameOverlay.ts`: transparent layer with `pointer-events: none`, the SubtitleBar mount point and the in-game SETTINGS Plate_Button shown only while pointer lock is off (`engine.controller.onLockChange`)
    - _Requirements: 1.5, 11.6, 13.6_

- [x] 11. App, flow wiring and entry point
  - [x] 11.1 Implement the game host
    - `src/ui/gameHost.ts`: `GameHost` and `EngineGameHost` as in design section 3.10 (creates the `Engine` once with the shared `SensitivityStore` and the smear as `Fader`, `onWebglUnavailable` empty, returns `{ ok: false, reason }` for no renderer or a failed `goTo`, stores `judgeTour`)
    - _Requirements: 6.1, 6.2, 6.3, 6.6, 6.7, 11.4, 13.1, 13.5_

  - [x] 11.2 Implement the App and the entry point
    - `src/ui/app.ts`: creates the UI_Root, the `SettingsStore`, the one `SensitivityStore`, the `ClaySmear`, the `DataModeMonitor` and the `AppFlow` with real ports; builds the first state with `initialState({ judgeTour: parseTourParam(location.search) })`; applies the theme, the `fn-reduce-flashing` class and `lang`; starts the monitor when the title shows and stops it when it is left; opens and closes the settings panel from `ScreenState.settingsOpen`
    - `index.html`: add `<div id="ui-root"></div>`. `src/main.ts`: create the App with the canvas and call `boot()`
    - _Requirements: 1.1, 1.3, 1.8, 1.9, 4.9, 7.7, 11.9, 13.3, 13.4, 14.1, 14.2_

- [x] 12. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

- [x] 13. Rules, docs and manual checks
  - [x]* 13.1 Extend the source rule tests
    - File: `src/engine/__tests__/sourceRules.test.ts`. Scan `src/ui/` too: no `Math.random`, no `any`, every string of `src/ui/strings.ts` appears only there, and the pure modules import no DOM global at load (import each in `node`)
    - _Requirements: 13.8, 14.8, 15.4_

  - [x]* 13.2 Write the remaining example tests
    - Exact button labels (START EXORCISM, IS YOUR NETWORK POSSESSED?, QUIT), the three title strings contain no digits (no invented telemetry), the settings storage keys
    - _Requirements: 4.3, 12.4, 12.5, 15.2_

  - [x] 13.3 Record the notes in `docs/PROGRESS.md` and `public/assets/ASSETS.md`
    - `docs/PROGRESS.md`: a ui-kit-and-title section with what was built, decisions U1 to U12, the review outcome (including that a pause menu with Return to title comes in a later spec), and the manual check list (title at 1280 and 1920, hover and pressed images, Tab-only run, cursor hotspot on the fingertip, smear look, subtitles at 2 lines, settings focus trap, START into the Prologue then Esc then SETTINGS, QUIT message and return, reduced motion, badge with the network on and off, `?tour=1` opens with the toggle ON). Leave measured results blank
    - `public/assets/ASSETS.md`: add the list of fonts used (system stacks for now), a "Still needed" entry for the clay hourglass and the cracked disabled button, and the note that `btn-plate-blank.png` is picked up automatically when added
    - _Requirements: 12.3, 15.5_

- [x] 14. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test` and `npm run build`. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. The property tests are optional but cover Properties 1 to 13 from the design.
- Each task references the requirement clauses it satisfies.
- Property tests that share a file are placed in later waves than the task before them, so no two tasks write the same file at once.
- Manual checks (look of the title, smear feel, cursor hotspot, keyboard run) are in task 13.3 and are not automated.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1", "2.3", "4.1", "5.1", "6.1", "8.1"] },
    { "id": 2, "tasks": ["1.4", "2.2", "2.4", "2.5", "4.2", "4.3", "5.2", "5.3", "6.2", "6.3", "8.2", "9.1"] },
    { "id": 3, "tasks": ["1.5", "2.6", "9.2", "9.3"] },
    { "id": 4, "tasks": ["10.1", "10.2", "10.3", "10.4"] },
    { "id": 5, "tasks": ["11.1"] },
    { "id": 6, "tasks": ["11.2"] },
    { "id": 7, "tasks": ["13.1", "13.2", "13.3"] }
  ]
}
```
