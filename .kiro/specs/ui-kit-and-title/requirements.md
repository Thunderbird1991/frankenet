# Requirements Document

## Introduction

This spec builds the first screens of FRANKENET and the reusable UI kit that every later screen uses. It covers the app shell and screen flow, the loading screen, the title screen (mansion backdrop, three clay buttons, hand cursor, data-mode badge, 90 Second Judge Tour toggle), the button actions, a clay button component, the 12 FPS clay-smear transition, a subtitle bar for The Doctor, and the accessibility settings from section 11 of `docs/STORYBOARD_AND_GAME_SCRIPT.md` (subtitles, reduce flashing, mouse sensitivity).

Everything is plain TypeScript and DOM/CSS laid over the Three.js canvas. No UI framework is added. The existing engine is reused, not copied: `Engine` and `HudView` from `src/engine/`, `SensitivityStore` and `StorageLike` from `src/engine/sensitivity.ts`, the `Fader` interface used by the `SceneManager`, `getStopMotionTime`, the seeded `mulberry32` and `hash32`, `PALETTE` and `CONFIG`.

Out of scope: the intro cutscene, the Journal, the in-game HUD frame (floor name, heart health), sound, the real "Is your network possessed?" mode, and any puzzle. The START EXORCISM button goes straight into the Prologue floor. The intro cutscene spec later inserts itself between the button and the Prologue through one seam (Requirement 6.6).

Assets come from `public/assets/` as described in `public/assets/ASSETS.md`. Three assets named in the storyboard do not exist yet: the blank clay plate (`btn-plate-blank.png`), a clay hourglass for the loading screen, and a cracked disabled-button look. This spec specifies CSS fallbacks for them so the screens work today and pick up the real art when it is added.

## Glossary

- **App**: the code in `src/ui/` that owns the UI root, the screens and the screen flow.
- **UI_Root**: the single `div` that holds every screen, laid over the canvas. Created by the App.
- **Screen**: one full-viewport view in the UI_Root: `boot` (loading), `title`, `loading-game`, `possessed-placeholder` or `farewell`. The `game` state has no Screen: the UI_Root is transparent and lets clicks reach the canvas.
- **Screen_State**: the pure state of the App: current screen, whether the settings panel is open, whether the Judge Tour is on, whether a transition is running.
- **Clay_Button**: the reusable button component of this spec.
- **Image_Button**: a Clay_Button drawn from the three PNGs of one of the title buttons (idle, hover, pressed).
- **Plate_Button**: a Clay_Button drawn as a clay plate with a text label, for buttons the code labels itself.
- **Clay_Smear**: the full-screen stop-motion wipe between screens.
- **Smear_Step**: one frame of the Clay_Smear. Frames advance in steps of 1/12 second.
- **Subtitle_Bar**: the DOM element at the bottom centre that shows The Doctor's lines.
- **Subtitle_Page**: part of a subtitle line that fits in at most 2 lines.
- **Settings_Panel**: the dialog that holds the accessibility settings.
- **Data_Mode**: the mode shown by the badge: `LIVE`, `CACHED` or `GHOST`, mapped from the data-layer provenance badge (`LIVE_STREAM`, `CACHED_SNAPSHOT`, `HISTORICAL_GHOST`).
- **Data_Mode_Badge**: the small corner badge that shows the Data_Mode.
- **Data_Mode_Monitor**: the component that finds the Data_Mode by making one real, cheap adapter call.
- **Judge_Tour_Toggle**: the title-screen switch labelled "90 SECOND JUDGE TOUR".
- **Backdrop**: the full-screen image behind a Screen (`title-mansion` or `loading-mansion`).
- **Game_Host**: the object that creates the `Engine` and starts the Prologue. Replaceable in tests.
- **Palette**: the seven colours in the art-style steering. Charcoal is a UI neutral and is not part of the Palette.
- **Mid_Range_Laptop**: as defined in the engine-and-greybox spec.

## Requirements

### Requirement 1: App shell and screen flow

**User Story:** As a player, I want the game to open on a loading screen, then the title, and to move between screens without broken states, so that the first minute feels finished.

#### Acceptance Criteria

