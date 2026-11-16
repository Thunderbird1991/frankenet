# Requirements Document

## Introduction

This spec builds the 3D engine and the walkable greybox of FRANKENET. It covers the Three.js renderer, a scene manager that mounts one floor at a time, a first-person controller, the clay material and stop-motion clock from the art-style steering, a clay lighting rig, greybox layouts for the Prologue, Floor 1, Floor 2 and the Finale, a lazy Draco GLB loader that swaps placeholder blocks for real models by name, and an F3 debug overlay.

The result is a game where the player can walk through all four floors using clay-coloured primitives, with every interactive prop and puzzle trigger zone already in place. No puzzle logic, no telemetry display and no network calls are part of this spec. Later specs attach puzzle behaviour to the named props and trigger zones created here.

Source layout follows the existing project: engine code in `src/engine/`, floor modules in `src/floors/`, and the floor module contract from `.kiro/steering/threejs-conventions.md` (`mount(scene, ctx)` and `dispose()`). The art-style steering fixes the material parameters (roughness 0.88, metalness 0.08, shared procedural bump map), the palette, and the 12 FPS stop-motion stepping. It does not contain source code, so both functions are written fresh in this spec.

## Glossary

- **Engine**: the code in `src/engine/` that owns the renderer, render loop, scene manager, controller, lighting rig, loaders and debug overlay.
- **Renderer**: the Engine component that wraps `THREE.WebGLRenderer`.
- **Scene_Manager**: the Engine component that mounts and disposes floors.
- **Floor**: a module that exports `mount(scene, ctx)` and `dispose()` and builds one level. The four Floors are `prologue`, `floor1`, `floor2` and `finale`.
- **Floor_Context**: the `ctx` object passed to `mount`. It gives the Floor access to the camera, the Clay_Material factory, the Stop_Motion_Clock, the GLB_Loader, the Lighting_Rig and a registration function for Colliders, Interactables and Trigger_Zones.
- **Controller**: the first-person controller built on `PointerLockControls`.
- **Collider**: an axis-aligned box in world space that blocks player movement.
- **Interactable**: a named prop the player can target with the crosshair and activate with the interact key.
- **Trigger_Zone**: a named invisible box volume that reports when the player enters or leaves it.
- **Placeholder_Block**: a clay-coloured primitive mesh standing in for a hero prop, registered under a prop name such as `heart-machine`.
- **Prop_Name**: the unique string identifying a Placeholder_Block and, by convention, its GLB file (`heart-machine` maps to `public/assets/props/heart-machine.glb`).
- **Hero_Prop**: a Placeholder_Block or GLB prop flagged as shadow-casting. Only Hero_Props cast shadows.
- **Clay_Material**: a material returned by `createClayMaterial()`.
- **Stop_Motion_Clock**: the value returned by `getStopMotionTime()`, a time that advances in steps of 1/12 second.
- **Lighting_Rig**: the set of warm candle point lights and the cold rim light created for a Floor.
- **GLB_Loader**: the Engine component that loads `.glb` files with `GLTFLoader` and `DRACOLoader`.
- **Debug_Overlay**: the HTML overlay toggled with F3.
- **Draw_Call_Count**: `renderer.info.render.calls` for the most recent frame.
- **Palette**: the seven colours in the art-style steering: bruised purple `#3b2a4a`, dried blood `#6e1f1f`, verdigris copper `#4f7d6b`, candle amber `#e8a33d`, bone `#d9cfb8`, RPKI gold `#d4af37`, cursed red `#ff2a2a`.
- **Mid_Range_Laptop**: a laptop with an integrated GPU, 8 GB RAM and a 1080p display, running a current Chromium-based browser.
- **Door**: a Placeholder_Block with a locked or unlocked state that connects one Floor to the next.

## Requirements

### Requirement 1: Renderer setup

**User Story:** As a player on a mid-range laptop, I want the game to render smoothly and sharply, so that walking through the manor does not stutter.

#### Acceptance Criteria

