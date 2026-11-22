# Requirements Document

## Introduction

This spec turns the greybox Prologue (Cable Crypt) into the first playable floor of FRANKENET, as described in section 5 of `docs/STORYBOARD_AND_GAME_SCRIPT.md`. The player walks to the Heart Machine, opens a close-up wiring board, places 8 shuffled clay strands into the 8 slots of an RJ45 connector in T568B order, holds the CRIMP lever for 1.5 seconds, and opens the crypt door to Floor 1. A wrong order sparks, flashes the wrong slots and keeps every strand in place so the player fixes only the wrong pins.

The spec builds on the existing engine (`src/engine/`), the greybox floor (`src/floors/prologue/`), the UI kit (`src/ui/`) and the Finale patterns of `src/floors/finale/`: an inert `createPrologue()` without deps, a deps override registered in `src/ui/app.ts`, a controller that has no DOM and no Three.js dependency, and ports for everything else.

The Prologue shows no telemetry. No network call is made, so no provenance badge is shown and no cached or ghost data is involved. T568B correctness is the one network fact that the Prologue must get exactly right.

Decisions taken during clarification:

1. Strands are placed by drag, or by click-to-place (click a strand to select it, then click a slot or press keys 1 to 8). Dropping a strand on a filled slot swaps the two strands.
2. The Floor 1 Globalping prefetch that section 5 mentions is out of scope.
3. The Judge Tour snaps one strand into place every 0.2 seconds, crimps automatically, and opens the door, about 8 seconds in total.
4. The Doctor line "Pins {wrongPins} are in the wrong place." has a fallback line for the case where no pin list is available.
5. Only the T568B judging test is required. Every other test is optional and marked with `*` in the task list.

Out of scope: the Floor 1 prefetch, real sound (the `sfx-*` and `amb-crypt` assets), the intro cutscene, the Autopsy Report mistake count for the Prologue (the controller exposes the count, the Autopsy wiring is a later spec), a router configuration output, and Floors 1 and 2.

## Glossary

- **Prologue**: the `prologue` floor module created by `createPrologue` in `src/floors/prologue/`.
- **Prologue_Controller**: the pure state machine and orchestration of this spec. The Prologue_Controller owns the Prologue_Phase, the strand placement, the crimp hold and the mistake count. The Prologue_Controller has no DOM and no Three.js dependency.
- **Prologue_Phase**: one of `walking`, `board`, `crimping`, `failed`, `solved`.
- **PrologueDeps**: the object passed to `createPrologue(deps)` that carries the clock, the subtitle port, the board UI port, the visuals port, the engine input port, the Judge_Tour flag, the flash mode, the reduced motion flag and the seed. `createPrologue()` without deps stays inert (the greybox).
- **Board_View**: the 2D close-up overlay with the strand tray on the left and the RJ45_Connector on the right.
- **RJ45_Connector**: the empty connector on the Board_View with 8 numbered Slots.
- **Slot**: one of the 8 numbered positions of the RJ45_Connector, numbered 1 to 8 as pins.
- **Strand**: one of the 8 clay wire sprites `strand-1-white-orange.png` to `strand-8-brown.png` in `public/assets/sprites/`.
- **Strand_Id**: the integer 1 to 8 that names the T568B pin of a Strand: 1 White/Orange, 2 Orange, 3 White/Green, 4 Blue, 5 White/Blue, 6 Green, 7 White/Brown, 8 Brown.
- **T568B_Order**: the pin order [1, 2, 3, 4, 5, 6, 7, 8] of Strand_Ids, where Slot n holds Strand_Id n.
- **Placement**: the mapping from each Slot to a Strand_Id or to empty.
- **Selection**: the Strand currently chosen for click-to-place, or none.
- **Judge_Function**: the pure function `judgeT568B(placement)` that returns `{ correct, wrongPins }`. `wrongPins` is the ascending list of Slot numbers whose Strand_Id differs from the Slot number.
- **Crimp_Lever**: the lever on the Board_View that the player holds to crimp the RJ45_Connector.
- **Hold_Tracker**: the pure component that tracks a held input against `holdSeconds`.
- **Link_LED**: the LED of the Heart Machine that is off until the crimp succeeds and then turns green.
- **Link_HUD_Text**: the text `LINK UP 1000BASE-T FULL DUPLEX`.
- **Crypt_Door**: the prop `crypt-door` of the Prologue layout.
- **Mistake**: one completed crimp with a wrong Placement.
- **Doctor_Line**: a line of The Doctor from section 5, shown through `App.subtitles` (`src/ui/subtitleBar.ts`).
- **Token_Guard**: the rule that a Doctor_Line with a missing `{token}` is replaced by its fallback variant, or is not shown when it has no fallback variant.
- **Judge_Tour**: the 90 Second Judge Tour, read from `ScreenState.judgeTour` and `GameHost.judgeTour`.
- **Judge_Tour_Script**: the timed sequence that plays the Prologue without player input when the Judge_Tour is on.
- **Config_Module**: `src/floors/prologue/config.ts`, which holds every tuning value of this spec. The numbers in these requirements are its default values.
- **Engine**, **Interactable**, **LightingRig**, **SceneManager**, **Stop_Motion_Clock**, **Mid_Range_Laptop**: as defined in the engine-and-greybox spec.
- **Subtitle_Bar**, **Clay_Button**: as defined in the ui-kit-and-title spec.