1. THE App SHALL create one UI_Root as a fixed, full-viewport element above the canvas and above the engine HUD, and SHALL put every Screen inside it.
2. THE App SHALL hold its flow in a pure Screen_State with these screens: `boot`, `title`, `loading-game`, `game`, `possessed-placeholder`, `farewell`.
3. WHEN the page loads, THE App SHALL show the `boot` Screen first, and SHALL move to `title` when the boot assets have settled (loaded or failed).
4. THE App SHALL show exactly one Screen at a time, or none while the state is `game`.
5. WHILE the state is `game`, THE UI_Root SHALL not capture pointer events outside its own interactive widgets, so that a click on the canvas reaches the Engine and starts pointer lock.
6. WHILE a screen transition is running, THE App SHALL ignore button activations and Judge_Tour_Toggle changes.
7. IF an action is not allowed in the current state, THEN THE App SHALL leave the Screen_State unchanged and SHALL not throw.
8. THE App SHALL not create the `Engine` until the player starts the game, so that the title screen costs no GPU work.
9. THE App SHALL load without any framework: only TypeScript modules, DOM APIs and one CSS file.

### Requirement 2: Asset loading and fallbacks

**User Story:** As a player on a slow connection, I want the screens to appear even if an image is late or missing, so that the game always runs.

#### Acceptance Criteria

1. THE App SHALL name every asset path in one module, `src/ui/assets.ts`, taken from `public/assets/ASSETS.md`: the three button sets, `cursor-hand.png`, `title-mansion` and `loading-mansion` backdrops.
2. THE App SHALL choose the 1280-pixel backdrop file when the viewport width is below 1400 CSS pixels and the 1920-pixel file otherwise, using the `<picture>` element or an equivalent, so that the browser downloads one file.
3. THE App SHALL preload the boot assets (the loading backdrop first, then the title backdrop, the nine button PNGs and the cursor) and SHALL report progress as the number of settled assets over the total.
4. WHEN an asset fails to load, THE App SHALL count it as settled, SHALL log one console warning naming the asset, and SHALL continue.
5. IF a button PNG fails to load, THEN THE Clay_Button SHALL fall back to a Plate_Button with the same text label, so that the action stays reachable.
6. IF a backdrop fails to load, THEN THE Screen SHALL show a solid charcoal background and keep all its controls.
7. WHERE `public/assets/ui/btn-plate-blank.png` exists, THE Plate_Button SHALL use it as its plate image, and WHERE it does not, THE Plate_Button SHALL draw the plate with CSS.
8. THE App SHALL make no network request for assets other than the files listed in Requirement 2.1 and the optional plate image.

### Requirement 3: Loading screen

**User Story:** As a player, I want a loading screen that matches the game, so that waiting feels like part of the story.

#### Acceptance Criteria

1. THE `boot` Screen and THE `loading-game` Screen SHALL both show the `loading-mansion` Backdrop.
2. THE loading Screen SHALL show a status line of text. WHILE the `boot` Screen preloads assets, the status line SHALL include the count of settled assets and the total.
3. THE loading Screen SHALL show an activity indicator that moves in steps of 1/12 second (stop motion), drawn with CSS when no clay hourglass image exists.
4. THE loading Screen SHALL not use an invented progress value: its numbers SHALL be the real counts of Requirement 2.3, and WHILE the Engine starts it SHALL show no percentage.
5. THE loading Screen SHALL not stay on screen longer than the work it waits for: THE App SHALL add no artificial delay.
6. THE loading Screen SHALL set `aria-busy` to true and SHALL announce its status line through an `aria-live="polite"` region.
7. WHEN `prefers-reduced-motion: reduce` is set, THE activity indicator SHALL be static and the status text SHALL carry the state.

### Requirement 4: Title screen

**User Story:** As a player, I want a title screen with the mansion, three clay buttons and a hand cursor, so that I know what to do in two seconds.

#### Acceptance Criteria