1. THE Renderer SHALL set the device pixel ratio to the lesser of `window.devicePixelRatio` and 2.
2. WHEN the browser window is resized, THE Renderer SHALL update the canvas size, the camera aspect ratio and the pixel ratio within the same animation frame as the resize event handling.
3. THE Renderer SHALL enable shadow maps and SHALL set `castShadow` to true only on meshes flagged as Hero_Props and on the Lighting_Rig lights designated as shadow casters.
4. THE Renderer SHALL create at most 2 shadow-casting lights per mounted Floor, each with a shadow map no larger than 1024 by 1024 pixels.
5. THE Engine SHALL drive rendering with a single `requestAnimationFrame` loop that calls the Controller update, the Scene_Manager update and the Renderer render once per frame.
6. WHILE the browser tab is hidden, THE Engine SHALL pause the render loop and resume it when the tab becomes visible.
7. IF WebGL context creation fails, THEN THE Engine SHALL display a text message stating that WebGL is required and SHALL not throw an uncaught exception.
8. IF the WebGL context is lost, THEN THE Engine SHALL pause rendering, and WHEN the context is restored, THE Engine SHALL resume rendering of the current Floor.

### Requirement 2: Scene manager lifecycle

**User Story:** As a developer, I want one floor mounted at a time with complete cleanup, so that the game never leaks GPU memory between floors.

#### Acceptance Criteria

1. THE Scene_Manager SHALL keep at most one Floor mounted at any time.
2. WHEN `goTo(floorId)` is called with a valid floor id, THE Scene_Manager SHALL dispose the current Floor, then mount the requested Floor, then report the new floor id to the Debug_Overlay.
3. WHEN a Floor is disposed, THE Floor SHALL dispose every geometry, material and texture it created, remove every event listener it added, and remove every object it added to the scene.
4. WHEN a Floor is disposed, THE Scene_Manager SHALL clear all Colliders, Interactables and Trigger_Zones registered by that Floor.
5. WHEN a Floor is disposed, THE Scene_Manager SHALL dispose the Lighting_Rig created for that Floor, including any shadow map render targets.
6. WHEN `renderer.info.memory.geometries` and `renderer.info.memory.textures` are read after mounting a Floor, disposing it, and mounting the same Floor again, THE Scene_Manager SHALL report the same counts as after the first mount.
7. FOR ALL sequences of 20 or more `goTo` calls across the four floor ids, THE Scene_Manager SHALL leave `renderer.info.memory.geometries` and `renderer.info.memory.textures` equal to the counts measured with the final Floor mounted once from a fresh start (leak-free property).
8. IF `goTo` is called with an unknown floor id, THEN THE Scene_Manager SHALL keep the current Floor mounted and return an error value naming the unknown id.
9. IF a Floor throws during `mount`, THEN THE Scene_Manager SHALL dispose whatever the Floor had already added, remount the previous Floor, and return an error value naming the failure. IF the previous Floor also fails to remount, or there was no previous Floor, THEN THE Scene_Manager SHALL set the current floor id to null, report null to the Debug_Overlay, and include both errors in the error value. THE Scene_Manager SHALL never report a current floor id for a Floor that is not mounted.
10. WHEN `goTo` is called while a previous `goTo` is still in progress, THE Scene_Manager SHALL finish the first transition before starting the second.
11. WHEN `dispose()` is called twice on the same Floor, THE Floor SHALL complete the second call without error and without changing the renderer memory counts.
12. THE Scene_Manager SHALL place the player at the spawn point declared by the mounted Floor.

### Requirement 3: First-person controller

**User Story:** As a player, I want to walk and look around with keyboard and mouse, so that I can explore the manor.

#### Acceptance Criteria