## Requirements

### Requirement 1: Prologue session, phases and ports

**User Story:** As a maintainer, I want the Prologue to follow the Finale pattern of an inert factory, a pure controller and ports, so that the puzzle logic is testable in `node` and the floor stays safe when no deps are given.

#### Acceptance Criteria

1. THE Prologue_Controller SHALL hold the Prologue_Phase as a pure state and SHALL accept only these transitions: `walking` to `board`, `board` to `walking`, `board` to `crimping`, `crimping` to `board` (hold released early), `crimping` to `failed`, `crimping` to `solved`, `failed` to `board`.
2. IF a transition request is not listed in criterion 1, THEN THE Prologue_Controller SHALL leave the Prologue_Phase, the Placement, the Selection and the Mistake count unchanged, SHALL not throw, and SHALL report the request as rejected to the caller.
3. WHEN `createPrologue()` is called without deps, THE Prologue SHALL behave as the existing greybox floor, with no Board_View, no strands, no Crimp_Lever and no network call.
4. WHERE `createPrologue(deps)` is called with PrologueDeps, THE Prologue SHALL activate the puzzle through the Prologue_Controller.
5. WHEN `src/ui/app.ts` builds the floor registry and the caller supplies no `prologue` override, THE App SHALL register `createPrologue(deps)` with the real PrologueDeps for the `prologue` floor, in the same way as for the Finale.
6. THE Prologue_Controller SHALL run with fake ports in `node`, with no DOM, no WebGL and no timers other than the injected clock.
7. WHEN the Prologue unmounts, THE Prologue SHALL close the Board_View, remove every listener and timer, and release every geometry, material and texture the Prologue created. After unmount, no callback of the Prologue SHALL run.
8. WHEN the Prologue is mounted again after a return to the title, THE Prologue_Controller SHALL start in the phase `walking` with an empty Placement, a new shuffle, no Selection and a Mistake count of 0.

### Requirement 2: Entering the crypt and opening the board

**User Story:** As a player, I want to walk to the Heart Machine and open the wiring board, so that the puzzle starts when I choose.

#### Acceptance Criteria