1. THE `title` Screen SHALL show the `title-mansion` Backdrop, covering the viewport without distortion, with a slow zoom from scale 1.00 to scale 1.02 over `UI_CONFIG.titleZoom.seconds`, advanced in steps of 1/12 second.
2. WHEN `prefers-reduced-motion: reduce` is set, THE title Backdrop SHALL not zoom.
3. THE `title` Screen SHALL show three Image_Buttons in this order from top to bottom: START EXORCISM, IS YOUR NETWORK POSSESSED?, QUIT.
4. THE `title` Screen SHALL scale each button down with CSS while keeping its aspect ratio, with START EXORCISM at a maximum width of 420 CSS pixels.
5. THE `title` Screen SHALL show the Judge_Tour_Toggle, the Data_Mode_Badge and a SETTINGS button (Requirement 11.6).
6. WHILE a Screen or the Settings_Panel is shown, THE App SHALL use `cursor-hand.png` as the cursor with the hotspot at x 8, y 1 (CSS: `url(/assets/ui/cursor-hand.png) 8 1, auto`).
7. WHILE the player is in first-person walking with pointer lock active, THE App SHALL not show the hand cursor, because the engine HUD hides the system cursor and shows the crosshair.
8. THE `title` Screen SHALL put keyboard focus on START EXORCISM when it is shown and SHALL keep a logical Tab order: START EXORCISM, IS YOUR NETWORK POSSESSED?, QUIT, Judge_Tour_Toggle, SETTINGS.
9. THE `title` Screen SHALL set the document language and a page title of "FRANKENET".
10. THE `title` Screen SHALL contain the game name "FRANKENET" as real text in a heading element, even when the Backdrop image also shows a sign, so that screen readers announce it. The heading MAY be visually hidden.

### Requirement 5: Clay button component

**User Story:** As a developer, I want one reusable button with the three clay states and proper keyboard behaviour, so that every later screen has consistent buttons.

#### Acceptance Criteria

1. THE Clay_Button SHALL be a real `<button>` element with an accessible name equal to its text label, so that PNG buttons that carry their label inside the image are still announced.
2. THE Image_Button SHALL show the idle PNG by default, the hover PNG while the pointer is over it, and the pressed PNG while it is pressed. The pressed PNG already carries the 5% squash, so THE Clay_Button SHALL not squash it again.
3. WHILE the hover PNG is shown, THE Clay_Button SHALL grow to 104% of its size.
4. WHEN the button receives keyboard focus through the keyboard, THE Clay_Button SHALL show the hover PNG and a visible focus ring in candle amber, so that focus is never communicated by colour alone.
5. WHEN the player presses Enter, or presses and releases Space, THE Clay_Button SHALL show the pressed PNG while the key is down and SHALL activate once.
6. WHEN the pointer is pressed on the button and released on it, THE Clay_Button SHALL activate once. A press that is released outside the button SHALL not activate it.
7. WHILE a Clay_Button is disabled, THE Clay_Button SHALL set `aria-disabled="true"`, SHALL be desaturated, SHALL show a text suffix in its accessible description stating that it is unavailable, and SHALL not activate.
8. THE Plate_Button SHALL draw a clay plate with the label in the display font, with the same idle, hover, pressed, focus and disabled behaviour as the Image_Button, using CSS only.
9. THE Clay_Button SHALL expose `onHover` and `onPress` hooks that do nothing now, so that the sound spec can attach the clay squish and thud later without changing the component.
10. THE Clay_Button SHALL be removable: `destroy()` SHALL remove its DOM node and every listener it added.
11. THE Clay_Button state logic SHALL be a pure function of pointer and keyboard events, so that it can be tested without a DOM.

### Requirement 6: Title button actions

**User Story:** As a player, I want each title button to do what it says, so that the menu works from the first click.

#### Acceptance Criteria