1. WHEN the player clicks the canvas while no overlay is open, THE Controller SHALL request pointer lock using `PointerLockControls`.
2. WHILE pointer lock is active, THE Controller SHALL rotate the camera with mouse movement, scaled by the mouse sensitivity setting.
3. WHILE pointer lock is active, THE Controller SHALL move the camera forward on W, backward on S, left on A and right on D, at a walking speed of 3.0 metres per second.
4. WHEN two movement keys are held at the same time, THE Controller SHALL normalise the movement vector so that diagonal speed equals walking speed.
5. THE Controller SHALL scale movement by the frame delta time so that speed in metres per second is the same at 30, 60 and 144 frames per second.
6. THE Controller SHALL keep the camera at a fixed eye height of 1.6 metres above the Floor.
7. THE Controller SHALL clamp the camera pitch to the range from minus 85 degrees to plus 85 degrees.
8. WHILE the player moves, THE Controller SHALL resolve collisions against all registered Colliders using a circle of 0.3 metres radius on the horizontal plane.
9. WHEN a movement step would enter a Collider, THE Controller SHALL slide the player along the Collider surface by resolving the X and Z axes separately.
10. FOR ALL movement inputs and Collider layouts, THE Controller SHALL keep the player circle outside every Collider after each frame (no-tunnelling invariant), including when the frame delta time is clamped to a maximum of 0.05 seconds.
11. THE Controller SHALL expose a mouse sensitivity setting with a range from 0.2 to 3.0 and a default of 1.0.
12. WHEN the mouse sensitivity setting changes, THE Controller SHALL apply the new value on the next mouse movement and SHALL store the value in `localStorage` under the key `frankenet.settings.mouseSensitivity`.
13. WHEN the Engine starts, THE Controller SHALL read the stored sensitivity and apply it.
14. IF the stored sensitivity is missing, not a number, or outside 0.2 to 3.0, THEN THE Controller SHALL use the default of 1.0.
15. IF `localStorage` throws on read or write, THEN THE Controller SHALL continue with the in-memory value and SHALL not throw.
16. WHEN pointer lock is lost, THE Controller SHALL stop applying movement input and SHALL clear all held-key state so that no key remains stuck.
17. WHILE pointer lock is not active, THE Controller SHALL display a clay-styled "Click to enter" prompt over the canvas.
18. THE Controller SHALL expose a `setEnabled(false)` method that blocks input and movement, for later use by close-up puzzle boards and cutscenes.
19. THE Controller SHALL clamp the frame delta time to a maximum of 0.05 seconds (50 ms) before applying any movement, so that a stalled browser tab cannot move the player through a Collider.
20. THE Engine SHALL hold the Controller tuning values (walking speed, collision radius, eye height, pitch limits, delta clamp and similar) in one configuration file, `src/engine/config.ts`, which is the source of truth. THE numeric values stated in these requirements are the default values of that file.

### Requirement 4: Interaction and crosshair

**User Story:** As a player, I want a clear crosshair and prompt when I look at something I can use, so that I know what to press.

#### Acceptance Criteria

1. WHILE pointer lock is active, THE Engine SHALL display a small dot crosshair at the centre of the screen and SHALL hide the system cursor.
2. WHILE the player looks at an Interactable within 2.5 metres of the camera, THE Engine SHALL cast a ray from the screen centre against Interactable meshes and display that Interactable's prompt text below the crosshair, together with the label "E".
3. WHEN the ray no longer hits an Interactable within 2.5 metres, THE Engine SHALL hide the prompt on the same frame.
4. WHEN the player presses E while an Interactable is targeted, THE Engine SHALL dispatch an `interact` event carrying the Prop_Name of that Interactable.
5. WHEN the player presses E while no Interactable is targeted, THE Engine SHALL dispatch no event.
6. WHILE the E key is held down, THE Engine SHALL dispatch the `interact` event once per key press and not once per frame.
7. IF an Interactable is flagged as locked, THEN THE Engine SHALL display its locked prompt text instead of its normal prompt text and SHALL dispatch no `interact` event for it.
8. WHEN an Interactable is removed because its Floor is disposed, THE Engine SHALL clear the displayed prompt on the next frame.
9. THE Engine SHALL render the crosshair and prompt as HTML elements above the canvas, not as 3D objects.
10. THE Engine SHALL give every prompt a text label so that no state is communicated by colour alone.
11. WHERE the Engine is built for the greybox, THE Engine SHALL log each `interact` event with its Prop_Name to the browser console in development builds.
12. WHEN pointer lock is lost, THE Engine SHALL hide the crosshair and the prompt, and WHEN pointer lock is regained, THE Engine SHALL show the crosshair again and show the prompt of the currently targeted Interactable, if any.

### Requirement 5: Clay material and stop-motion clock

**User Story:** As an artist, I want one shared clay material factory and one stop-motion clock, so that every surface and every animated thing in the game looks handmade.

#### Acceptance Criteria