1. WHEN the Prologue mounts with deps, THE Prologue SHALL show the Doctor_Line "Before routes and protocols, there was copper. Eight wires, four pairs. Get the order wrong and nothing above this floor will ever wake." through `App.subtitles`.
2. WHILE the Prologue_Phase is `walking` and the player is inside `heart-machine-zone`, THE Prologue SHALL show the prompt "Rewire the heart" on the `heart-machine` Interactable.
3. WHEN the player activates the `heart-machine` Interactable in the phase `walking`, THE Prologue_Controller SHALL change the phase to `board`, THE Prologue SHALL suspend player movement input, and THE Prologue SHALL open the Board_View.
4. WHEN the Prologue_Phase changes to `board` for the first time, THE Prologue SHALL show the Doctor_Line "The B standard. Orange on pins 1 and 2, green split around the blue pair on 3 and 6, blue in the middle on 4 and 5, brown last."
5. WHEN the player activates the close control of the Board_View or presses Escape in the phase `board`, THE Prologue_Controller SHALL change the phase to `walking`, THE Prologue SHALL close the Board_View and SHALL resume player movement input, and the Placement SHALL be kept.
6. THE Prologue SHALL keep the Crypt_Door locked until the Prologue_Phase becomes `solved`.

### Requirement 3: Board view and strand shuffle

**User Story:** As a player, I want to see 8 shuffled clay strands next to an empty RJ45 connector, so that I know what to wire.

#### Acceptance Criteria

1. WHEN the Board_View opens for the first time in a run, THE Prologue_Controller SHALL place the 8 Strands in a tray in a shuffled order produced by the seeded `mulberry32` of the engine, and SHALL never use `Math.random()`.
2. THE Prologue_Controller SHALL produce a shuffle that is not equal to the T568B_Order, so that the initial tray order is not already solved.
3. THE Board_View SHALL show the RJ45_Connector with 8 Slots numbered 1 to 8, each Slot empty at the start.
4. THE Board_View SHALL show each Strand with its sprite from `public/assets/sprites/` and with a text label of its colour name (for example "White/Orange") that matches the T568B pin table.
5. IF a Strand sprite fails to load, THEN THE Board_View SHALL show a flat clay-coloured swatch with the same text label and SHALL keep the Strand usable.
6. WHILE a Slot holds a Strand, THE Board_View SHALL show a faint glow on that Slot.
7. WHEN the Board_View is reopened after being closed, THE Board_View SHALL show the kept Placement and the kept tray order.
8. THE Board_View SHALL show the Slot number on every Slot so that the player can identify each pin without relying on colour.

### Requirement 4: Placing strands

**User Story:** As a player, I want to place strands by dragging or by clicking and using the number keys, so that I can play with a mouse, a trackpad or a keyboard.

#### Acceptance Criteria

1. WHEN the player drags a Strand from the tray and drops the Strand on an empty Slot, THE Prologue_Controller SHALL put that Strand in that Slot and remove the Strand from the tray.
2. WHEN the player clicks a Strand in the tray or in a Slot, THE Prologue_Controller SHALL set the Selection to that Strand, and THE Board_View SHALL show the Selection with a visible outline and the text "selected".
3. WHEN the player clicks a Slot while a Selection exists, THE Prologue_Controller SHALL place the selected Strand in that Slot and SHALL clear the Selection.
4. WHEN the player presses a key from 1 to 8 while a Selection exists, THE Prologue_Controller SHALL place the selected Strand in the Slot with that number and SHALL clear the Selection.
5. WHEN a Strand is dropped on, or placed into, a Slot that already holds another Strand, THE Prologue_Controller SHALL swap the two Strands: the dropped Strand takes the target Slot and the displaced Strand takes the origin Slot of the dropped Strand, or returns to the tray when the origin was the tray.
6. WHEN the player clicks the same selected Strand again, or presses Escape while a Selection exists, THE Prologue_Controller SHALL clear the Selection.
7. WHEN the player drags a Strand from a Slot and drops the Strand on the tray, THE Prologue_Controller SHALL return that Strand to the tray and empty that Slot.
8. THE Prologue_Controller SHALL keep each Strand_Id in at most one position (a tray position or one Slot) after every operation of criteria 1 to 7.
9. IF the player drops a Strand outside the tray and outside every Slot, THEN THE Prologue_Controller SHALL return that Strand to its origin position and leave the Placement unchanged.
10. THE Board_View SHALL make every Strand and every Slot reachable and operable by keyboard, with a visible focus outline and an accessible name that includes the Strand colour or the Slot number and its content.
11. WHEN the Placement changes, THE Prologue SHALL announce the change in an aria-live region, naming the Strand and the Slot.
12. WHEN the phase is `failed` and the player places or swaps a Strand, THE Prologue_Controller SHALL change the phase to `board` and SHALL clear the red flash of every Slot.