1. WHEN the player activates START EXORCISM, THE App SHALL run the Clay_Smear cover, show the `loading-game` Screen, create the `Engine` through the Game_Host, mount the `prologue` floor, run the Clay_Smear reveal, and set the state to `game`.
2. WHILE the state is `game`, THE Engine's own HUD SHALL show "Click to enter" until the player clicks the canvas, because pointer lock needs a click after the transition.
3. IF the Game_Host cannot start (for example WebGL is not available), THEN THE App SHALL return to the `title` Screen and show a short text notice with the reason, and SHALL not leave the player on the loading Screen.
4. WHEN the player activates IS YOUR NETWORK POSSESSED?, THE App SHALL run the Clay_Smear to the `possessed-placeholder` Screen, which shows a line of Doctor text saying the Inspection Vault is not ready yet and a Plate_Button labelled BACK that returns to the `title` Screen through the Clay_Smear.
5. WHEN the player activates QUIT, THE App SHALL run the Clay_Smear to the `farewell` Screen, which shows the text "The Doctor will wait." on black for `UI_CONFIG.quit.holdSeconds`, and SHALL then return to the `title` Screen through the Clay_Smear. QUIT SHALL not close the browser tab.
6. THE App SHALL start the game through one replaceable function, `startGame`, so that the intro cutscene spec can run its 20 second cutscene before the Prologue without changing the title screen.
7. WHEN the Judge_Tour_Toggle is on and the player activates START EXORCISM, THE App SHALL start the game exactly as when it is off, and SHALL make the Judge Tour state available to the Game_Host (UI only for now).
8. THE `farewell` Screen SHALL announce its text through an `aria-live` region.
9. THE App SHALL show a hand cursor and a visible focus state on every button of these screens.

### Requirement 7: 90 Second Judge Tour toggle

**User Story:** As a judge, I want a visible switch for the 90 second tour on the title screen, so that I can ask for the short path in one click.

#### Acceptance Criteria

1. THE Judge_Tour_Toggle SHALL be a `<button role="switch">` with `aria-checked`, labelled "90 SECOND JUDGE TOUR", with the words ON or OFF shown as text next to the label, so that state is not shown by colour alone.
2. THE Judge_Tour_Toggle SHALL start OFF on every page load, except when the URL query contains `tour=1` (Requirement 7.7). THE App SHALL not save the Judge Tour state in `localStorage`.
3. WHEN the player activates the Judge_Tour_Toggle, THE App SHALL flip the `judgeTour` flag in the Screen_State and SHALL update `aria-checked` and the ON/OFF text.
4. THE Screen_State SHALL expose `judgeTour` to the rest of the game, so that the Judge Tour spec can read it.
5. THE Judge_Tour_Toggle SHALL change no gameplay in this spec.
6. THE Judge_Tour_Toggle SHALL work with the keyboard (Tab, Space, Enter) and SHALL show the same focus ring as a Clay_Button.
7. WHEN the page loads with the URL query parameter `tour=1`, THE App SHALL start with the Judge Tour state ON, so that the Judge_Tour_Toggle shows ON from the first paint and `judgeTour` is true in the Screen_State. Any other value of `tour`, a missing parameter or a malformed query SHALL leave the state OFF, and reading the parameter SHALL never throw.
8. THE `tour=1` parameter SHALL work in every build, not only in development builds, and SHALL be read once at load. THE player SHALL still be able to switch the Judge_Tour_Toggle off and on afterwards, and the App SHALL not rewrite the URL.

### Requirement 8: Data-mode badge

**User Story:** As a network engineer, I want to see which data mode the game is in, so that I know whether the numbers are live, cached or historical.

#### Acceptance Criteria

1. THE Data_Mode_Badge SHALL be a small element in the top right corner of the `title` Screen, showing one of the texts `LIVE`, `CACHED` or `GHOST`, each with an icon glyph, so that the mode is never shown by colour alone.
2. THE Data_Mode_Monitor SHALL find the mode by one real call through `src/adapters/` (the RIPEstat RPKI validation of `UI_CONFIG.badge.probe`), made with `preferLive: true` and `UI_CONFIG.badge.timeoutMs`, and SHALL map the returned provenance badge as follows: `LIVE_STREAM` to `LIVE`, `CACHED_SNAPSHOT` to `CACHED`, `HISTORICAL_GHOST` to `GHOST`.
3. THE Data_Mode_Monitor SHALL never show `LIVE` unless the call returned a result with the provenance badge `LIVE_STREAM`.
4. WHILE the first call is running, THE Data_Mode_Badge SHALL show the text `CHECKING` and SHALL not show any of the three modes.
5. IF the call fails with no usable result, THEN THE Data_Mode_Badge SHALL show the text `NO DATA` and SHALL not show any of the three modes.
6. THE Data_Mode_Badge SHALL carry the provenance of its result in its accessible description and tooltip: the source and the `capturedAt` time in UTC, and the plain-text note when the result has one.
7. THE Data_Mode_Monitor SHALL repeat the call every `UI_CONFIG.badge.recheckSeconds` while the `title` Screen is shown, and once more each time the title is shown again, and SHALL ignore a result that arrives after a newer call has started.
8. THE Data_Mode_Monitor SHALL make no call and SHALL show nothing while the Screen is not the title.
9. THE Data_Mode_Badge SHALL use the body font, never the horror display font.
10. THE Data_Mode_Badge SHALL be a reusable component that later specs can mount in the in-game HUD, fed by their own data source.