1. THE Engine SHALL export `createClayMaterial(options)` from `src/engine/clayMaterial.ts`, returning a `MeshStandardMaterial` with `roughness` 0.88 and `metalness` 0.08.
2. THE `createClayMaterial` function SHALL accept optional `color` (a Palette hex value or a `THREE.ColorRepresentation`), optional `map` and optional `emissive` settings. WHEN no `color` is given, THE `createClayMaterial` function SHALL use the default clay colour bone `#d9cfb8`.
3. THE `createClayMaterial` function SHALL assign one shared procedural bump map texture to every material it returns, generated once per renderer lifetime from a canvas with value noise and thumbprint-like ovals, with no external image file.
4. WHEN `createClayMaterial` is called 100 times, THE Engine SHALL hold exactly one bump map texture instance.
5. THE Engine SHALL generate the bump map using a seeded pseudo-random generator so that the same seed produces the same texture on every run.
6. THE Engine SHALL export the Palette as named constants from `src/engine/palette.ts` using the seven hex values in the art-style steering.
7. THE Engine SHALL track every Clay_Material created through `createClayMaterial` so that a Floor can dispose its materials without disposing the shared bump map.
8. WHEN the last Floor is disposed and the Engine shuts down, THE Engine SHALL dispose the shared bump map.
9. THE Engine SHALL export `getStopMotionTime(nowSeconds)` from `src/engine/stopMotion.ts`.
10. THE `getStopMotionTime` function SHALL return `Math.floor(nowSeconds * 12 + epsilon) / 12`, where `epsilon` is a small constant snap value that makes the function return the same value when applied to its own result for every float input, while the step-bound of criterion 11 still holds.
10a. IF `nowSeconds` is NaN, negative, `Infinity` or `-Infinity`, THEN THE `getStopMotionTime` function SHALL return 0 and SHALL not throw.
11. FOR ALL non-negative `nowSeconds` values, THE `getStopMotionTime` function SHALL return a value less than or equal to `nowSeconds` and greater than `nowSeconds` minus 1/12 (step-bound property).
12. FOR ALL non-negative `nowSeconds` values, applying `getStopMotionTime` to its own result SHALL return the same result (idempotence property).
13. FOR ALL non-negative `a` less than or equal to `b`, THE `getStopMotionTime` function SHALL return a value for `a` less than or equal to the value for `b` (monotonic property).
14. THE `getStopMotionTime` function SHALL be a pure function that does not read the system clock, so that tests and the Judge Tour can supply the time.
15. THE Engine SHALL provide a `StopMotionClock` helper that reads `performance.now()` once per frame and exposes the stepped time to Floors through the Floor_Context.
16. WHEN a Floor animates a "living" element in the greybox (candle flicker, planchette idle sway), THE Floor SHALL read its time from the Stop_Motion_Clock, not from the raw frame time.
17. THE Engine SHALL keep camera movement and mouse look on the raw frame time at the display refresh rate.

### Requirement 6: Clay lighting rig

**User Story:** As a player, I want low-key candle light with a cold edge, so that the manor feels dark and handmade.

#### Acceptance Criteria

1. THE Lighting_Rig SHALL create warm point lights using the candle amber Palette colour `#e8a33d` at the candle positions declared by the Floor.
2. THE Lighting_Rig SHALL create one cold directional or spot rim light with a blue-white colour and an intensity lower than the combined candle intensity.
3. THE Lighting_Rig SHALL add a hemisphere or ambient light with an intensity no greater than 0.15 so that unlit areas stay dark.
4. THE Lighting_Rig SHALL limit each Floor to a maximum of 8 real-time point lights.
5. WHEN a Floor declares more than 8 candle positions, THE Lighting_Rig SHALL create point lights for the 8 positions nearest the spawn point and SHALL represent the remaining candles with emissive meshes only.
6. THE Lighting_Rig SHALL flicker each point light's intensity using the Stop_Motion_Clock, so that the flicker changes 12 times per second, with a flicker factor that stays within 0.8 to 1.2 of the light's base intensity.
7. THE Lighting_Rig SHALL derive flicker values from a seeded pseudo-random generator, not from `Math.random()`.
8. THE Lighting_Rig SHALL expose a `setMood` function accepting `calm` as the greybox default, so later specs can add `possessed` and lightning flashes without changing the rig API.
9. WHEN the Lighting_Rig is disposed, THE Lighting_Rig SHALL remove all its lights from the scene and dispose any shadow maps.

### Requirement 7: Greybox Prologue (Cable Crypt)

**User Story:** As a level designer, I want a walkable Cable Crypt greybox, so that the Prologue puzzle can be attached later.

#### Acceptance Criteria