### Requirement 5: Crimp lever and hold

**User Story:** As a player, I want a lever that I hold to crimp the connector, so that finishing the wiring has a deliberate, physical step.

#### Acceptance Criteria

1. WHILE fewer than 8 Slots hold a Strand, THE Board_View SHALL hide the Crimp_Lever.
2. WHEN all 8 Slots hold a Strand, THE Board_View SHALL show the Crimp_Lever.
3. WHEN a Strand is removed from a Slot while the Crimp_Lever is shown, THE Board_View SHALL hide the Crimp_Lever and THE Prologue_Controller SHALL cancel any running hold. WHEN a Strand is removed or placed while the Prologue_Phase is `crimping`, THE Prologue_Controller SHALL cancel the hold, SHALL change the phase back to `board`, and SHALL not judge the Placement.
4. WHEN the player holds the primary pointer button on the Crimp_Lever, or holds the Enter key or the Space key while the Crimp_Lever has focus, THE Hold_Tracker SHALL accumulate hold time against `Config_Module.crimp.holdSeconds` (1.5 seconds), and THE Prologue_Controller SHALL change the phase to `crimping`.
5. WHILE the Prologue_Phase is `crimping`, THE Board_View SHALL show the hold progress as an integer percentage from 0 to 100.
6. WHEN the hold time reaches `Config_Module.crimp.holdSeconds`, THE Prologue_Controller SHALL judge the Placement exactly once for that hold.
7. IF the player releases the pointer button or the key before `Config_Module.crimp.holdSeconds`, THEN THE Prologue_Controller SHALL reset the hold to 0, SHALL change the phase back to `board`, and SHALL not judge the Placement.
8. THE Hold_Tracker SHALL use the injected clock only, with a tolerance of 0 ms in the fake-port tests.

### Requirement 6: T568B judging

**User Story:** As a student, I want the judging to follow the true T568B pin order, so that what I learn on this floor is correct.

#### Acceptance Criteria

1. THE Judge_Function SHALL define the T568B pin order as pin 1 White/Orange, pin 2 Orange, pin 3 White/Green, pin 4 Blue, pin 5 White/Blue, pin 6 Green, pin 7 White/Brown, pin 8 Brown.
2. WHEN the Judge_Function receives a full Placement, THE Judge_Function SHALL return `correct` as true if and only if Slot n holds Strand_Id n for every n from 1 to 8.
3. WHEN the Judge_Function receives a full Placement, THE Judge_Function SHALL return `wrongPins` as the ascending list of Slot numbers n for which Slot n does not hold Strand_Id n, and an empty list when `correct` is true.
4. THE Judge_Function SHALL be a pure function with no DOM, no clock and no randomness.
5. THE Judge_Function SHALL reject an incomplete Placement, or a Placement that holds the same Strand_Id twice, by returning an error result and no verdict.
6. THE Prologue SHALL use the Judge_Function as the only source of the success and failure verdict of a crimp.
7. THE Prologue SHALL display the pin names of this requirement in English with the exact spelling "White/Orange", "Orange", "White/Green", "Blue", "White/Blue", "Green", "White/Brown" and "Brown".

### Requirement 7: Wrong crimp feedback

**User Story:** As a player, I want clear feedback on which pins are wrong without losing my work, so that I fix only the wrong pins.

#### Acceptance Criteria