### Requirement 9: Clay-smear transition

**User Story:** As a player, I want screens to change with a stop-motion clay wipe, so that nothing in the game feels like a plain web page.

#### Acceptance Criteria

1. THE Clay_Smear SHALL last `UI_CONFIG.smear.seconds` (0.8 seconds) in total: a cover half of 0.4 seconds, then the screen swap, then a reveal half of 0.4 seconds.
2. THE Clay_Smear SHALL advance in Smear_Steps of 1/12 second, using `getStopMotionTime`, so that its frames match the 12 FPS stop-motion clock.
3. THE Clay_Smear progress of each half SHALL be 0 at the start, SHALL never decrease, and SHALL be 1 at the end of the half.
4. THE Clay_Smear SHALL draw a wavy clay edge sweeping across the screen. The edge SHALL change shape on every Smear_Step, with its wobble taken from the seeded `mulberry32` and `hash32`, never from `Math.random()`.
5. THE covered area at the end of the cover half SHALL be the whole viewport, and at the start of it SHALL be empty, so that no gap shows when the screen swaps.
6. THE Clay_Smear SHALL cover the screen with the charcoal clay colour and a candle amber rim along the edge.
7. THE Clay_Smear SHALL never be a plain opacity fade.
8. THE Clay_Smear SHALL implement the `Fader` interface of the engine (`fadeOut` is the cover half, `fadeIn` is the reveal half), so that the SceneManager's floor-to-floor transition uses the same wipe.
9. WHILE a Clay_Smear runs, THE Clay_Smear SHALL block pointer and keyboard input to the screens below it.
10. THE Clay_Smear SHALL update the DOM only when the Smear_Step changes (at most 12 times a second) and SHALL run no animation loop when idle.
11. WHEN `prefers-reduced-motion: reduce` is set, THE Clay_Smear SHALL shorten each half to `UI_CONFIG.smear.reducedMotionHalfSeconds` and SHALL keep the stepped look.
12. THE Clay_Smear SHALL contain no flashing: its brightness SHALL not change by more than the colour difference between charcoal and the amber rim, and it SHALL not flash more than 3 times in any second.

### Requirement 10: Subtitle bar

**User Story:** As a player who cannot hear or does not want sound, I want every line of The Doctor as readable text, so that I never miss the explanation.

#### Acceptance Criteria

1. THE Subtitle_Bar SHALL sit at the bottom centre of the screen, over the canvas and under the transition layer, and SHALL show at most 2 lines of text at a time.
2. THE Subtitle_Bar SHALL show the speaker name "The Doctor" before the text.
3. WHEN a line is longer than 2 lines, THE Subtitle_Bar SHALL split it into Subtitle_Pages and show them one after another. Every page SHALL have at most 2 lines and at most `UI_CONFIG.subtitles.maxCharsPerLine` characters per line, and the pages joined SHALL contain all the characters of the original line and no others.
4. THE Subtitle_Bar SHALL show each page for at least `UI_CONFIG.subtitles.minSeconds` and for a time proportional to its length at `UI_CONFIG.subtitles.charsPerSecond`.
5. THE Subtitle_Bar SHALL expose `show(line)` returning a promise that resolves when the last page has been shown, and `clear()`.
6. IF a line still contains an unresolved `{token}` in curly braces, THEN THE Subtitle_Bar SHALL not show it, SHALL log one console warning, and SHALL resolve at once. The Subtitle_Bar SHALL never show an invented value in place of a missing token.
7. WHERE the subtitles setting is off, THE Subtitle_Bar SHALL show nothing and `show` SHALL resolve at once.
8. THE Subtitle_Bar SHALL use the readable body font at a size of at least 20 CSS pixels, with bone text on a charcoal plate, so that contrast between text and plate is at least 7 to 1.
9. THE Subtitle_Bar SHALL be an `aria-live="polite"` region.
10. THE Subtitle_Bar SHALL not block pointer events.