1. THE Prologue Floor SHALL build a brick cellar room of 10 metres by 8 metres with a ceiling height of 3.2 metres, using Clay_Materials in dried blood, bone and bruised purple Palette colours.
2. THE Prologue Floor SHALL register Colliders for the four walls and for each solid Placeholder_Block.
3. THE Prologue Floor SHALL place a Placeholder_Block named `heart-machine` at the centre of the room as a Hero_Prop and as an Interactable with the prompt text "Rewire the heart".
4. THE Prologue Floor SHALL place a Trigger_Zone named `heart-machine-zone` around the `heart-machine` block, extending 1.5 metres beyond its footprint.
5. THE Prologue Floor SHALL place a Placeholder_Block named `crypt-door` in one wall as a Door in the locked state.
6. WHILE the `crypt-door` Door is locked, THE Prologue Floor SHALL block the doorway with a Collider and show the locked prompt "The door is sealed".
7. THE Prologue Floor SHALL place at least 6 candle positions, drawn as one `InstancedMesh` of candle stubs, and register them with the Lighting_Rig.
8. THE Prologue Floor SHALL place hanging cable placeholders from the ceiling as one `InstancedMesh`.
9. THE Prologue Floor SHALL declare a spawn point at the end of the room opposite the `heart-machine` block, facing the `heart-machine` block.
10. THE Prologue Floor SHALL build no puzzle UI, strand objects, crimp lever or T568B logic.

### Requirement 8: Greybox Floor 1 (Routing Labyrinth)

**User Story:** As a level designer, I want a walkable Routing Labyrinth greybox with three corridors, so that the traceroute puzzle can be attached later.

#### Acceptance Criteria

1. THE Floor 1 Floor SHALL build an entrance hall of 10 metres by 8 metres with 3 archways in one wall, and 3 straight corridors of 2.5 metres width and 18 metres length leading from the archways, using stone-toned Clay_Materials from the Palette.
2. THE Floor 1 Floor SHALL name the corridors `corridor-a`, `corridor-b` and `corridor-c`.
3. THE Floor 1 Floor SHALL place a Placeholder_Block named `route-sign-a`, `route-sign-b` and `route-sign-c` above the three archways, as flat blocks sized for a later text plate.
4. THE Floor 1 Floor SHALL place 8 lantern placeholders per corridor at equal spacing along the corridor, drawn as one `InstancedMesh` per corridor or one `InstancedMesh` shared by all corridors with a per-instance index, and register each lantern under a Prop_Name of the form `lantern-<corridor letter>-<hop number>` where the hop number starts at 1.
5. THE Floor 1 Floor SHALL make each lantern placeholder an Interactable-capable target by registering its index, without enabling any prompt in the greybox.
6. THE Floor 1 Floor SHALL place a Placeholder_Block named `packet-ghost` as a Hero_Prop near the spawn point, floating at 1.4 metres height.
7. THE Floor 1 Floor SHALL place a Door Placeholder_Block named `target-door-a`, `target-door-b` and `target-door-c` at the end of each corridor, each with a Trigger_Zone named `target-zone-a`, `target-zone-b` and `target-zone-c`.
8. WHEN the player enters a `target-zone-*` Trigger_Zone, THE Floor 1 Floor SHALL dispatch a `trigger-enter` event carrying the zone name, and SHALL take no other action in the greybox.
9. THE Floor 1 Floor SHALL register Colliders for the entrance hall walls, the corridor walls and the wall segments between archways, so that the player can reach each corridor only through its archway.
10. THE Floor 1 Floor SHALL declare a spawn point in the entrance hall facing the archways.
11. THE Floor 1 Floor SHALL use no more than 60 draw calls with the entrance hall in view.
12. THE Floor 1 Floor SHALL build no traceroute data handling, hop cards or scoring.

### Requirement 9: Greybox Floor 2 (Seance Ward)

**User Story:** As a level designer, I want a walkable Seance Ward greybox with the table, planchette and tarot cards, so that the outage puzzle can be attached later.

#### Acceptance Criteria

1. THE Floor 2 Floor SHALL build a candlelit room of 12 metres by 10 metres with a ceiling height of 3.6 metres, using bruised purple, bone and candle amber Palette colours.
2. THE Floor 2 Floor SHALL place a Placeholder_Block named `ouija-table` at the centre of the room as a Hero_Prop, with a flat top sized 3 metres by 2 metres and a Collider.
3. THE Floor 2 Floor SHALL place a Placeholder_Block named `planchette` on the `ouija-table` top as a Hero_Prop.
4. THE Floor 2 Floor SHALL place a Placeholder_Block named `side-table` against one wall with a Collider.
5. THE Floor 2 Floor SHALL place 3 Placeholder_Blocks named `tarot-power`, `tarot-firewall` and `tarot-bgp` on the `side-table`, each as an Interactable with a prompt text naming the card: "The Power Cut", "The Firewall" and "The Broken Route".
6. THE Floor 2 Floor SHALL place 3 candle placeholders named `candle-bgp`, `candle-probing` and `candle-telescope` around the `ouija-table`, each with a point light registered with the Lighting_Rig.
7. THE Floor 2 Floor SHALL give each of the three signal candle placeholders a flame mesh whose height can be set by a later spec through a documented `setFlameHeight(name, normalised)` function.
8. THE Floor 2 Floor SHALL place a Trigger_Zone named `ouija-zone` extending 1.2 metres beyond the `ouija-table` footprint.
9. THE Floor 2 Floor SHALL place a Door Placeholder_Block named `finale-door` in the locked state, with the locked prompt "The way is sealed".
10. THE Floor 2 Floor SHALL declare a spawn point at the entrance door facing the `ouija-table`.
11. THE Floor 2 Floor SHALL build no IODA data handling, no verdict logic and no card-placement logic.