1. WHEN the judged Placement is wrong, THE Prologue_Controller SHALL change the phase to `failed` and SHALL increase the Mistake count by 1.
2. WHEN the phase changes to `failed`, THE Prologue SHALL play a spark effect and a heart twitch that ends with the heart machine dead, with the Link_LED still off.
3. WHEN the phase changes to `failed`, THE Board_View SHALL flash each Slot of `wrongPins` red and SHALL mark each such Slot with an icon and the text "wrong", so that colour is not the only signal.
4. WHEN the phase changes to `failed`, THE Prologue_Controller SHALL keep every Strand in its Slot.
5. WHEN the phase changes to `failed` and the Mistake count is 1, THE Prologue SHALL show the Doctor_Line "Sparks, but no pulse. Pins {wrongPins} are in the wrong place." with `{wrongPins}` replaced by the ascending wrong Slot numbers joined as "3, 4 and 6" (commas, with "and" before the last number).
6. IF the `{wrongPins}` list is not available when the Doctor_Line of criterion 5 is shown, THEN THE Prologue SHALL apply the Token_Guard and show the fallback line "Sparks, but no pulse. Some pins are in the wrong place." with no empty or literal `{wrongPins}`.
7. WHEN the phase changes to `failed` and the Mistake count is 2 or more, THE Prologue SHALL show the Doctor_Line "Remember: the blue pair sits in the middle on pins 4 and 5, and the green pair is split around it on 3 and 6."
8. WHILE `flashMode` returns `pulse`, THE Prologue SHALL replace the red flash of the Slots and the spark strobe with a pulse that changes no more than 1 time per second.
9. WHILE `prefers-reduced-motion: reduce` is set, THE Prologue SHALL show the wrong Slots with the static icon and the text "wrong" and SHALL skip the spark motion and the heart twitch.

### Requirement 8: Correct crimp and door opening

**User Story:** As a player, I want a clear reward when the wiring is correct, so that the heart wakes and the way up opens.

#### Acceptance Criteria

1. WHEN the judged Placement is correct, THE Prologue_Controller SHALL change the phase to `solved`.
2. WHEN the phase changes to `solved`, THE Prologue SHALL play the heart thump, SHALL turn the Link_LED green, and SHALL show the Link_HUD_Text `LINK UP 1000BASE-T FULL DUPLEX` in the HUD with an icon and text.
3. WHEN the phase changes to `solved`, THE Prologue SHALL show the Doctor_Line "A pulse! One gigabit, full duplex. All four pairs are carrying the signal. Climb."
4. WHEN the phase changes to `solved`, THE Prologue SHALL close the Board_View, resume player movement input, unlock the Crypt_Door, and play the door opening upward.
5. WHEN the Crypt_Door has finished opening, THE Prologue SHALL show the Doctor_Line "Most gigabit ports detect crossover cables by themselves now. What still matters is keeping each pair on its own twist, or crosstalk kills the link."
6. WHEN the Crypt_Door is unlocked and the player enters `crypt-door-zone`, THE Prologue SHALL start the transition to Floor 1 through the SceneManager.
7. WHILE the Prologue_Phase is `solved`, THE Prologue SHALL accept no further Placement change and no further crimp.
8. WHILE `prefers-reduced-motion: reduce` is set, THE Prologue SHALL show the open Crypt_Door and the green Link_LED without the opening animation.

### Requirement 9: Doctor lines and token guard

**User Story:** As a student, I want every Doctor line to carry a real technical reason in plain words, so that each scare teaches one concept.

#### Acceptance Criteria