### Requirement 11: Accessibility settings

**User Story:** As a player with different needs, I want to turn subtitles and flashing effects on or off and set my mouse sensitivity, so that the game is comfortable for me.

#### Acceptance Criteria

1. THE App SHALL provide three settings: subtitles (default ON), reduce flashing (default OFF, unless the browser reports `prefers-reduced-motion: reduce`, in which case the default is ON), and mouse sensitivity.
2. THE subtitles and reduce-flashing settings SHALL be stored in `localStorage` under `frankenet.settings.subtitles` and `frankenet.settings.reduceFlashing` as the strings `true` or `false`. Any other stored value SHALL be treated as missing and the default SHALL apply.
3. IF `localStorage` throws on read or write, or is not available, THEN THE settings store SHALL continue with the in-memory value and SHALL not throw.
4. THE mouse sensitivity setting SHALL be the existing `SensitivityStore` of the engine, with its range, default and storage key from `CONFIG.sensitivity`. THE App SHALL create one `SensitivityStore`, SHALL pass the same instance to the `Engine`, and SHALL not keep a second copy of the value.
5. WHEN the player changes the sensitivity slider, THE new value SHALL apply on the next mouse movement in the game, including while the Settings_Panel was opened in the game.
6. THE App SHALL open the Settings_Panel from a SETTINGS button on the `title` Screen, and from a SETTINGS button shown in the game while pointer lock is not active.
7. THE Settings_Panel SHALL be a dialog with `role="dialog"` and `aria-modal="true"`, SHALL move focus into itself when it opens, SHALL keep focus inside while open, SHALL close on Escape and on a CLOSE button, and SHALL return focus to the element that opened it.
8. THE Settings_Panel SHALL contain a switch for subtitles, a switch for reduce flashing, and a range input for mouse sensitivity with the current value shown as text.
9. WHEN reduce flashing is on, THE App SHALL add the class `fn-reduce-flashing` to the document element and SHALL expose `lightFlashMode()` returning `pulse`, otherwise `strobe`, so that later specs can turn red strobes into slow pulses.
10. WHEN a setting changes, THE App SHALL apply it at once and SHALL notify subscribers, so that the Subtitle_Bar and later components update without a reload.
11. THE App SHALL show the state of every switch as text (ON or OFF) as well as through the switch itself.

### Requirement 12: Theme, fonts and text

**User Story:** As an artist, I want one place to change colours, fonts and screen text, so that the later art and voice passes need no code changes in many files.

#### Acceptance Criteria

1. THE App SHALL define its colours as CSS custom properties from one theme module: charcoal for plates, candle amber for letters and rims, bone for body text, dried blood and bruised purple for accents, taken from `PALETTE` where the colour is in the Palette.
2. THE App SHALL use two font roles: a display font for titles and button labels, and a plain readable font for body text, numbers, badges and hop cards. THE App SHALL never use the display font for telemetry numbers, IP addresses or ASNs.
3. WHERE a web font is bundled, THE project SHALL record its name and licence in `public/assets/ASSETS.md` and SHALL only bundle fonts whose licence allows embedding. WHERE no font file is bundled, THE App SHALL use system font stacks for both roles.
4. THE App SHALL define every visible UI sentence in one module, `src/ui/strings.ts`, as plain constants, the way `src/engine/strings.ts` does for prompts.
5. THE App SHALL show no telemetry number, ASN, prefix, RTT or percentage on these screens, except the real asset counts of Requirement 3.2 and the Data_Mode_Badge of Requirement 8.
6. THE App SHALL use no real brand logos and no copyrighted material.
7. THE App SHALL give every colour-coded state a text label or icon (HUD rule 2 of the art-style steering).