### Requirement 10: Greybox Finale (Operating Theater)

**User Story:** As a level designer, I want a walkable Operating Theater greybox with the monster, racks, CRT, lectern and lever, so that the BGP and RPKI puzzle can be attached later.

#### Acceptance Criteria

1. THE Finale Floor SHALL build a tiled operating theater room of 14 metres by 12 metres with a ceiling height of 4 metres, using bone and verdigris copper Palette colours for walls and floor.
2. THE Finale Floor SHALL place a Placeholder_Block named `operating-table` at the centre of the room with a Collider.
3. THE Finale Floor SHALL place a Placeholder_Block named `monster` on the `operating-table` as a Hero_Prop, sized to a body of about 2 metres length.
4. THE Finale Floor SHALL place server rack placeholders along two walls as one `InstancedMesh`, and place one cable placeholder from each rack to the `monster` chest as a second `InstancedMesh`.
5. THE Finale Floor SHALL place a Placeholder_Block named `crt-oscilloscope` against a wall with a flat screen face as a Hero_Prop.
6. THE Finale Floor SHALL place a Placeholder_Block named `lectern` with a Placeholder_Block named `grimoire` on top, and register the `grimoire` as an Interactable with the prompt text "Open the Grimoire".
7. THE Finale Floor SHALL place a Placeholder_Block named `exorcism-lever` on a wall as a Hero_Prop and as an Interactable named `exorcism-lever` with the prompt text "Pull the lever".
8. THE Finale Floor SHALL place a Trigger_Zone named `lectern-zone` around the `lectern` and a Trigger_Zone named `lever-zone` around the `exorcism-lever`.
8a. THE Finale Floor SHALL have no exit Door. WHEN the `exorcism-lever` Interactable is activated, THE Finale Floor SHALL fire `game-complete` through the Scene_Manager. This behaviour is a stub that the later Finale spec replaces with the real exorcism.
9. THE Finale Floor SHALL animate the `monster` chest with a slow scale pulse driven by the Stop_Motion_Clock and not by any telemetry.
10. THE Finale Floor SHALL declare a spawn point at the entrance door facing the `operating-table`.
11. THE Finale Floor SHALL build no RIS Live subscription, no RPKI data handling, no Grimoire overlay and no lever logic beyond the `game-complete` stub of criterion 8a.

### Requirement 11: Doors between floors

**User Story:** As a player, I want doors that lead to the next floor, so that the manor feels like one connected building.

#### Acceptance Criteria

1. THE Engine SHALL define the floor order as `prologue`, `floor1`, `floor2`, `finale`.
2. THE Engine SHALL provide a Door API with `lock()`, `unlock()` and `isLocked()` for each Door Placeholder_Block, and each Door SHALL start in the locked state unless a developer flag overrides it.
3. WHEN a Door is unlocked, THE Floor SHALL play an opening animation lasting between 0.5 and 1.5 seconds, using the Stop_Motion_Clock, and SHALL remove the Door blocking Collider at the end of the animation.
4. WHEN the player enters the Trigger_Zone of an unlocked exit Door, THE Scene_Manager SHALL fade the screen to black over 0.4 seconds, call `goTo` with the next floor id in the floor order, and fade back in over 0.4 seconds.
5. WHEN the `exorcism-lever` stub of Requirement 10 fires on the last floor, THE Scene_Manager SHALL dispatch a `game-complete` event and SHALL not call `goTo`.
6. WHILE a floor transition is in progress, THE Controller SHALL ignore movement and interact input.
7. THE Engine SHALL expose a developer-only function `unlockAllDoors()` that unlocks every Door in the mounted Floor, available only in development builds and through the debug overlay.
8. WHEN the Floor 1 Floor is mounted, THE Floor 1 Floor SHALL treat `target-door-a`, `target-door-b` and `target-door-c` as exit Doors to `floor2`, in the unlocked state, because the corridor choice is scored by a later spec and not gated.