1. THE Prologue SHALL store every Doctor_Line of requirements 2, 7 and 8 in `src/floors/prologue/strings.ts` as a typed constant with its text and, where it has a token, its fallback variant.
2. THE Prologue SHALL show every Doctor_Line through `App.subtitles` and SHALL announce the same text in the aria-live region.
3. IF a token of a Doctor_Line is missing, THEN THE Prologue SHALL show the fallback variant of that Doctor_Line and SHALL never show an empty or literal `{token}`.
4. THE Prologue SHALL name the four pairs of 1000BASE-T consistently with the T568B pin table: orange on pins 1 and 2, blue on pins 4 and 5, green on pins 3 and 6, brown on pins 7 and 8.
5. THE Prologue SHALL state that 1000BASE-T uses all four pairs wherever the Prologue explains the gigabit link.
6. IF a token of a Doctor_Line is missing and that Doctor_Line has no fallback variant, THEN THE Prologue SHALL not show that Doctor_Line, neither through `App.subtitles` nor in the aria-live region, and SHALL show no empty or literal `{token}`.

### Requirement 10: Judge Tour

**User Story:** As a hackathon judge, I want the Prologue to play itself quickly, so that the 90 Second Judge Tour reaches Floor 1 without my input.

#### Acceptance Criteria

1. WHILE the Judge_Tour is on, WHEN the Prologue mounts with deps, THE Judge_Tour_Script SHALL open the Board_View without player input.
2. WHILE the Judge_Tour is on, THE Judge_Tour_Script SHALL place the 8 Strands in T568B_Order, one Strand every `Config_Module.tour.snapSeconds` (0.2 seconds), starting with pin 1.
3. WHEN the 8th Strand is placed in the Judge_Tour, THE Judge_Tour_Script SHALL run the crimp automatically over `Config_Module.crimp.holdSeconds` (1.5 seconds), and the crimp SHALL be judged by the Judge_Function like a player crimp.
4. WHEN the crimp is judged correct in the Judge_Tour, THE Judge_Tour_Script SHALL unlock and open the Crypt_Door and SHALL start the transition to Floor 1 without player input.
5. THE Judge_Tour_Script SHALL take about 8 seconds from the mount to the start of the transition to Floor 1, with every pause value held in the Config_Module.
6. THE Judge_Tour_Script SHALL use the injected clock only, so that the timing is testable in `node` with a tolerance of 0 ms.
7. WHILE the Judge_Tour is on, THE Prologue SHALL record no Mistake.

### Requirement 11: Accessibility, motion and performance

**User Story:** As a player on a mid-range laptop, I want the puzzle to be readable and smooth, so that the first floor makes a good impression.

#### Acceptance Criteria

1. THE Board_View SHALL never rely on colour alone: every Strand has a text label, every Slot has a number, and every wrong Slot has an icon and the text "wrong".
2. THE Board_View SHALL use the body font for labels and the Clay_Button style of the UI kit for buttons.
3. WHILE the Board_View is open, THE Prologue SHALL keep a frame rate of 60 frames per second on the Mid_Range_Laptop, with no more than 4 draw calls added by the Prologue puzzle visuals over the greybox.
4. THE Prologue SHALL create the spark effect, the heart twitch and the Link_LED from geometries and materials reused across effects, and SHALL release them on unmount.
5. THE Prologue SHALL advance every animation with the Stop_Motion_Clock, and SHALL use the seeded `mulberry32` for any visual noise and never `Math.random()`.
6. THE Prologue SHALL show no telemetry value and no provenance badge, and SHALL make no network call, because the Prologue displays no live data.

### Requirement 12: Verification

**User Story:** As a maintainer, I want the T568B judging verified by a test, so that the one network fact of this floor cannot regress.

#### Acceptance Criteria

1. THE test suite SHALL include a test of the Judge_Function that asserts the T568B pin order of requirement 6.1 and the `correct` and `wrongPins` results of requirements 6.2 and 6.3 for the solved Placement and for at least one swap of two pins.
2. THE test suite SHALL run the test of criterion 1 in `node` with no DOM and no WebGL, through `npm test`.
3. WHERE further tests of the Prologue_Controller, the Hold_Tracker, the Judge_Tour_Script or the Board_View are added, THE test suite SHALL mark those tasks as optional, because only the T568B judging test is required.