### Requirement 13: Engine integration and reuse

**User Story:** As a maintainer, I want the UI to reuse the engine's parts, so that there is one sensitivity store, one HUD, one fader and one stop-motion clock.

#### Acceptance Criteria

1. THE `Engine` options SHALL accept an optional `sensitivity` (a `SensitivityStore`), an optional `fader` (a `Fader`) and an optional `onWebglUnavailable` callback. WHEN an option is not given, THE `Engine` SHALL behave as before (its own `SensitivityStore`, the `DomFader`, the built-in WebGL message).
2. THE storage helper that guards `localStorage` access SHALL move from `engine.ts` to its own module, `src/engine/storage.ts`, and both the `Engine` and the App SHALL import it.
3. THE App SHALL not create a second crosshair, prompt or "Click to enter" element: it SHALL use the engine's `HudView`.
4. THE App SHALL not create a second stop-motion clock: it SHALL call `getStopMotionTime`.
5. THE App SHALL pass the Clay_Smear to the `Engine` as its `Fader`, so that floor-to-floor transitions use the clay wipe.
6. THE App SHALL read the pointer lock state from `Engine.controller.onLockChange` to show or hide the in-game SETTINGS button, and SHALL not add pointer lock handling of its own.
7. THE changes to `src/engine/` SHALL not change the behaviour of any existing engine test.
8. THE App SHALL add `src/ui/` to the source-rule tests (no `Math.random()`, no `any`, strings in the strings module).

### Requirement 14: Robustness and performance

**User Story:** As a player on a mid-range laptop, I want the menus to cost nothing while idle and never to block the game from starting, so that the first minute is smooth.

#### Acceptance Criteria

1. WHILE the `title` Screen is idle, THE App SHALL run no `requestAnimationFrame` loop and no timer faster than 1 per second. The Backdrop zoom and the loading indicator SHALL be CSS animations.
2. THE App SHALL create no DOM node and no listener per frame.
3. WHEN the player leaves a Screen, THE App SHALL remove the Screen's DOM nodes and listeners.
4. IF any single asset, the Data_Mode call or the settings store fails, THEN THE App SHALL still show the title and let the player start the game.
5. THE title Screen SHALL be usable with the keyboard only.
6. THE App SHALL support viewport widths from 1024 CSS pixels up, and SHALL keep every button fully visible at 1024 by 600.
7. THE App SHALL not trap focus outside the Settings_Panel while it is open.
8. THE App SHALL contain no `Math.random()` outside the seeded noise of the Clay_Smear, and that noise SHALL use the seeded generator.

### Requirement 15: Testing and verification

**User Story:** As a maintainer, I want tests for the logic that does not need a browser, so that the menus keep working as the game grows.

#### Acceptance Criteria

1. THE project SHALL include property-based tests, using Vitest and fast-check in the `node` environment, for: the Clay_Smear progress and polygon, the backdrop choice, the Clay_Button state machine and image choice, the boolean settings parser and store, subtitle pagination and the unresolved-token guard, the Screen_State machine, the `tour=1` parameter parser, the Data_Mode mapping, and the preload progress counter.
2. THE project SHALL include example tests for: the exact farewell text, the cursor CSS string, the order of the START EXORCISM flow with fake ports, the failure path of that flow, and the QUIT flow.
3. THE project SHALL read tuning values from `UI_CONFIG` in tests and SHALL not repeat literals such as 0.8, 12 or 1400, except in the tests that check the requirement values themselves (0.8 second total, 12 FPS, 1400 pixel breakpoint, hotspot 8 and 1).
4. THE project SHALL include a test that every pure module in `src/ui/` imports no DOM global at module load, so that they run in `node`.
5. THE project SHALL describe the manual checks (title look at 1280 and 1920 widths, hover and pressed images, keyboard-only run, cursor hotspot, smear look, subtitles, settings, START into the Prologue, QUIT, reduced motion) in `docs/PROGRESS.md` when the spec is implemented.