### Requirement 12: GLB loader with lazy Draco and placeholder swap

**User Story:** As an artist, I want to drop a `.glb` file into the props folder and see it replace the grey block, so that the art pass needs no code changes.

#### Acceptance Criteria

1. THE GLB_Loader SHALL load `.glb` files with `GLTFLoader` configured with a `DRACOLoader` whose decoder path points to a folder of Draco decoder files served from `public/draco/`.
2. THE GLB_Loader SHALL create the `DRACOLoader` instance on the first `.glb` request and not at Engine start.
3. THE GLB_Loader SHALL load the `.glb` files of a Floor only after that Floor is mounted and SHALL not request `.glb` files of any other Floor.
4. WHEN a Floor is mounted, THE GLB_Loader SHALL attempt to load `public/assets/props/<Prop_Name>.glb` for every Placeholder_Block registered by that Floor.
5. WHEN a `.glb` loads successfully for a Prop_Name, THE GLB_Loader SHALL replace the Placeholder_Block with the loaded model at the same position, rotation and uniform scale, fitting the model into the placeholder's bounding box.
6. WHEN a placeholder is replaced, THE GLB_Loader SHALL dispose the placeholder geometry and keep the Interactable and Trigger_Zone registrations unchanged, so that the swapped prop remains interactive.
7. IF a `.glb` file is missing (HTTP 404), cannot be fetched or cannot be parsed, THEN THE GLB_Loader SHALL keep the Placeholder_Block, log one console warning naming the Prop_Name, and continue without throwing.
8. IF the dev server returns an HTML page with a success status for a missing `.glb` path, THEN THE GLB_Loader SHALL treat the response as a parse failure and keep the Placeholder_Block.
9. WHEN a Floor is disposed while a `.glb` request is still in flight, THE GLB_Loader SHALL abort or ignore the result, and SHALL dispose the loaded model without adding it to the scene.
10. WHEN a Floor is disposed, THE GLB_Loader SHALL dispose every geometry, material and texture of the loaded models of that Floor.
11. WHEN a loaded model carries materials that are not Clay_Materials, THE GLB_Loader SHALL keep the model's textures and SHALL replace each material with a Clay_Material that uses the original base colour map.
12. THE GLB_Loader SHALL set `castShadow` on the loaded model only when the replaced placeholder was flagged as a Hero_Prop.
13. THE GLB_Loader SHALL limit concurrent `.glb` requests to 2.
14. THE GLB_Loader SHALL expose a `swap(propName, object3d)` function so that tests and later specs can swap in a model without a network request.
15. THE project SHALL include a script or documented step that copies the Draco decoder files from the installed `three` package into `public/draco/`.
16. WHEN the engine mounts a Floor with no `.glb` files present in `public/assets/props/`, THE Engine SHALL show the full greybox with no errors in the console other than the warnings in criterion 7.

### Requirement 13: Debug overlay

**User Story:** As a developer, I want an overlay that shows FPS, draw calls and the current floor, so that I can see performance problems early.

#### Acceptance Criteria

1. WHEN the player presses F3, THE Debug_Overlay SHALL toggle its visibility and SHALL prevent the browser default action for F3.
2. THE Debug_Overlay SHALL be hidden at Engine start.
3. WHILE the Debug_Overlay is visible, THE Debug_Overlay SHALL display the frames per second averaged over the last 30 frames, the Draw_Call_Count, and the current floor id.
4. WHILE the Debug_Overlay is visible, THE Debug_Overlay SHALL update its text no more than 4 times per second.
5. WHILE the Debug_Overlay is visible, THE Debug_Overlay SHALL display `renderer.info.memory.geometries`, `renderer.info.memory.textures` and the triangle count.
6. WHILE the Debug_Overlay is hidden, THE Debug_Overlay SHALL perform no DOM updates and no per-frame string formatting.
7. IF the average frames per second falls below 55, THEN THE Debug_Overlay SHALL show the FPS value with a text marker "LOW" in addition to any colour.
8. WHILE the Debug_Overlay is visible, THE Debug_Overlay SHALL display the count of registered Colliders, Interactables and Trigger_Zones.
9. THE Debug_Overlay SHALL provide buttons for jumping to each of the four floors and for `unlockAllDoors()`, in development builds.
10. WHEN the player presses F3 while pointer lock is active, THE Engine SHALL keep the pointer lock active.
11. THE Debug_Overlay SHALL set `pointer-events` to none on its text region so that it does not block clicks on the canvas.
12. THE Debug_Overlay SHALL contain no telemetry values and SHALL not display provenance badges, because it shows only engine statistics.

### Requirement 14: Performance budget

**User Story:** As a player on a mid-range laptop, I want a steady 60 FPS, so that walking does not cause motion sickness.

#### Acceptance Criteria

1. WHILE any greybox Floor is mounted and the player stands at its spawn point, THE Engine SHALL render with a Draw_Call_Count of 80 or fewer.
2. WHILE any greybox Floor is mounted, THE Engine SHALL render with 150 000 or fewer triangles in view.
3. THE Engine SHALL use `InstancedMesh` for repeated greybox objects: candles, hanging cables, lanterns and server racks.
4. THE Engine SHALL create each shared geometry and each Clay_Material at most once per Floor and reuse them across meshes.
5. WHEN a Floor is mounted on a Mid_Range_Laptop, THE Engine SHALL sustain an average of at least 58 frames per second over 10 seconds of walking, measured with the Debug_Overlay.
6. THE Engine SHALL use no more than 3 distinct texture instances per mounted greybox Floor, including the shared bump map.
7. WHEN a Floor mount takes longer than 500 milliseconds, THE Engine SHALL log the mount duration to the console in development builds.
8. THE Engine SHALL allocate no new `Vector3`, `Box3` or array objects per frame in the Controller update, the interaction ray cast and the render loop, by reusing scratch objects.

### Requirement 15: Zero fake telemetry and accessibility in the greybox

**User Story:** As a maintainer, I want the greybox to show no invented data and to be readable, so that the later specs start from a truthful base.

#### Acceptance Criteria

1. THE Engine SHALL contain no `Math.random()` call anywhere in `src/engine/` and `src/floors/`, except in visual noise code explicitly commented as such (clay grain).
2. THE Floors SHALL show no number, ASN, prefix, RTT, percentage or other telemetry value in the greybox.
3. THE Engine SHALL expose any visual placeholder text (such as door prompts) as plain strings defined in one constants file, so that the later art and voice passes can edit them in one place.
4. THE Engine SHALL show every locked-door and interact prompt as readable text of at least 20 CSS pixels in height.
5. WHERE the browser reports `prefers-reduced-motion: reduce`, THE Engine SHALL disable the door opening animation duration by setting it to 0.1 seconds and SHALL disable the monster chest pulse.

### Requirement 16: Testing and verification

**User Story:** As a maintainer, I want tests for the logic that does not need a GPU, so that regressions are caught without opening a browser.

#### Acceptance Criteria

1. THE project SHALL include unit and property-based tests, using Vitest and fast-check, for `getStopMotionTime` covering the step-bound, idempotence and monotonic properties of Requirement 5.
2. THE project SHALL include property-based tests for the circle-versus-box collision resolver covering the no-tunnelling invariant of Requirement 3, with random box layouts, start positions and movement vectors.
3. THE project SHALL include a test showing that the diagonal movement vector has the same length as the straight movement vector (Requirement 3.4).
4. THE project SHALL include a test for the sensitivity setting covering the default, out-of-range values, non-numeric stored values and a throwing `localStorage` (Requirement 3.11 to 3.15).
5. THE project SHALL include a test that `createClayMaterial` called 100 times creates exactly one bump map texture (Requirement 5.4).
6. THE project SHALL include a test, using a recorded or stubbed `WebGLRenderer.info` and counted `dispose` calls on geometries, materials and textures, showing that every Floor releases everything it created (Requirement 2.3 and 2.7).
7. THE project SHALL include a test that every Prop_Name used by the four Floors is unique within its Floor and matches the pattern of lower-case letters, digits and hyphens.
8. THE project SHALL include a test that the four Floor layouts match the room dimensions, spawn points and named prop lists in Requirements 7 to 10, using layout data that does not require WebGL.
9. THE project SHALL include a test of the GLB_Loader swap, missing-file and HTML-response-as-404 paths, using stubbed loaders (Requirement 12.5 to 12.9).
10. THE project SHALL include a test that `tsc --noEmit` passes with TypeScript strict mode and no use of `any` in `src/engine/` and `src/floors/`.
11. THE project SHALL describe the manual 60 FPS check on a Mid_Range_Laptop in `docs/PROGRESS.md` when the spec is implemented.
12. THE project SHALL include a test that a stalled frame, with a frame delta time far above 50 ms, never moves the player through a Collider (Requirement 3.19).
