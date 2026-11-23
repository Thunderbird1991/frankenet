# FRANKENET build progress

## Setup (done Nov 15)
- Repo: github.com/Thunderbird1991/frankenet (private until ~Dec 1, MIT license, Node .gitignore)
- Local: Documents\Projects\frankenet, Kiro IDE, Kiro Pro (Auto model; Opus/Sonnet 5.x not offered in this region)
- Devpost draft created: name, elevator pitch, placeholder story.
- Credits (Nov 22 23:41): Nov plan 516 used up; bonus trial 327.35/500 used (~173 left); 1,000 from Dec 1; hackathon 4,000 requested (ID verification done Nov 17), waiting.
- Kiro modes: build in "Default"; "Quick Spec" for lean specs; custom agent "frankenet-lead".
- Steering: product, network-accuracy, art-style, threejs-conventions, workflow. Hook spec-readme-sync disabled until README has Features / How Kiro was used sections.

## Credit saving rule (Nov 22)
- Kiro only for logic and new features. CSS/layout nudges done by hand (Net + Claude chat), zero Kiro credits.
- Kiro prompts: short, point to one doc section, limit files, "no new tests, no refactor, run npm test once, 3 line summary", fresh chat per task.

## Data layer spec (.kiro/specs/data-layer)
- P0 complete (P0-1 to P0-24): types, fetchJson, cache, bundled loaders, resolveTelemetry, ASN/CIDR/domain normalizers, T568B validator, property tests incl. IPv6 oracle, RIPEstat RPKI adapter, barrel, boundaries test.
- P1 RIS Live done (P1-11 to P1-14): live stream, 4 pulses/s throttle, replay sample, immediate replay on failure with background reconnect, stall watchdog, AS_SET + AS0 (RFC 7607) handling.
- State at Nov 15 23:08: 384 tests passing, typecheck clean, build OK, audit 9/9 green.
- Remaining P1: Globalping + hop ASN (P1-1 to P1-7), IODA + proxy (P1-8 to P1-10b), capture-fixtures finish (P1-15), Facebook ghost (P1-16 to P1-19), checkpoint P1-20. P2 Radar only after a token exists.

## Decisions made
- IPv4-mapped IPv6 prints as ::ffff:192.0.2.1 (RFC 5952 s5); other addresses pure hex.
- Only RIPEstat Invalid counts as RFC 6811. Radar hijack = "Cloudflare hijack detection".
- Globalping returns all probe results (Floor 1 needs one corridor per probe).
- Facebook 2021 ghost built from RIPEstat + IODA signals; which floor uses it decided in Floor 2 spec.
- Doctor rule 3 redesigned (decided 2026-11-23, Floor 2 spec, option A depth split): rule 1 now needs a BGP drop under 90%, and rule 3 has a second branch "routes gone" (BGP drop 90% or more with probing down over 50%), because withdrawn routes also kill probing. The 90% value is a placeholder, to be checked against a real two-signal event after capture (see docs/AGENT_CATCHES.md). Steering network-accuracy.md and the section 7 hint lines of the storyboard are updated.
- Deferred to UI/Doctor specs: never guess a cause for RPKI "unspecified" invalids.
- docs/AGENT_CATCHES.md logs real bugs caught by the custom reviewer agents (write-up material).

## Next (old, Nov 15, done)
1. ~~Copy FRANKENET_UI_Assets.zip public/ folder into the repo and commit.~~
2. ~~Create spec ui-kit-and-title.~~
3. ~~Finale spec.~~ See current plan at the end of this file.

## Engine and greybox spec (.kiro/specs/engine-and-greybox)

### What was built
- `src/engine/`: config (one frozen `CONFIG`), palette, strings, seeded prng, typed events, stop-motion clock, movement and swept collision, sensitivity store, controller (PointerLockControls), interaction ray cast, HUD state and view, clay material with one shared bump map, lighting rig with stepped flicker, floor scope and registry, scene manager, doors and fade transitions, GLB loader with lazy Draco, debug overlay (F3), renderer wrapper, engine loop.
- `src/floors/`: four greybox floors (prologue, floor1, floor2, finale), shared block builders, floor registry (`FLOORS`).
- Tests: about 580, including property tests for Properties 1 to 21 of the design.
- `scripts/copy-draco.mjs` copies the Draco decoder into `public/draco/` (`npm run copy:draco`, runs before `dev` and `build`).

### Decisions
- D1: `getStopMotionTime` returns 0 for NaN, negative and infinite input.
- D2: crosshair and prompt hide when pointer lock is lost and return when it is regained. No stored state.
- D3: default clay colour is bone `#d9cfb8`. Candle flicker factor stays within 0.8 to 1.2.
- D4: every tuning value lives in `src/engine/config.ts`. Tests read the config.
- D5: frame delta is clamped to `CONFIG.player.maxDelta` before any movement.
- D6: `getStopMotionTime` uses an epsilon snap so it is idempotent for every float.

### Design differences (design section 1.2)
- The bump map is built from a byte array (`generateBumpBytes`), not a canvas, so it is seeded and testable in node.
- The stop-motion function uses the epsilon snap, so the step-bound test uses a tolerance of 1e-9.
- The Finale has no exit door. The `exorcism-lever` fires `game-complete` through the scene manager (stub).
- Shadow casters: the cold rim spot light, plus at most one candle chosen by the floor. Hero props only.
- Layout tests are one file per floor.

### Changes made after the first design
- A failed floor mount remounts the previous floor. If that also fails the current floor id is `null` (requirement 2.9 updated).
- `crypt-door` and `finale-door` have exit zones (`crypt-door-zone`, `finale-door-zone`). With `?unlock=1` in a dev build the player can walk prologue, floor1, floor2, finale in one run. Tested in `floors.chain.test.ts`.
- The scene manager calls `renderer.compile` right after a mount, so the fade-in does not show a shader compile stall.
- `FloorScope` disposes `InstancedMesh` buffers. The lighting rig counts floor-registered lights against the 8 point light limit and skips flicker work between stop-motion ticks.

### Manual checks (fill in the results by hand)
Run `npm run dev`, press F3 for the overlay.

| Check | Result |
|---|---|
| Click the canvas: pointer lock starts, crosshair shows, system cursor hidden | |
| Press `Esc`: crosshair and prompt hide, "Click to enter" shows. Click again: crosshair returns | |
| Walk all four floors (`?unlock=1` for the locked doors), no wall clipping, no falling through | |
| F3 overlay opens and closes, pointer lock stays active | |
| Draw calls, triangles, geometries and textures per floor (write them below) | |
| 10 second walk on a Mid_Range_Laptop: average FPS (target 58 or above) | |
| Resize the window: no stretch, sharp image | |
| Hide the tab and come back: no jump in movement, loop resumes | |
| Drop a `.glb` named after a prop (for example `heart-machine.glb`) into `public/assets/props/`: it replaces the grey block, still interactive, castShadow only for hero props | |
| No `.glb` files present: greybox shows, console has only per-prop warnings | |
| Reduced motion (OS setting): doors open in 0.1 s, the monster chest does not pulse | |

Per floor numbers (fill in): 

| Floor | Draw calls | Triangles | Geometries | Textures | Average FPS |
|---|---|---|---|---|---|
| prologue | | | | | |
| floor1 | | | | | |
| floor2 | | | | | |
| finale | | | | | |

### Known issues
- The rim spot light shadow map is always on (1024 by 1024), even on floors where one hero prop needs it. Measure before changing.
- Eight real point lights per floor is the requirement 6.4 limit. If the FPS check fails, lower `CONFIG.lighting.maxPointLights` first.
- Lit candles have no visible flame mesh. Only candles beyond the light budget get an emissive flame. Art pass.

### Open item
- The later Finale spec replaces the `exorcism-lever` `game-complete` stub with the real exorcism.

## UI kit and title spec (.kiro/specs/ui-kit-and-title)

### What was built
- `src/ui/`: app shell (`app.ts`), screen state machine and `?tour=1` parser (`screenState.ts`), START/QUIT flow with ports (`flow.ts`), clay button (state logic in `button.ts`, DOM in `clayButton.ts`), clay smear (geometry in `smear.ts`, DOM in `claySmear.ts`, implements the engine `Fader`), subtitle bar (`subtitles.ts`, `subtitleBar.ts`), settings (`settings.ts`, `screens/settingsPanel.ts`), data-mode monitor and badge (`dataMode.ts`, `screens/dataModeBadge.ts`), asset paths and preload counter (`assets.ts`), config, strings and theme.
- Screens: loading (boot and game), title, placeholder for "Is your network possessed?", farewell, game overlay (subtitles and an in-game SETTINGS button).
- Small engine seams: `src/engine/storage.ts` (`safeLocalStorage`), and optional `sensitivity`, `fader` and `onWebglUnavailable` in `EngineOptions`. The old defaults are unchanged.
- The engine is created when START EXORCISM is pressed. `src/main.ts` now starts the `App`.
- Tests: about 110 new, including Properties 1 to 13 of the design.

### Decisions
- U1 engine created at START. U2 cursor hotspot 8,1 (measured from the processed PNG, storyboard updated). U3 Judge Tour in state only, plus `?tour=1` at load. U4 reduce flashing defaults to the OS reduced-motion setting. U5 data-mode badge from one live-first RIPEstat call (`CHECKING` and `NO DATA` are the two extra texts). U6 charcoal clay `#1c1a1f` is in the art-style steering. U7 smear: 0.4 s cover, swap, 0.4 s reveal, `clip-path` polygons, also the floor-to-floor fader. U8 buttons activate on the native `click`. U9 one `SensitivityStore`. U10 in-game SETTINGS button while pointer lock is off. U11 flow tested through ports. U12 no web font bundled, system stacks.
- A pause menu with Return to title comes in a later spec. Until then, reload the page to get back to the title.
- The intro cutscene will go in `EngineGameHost.start` (the one seam) before the Prologue mounts.

### Manual checks (fill in the results by hand)
Run `npm run dev`.

| Check | Result |
|---|---|
| Title at 1280 wide: the 1280 backdrop is downloaded (Network tab). At 1920: the 1920 file | |
| Title backdrop zooms about 2% over 30 seconds, in visible steps. No zoom with reduced motion | |
| Three buttons in order, START at most 420 px wide, all fully visible at 1024 by 600 | |
| Hover shows the hover image and grows 4%. Press shows the pressed image. Release outside does not start anything | |
| Tab-only run: START, POSSESSED, QUIT, Judge Tour, SETTINGS, with a visible amber focus ring and the hover image | |
| Hand cursor: the fingertip is the click point (hotspot 8,1). The cursor is hidden while walking with pointer lock | |
| Judge Tour switch shows ON or OFF as text. `?tour=1` opens with it ON | |
| Data-mode badge: CHECKING first, then LIVE with the network on. CACHED or GHOST when the live call fails. NO DATA when nothing is available. Tooltip shows source and capture time | |
| Smear: 0.8 s wipe, stepped, with an amber edge and no plain fade. Between START and the loading screen, and between the Prologue and Floor 1 | |
| START EXORCISM: loading screen, then the Prologue with "Click to enter". Without WebGL: back on the title with a notice | |
| IS YOUR NETWORK POSSESSED?: placeholder screen, BACK returns | |
| QUIT: "The Doctor will wait." on black for 2 seconds, then the title. The tab stays open | |
| Settings dialog: focus moves in, Tab stays inside, Escape closes, focus returns. Sensitivity change applies in the game on the next mouse move | |
| In the game press Esc: SETTINGS button shows. Click the canvas: it hides | |
| Subtitles: 2 lines at most, at least 20 px, readable. Off in settings: nothing shows | |
| Reduce flashing: the setting is saved and the class `fn-reduce-flashing` is on `<html>` | |
| Reduced motion (OS setting): no title zoom, static loading dots, shorter smear halves | |

### Known issues and open items
- Missing art: the clay hourglass (loading), `btn-plate-blank.png` and a cracked disabled look. CSS fallbacks are in place. The blank plate is picked up automatically when the file is added to `public/assets/ui/`.
- The adapters barrel pulls the bundled snapshot data into the main bundle (about 200 kB in a separate chunk). Check the title load time on a slow connection.
- The in-game HUD frame (floor name, data badge in the corner, heart health) is not part of this spec. The badge and subtitle components are reusable for it.

## Title and boot redo (polish pass 1 of 5, Nov 22)

Spec: `docs/TITLE_REDO.md` (single source of truth). This supersedes parts of the UI kit spec above: U2 (hotspot is now near 2,1 on the new clay cursor), U12 (web fonts are now bundled), the hover/pressed images (now CSS only), and the title manual checks about hover images and the 1280/1920 backdrops.

### What was built
- Boot screen: pure black, emblem reveal video `bg/boot-reveal.webm/.mp4`, then "Click to enter" ("Tap to enter" on touch) in Chewy. Reveal plays once (localStorage), skipped on repeat visits; any key skips; the enter click unlocks audio; `?tour=1` skips boot.
- Title: storm loop video `bg/title-storm-loop.webm/.mp4` (poster `title-storm-poster.jpg` when flashing is off or the video fails), dark left vignette.
- Layout v3 in `src/ui/style.css`: logo + tagline + 3 buttons in a viewport column (left 6vw, sized by min(vw, vh) so it always fits); Judge Tour wooden sign hangs on the mansion gate on a 16:9 cover stage (left 77%, top 76%), ON/OFF toggle under it; gear bottom-left; data badge image top-right.
- Logo `ui/sign-frankenet.webp` (monster gripping wooden sign) with a CSS heartbeat (double pulse every 2.4 s, faint green glow).
- Buttons `ui/btn-start.webp`, `btn-possessed.webp`, `btn-quit.webp` (clay-lettered images), same width, CSS hover/pressed/disabled, shared `fn-clay-nudge` wobble on hover (also on the Judge sign). Focus only on :focus-visible as a drop-shadow glow.
- Badges `ui/badge-live.webp`, `badge-cached.webp`, `badge-ghost.webp`. Cursor `ui/cursor-hand.png` (64) + `cursor-hand-large.png` (256), new clay hand pointing top-left.
- Fonts via Fontsource: Creepster (--font-horror), Chewy (--font-clay), Inter (--font-body), JetBrains Mono (--font-mono). Clay text CSS + `#clay-lumpy` SVG filter in index.html.
- Favicon from `brand/emblem.png`.
- Old `btn-*-hover.png` / `btn-*-pressed.png` deleted.

### Assets and sizes
- ui images are .webp (ffmpeg libwebp, yuva420p, quality 85; buttons/signs 1000 px, badges 400 px): about 0.5 MB total.
- Storm loop mp4 1.9 MB / webm 1.4 MB, backdrop 0.2 MB, boot reveal mp4 1.9 MB / webm 1.4 MB.
- Masters stay in Downloads; only compressed files are in the repo.

### Decisions
- T1 Two logos: wooden monster sign on the title (static position, heartbeat only); round heart emblem for boot, favicon, social card, YouTube, Autopsy stamp.
- T2 Main menu labels are sculpted clay letters in the images; the blank plate component stays for dynamic labels (Retry, Back, Copy config).
- T3 Only the storm video moves in the background; logo pulses; buttons react only on hover.
- T4 Art pipeline: Google Flow (Nano Banana) with Net's clay base prompt, 16:9 on flat gray, reference image for matching sets, Photoshop background removal, ffmpeg to webp/mp4/webm.

### Still to make
- `bg/boot-heartbeat.webm/.mp4` loop (optional), `ui/icon-gear.png` (inline SVG gear for now), `ui/btn-plate-blank.png` (bg removed).

### Manual checks (fill in by hand)
| Check | Result |
|---|---|
| First visit: boot reveal plays, "Click to enter" fades in, click goes to the title with sound | |
| Reload: reveal skipped | |
| `?tour=1`: no boot screen | |
| Title at a wide short window and at 1920x1080: menu fully visible, no scrollbar | |
| Judge sign sits on the gate, OFF/ON fully visible | |
| Hover each button and the Judge sign: same clay wobble | |
| Logo heartbeat visible; off with reduced motion | |
| Tab only: soft orange glow follows the clay shape, no square box | |
| Flashing off in Settings: poster instead of the storm video | |

## Finale gameplay spec (.kiro/specs/finale-gameplay)

### What was built
- `src/floors/finale/` (pure logic): `config`, `strings`, `format` (Token_Guard), `phase` (phase machine and `calmExit`), `possession`, `candidateRules` (the one copy of the routable check, dedupe key and queue), `finder`, `rateMeter`, `ledger`, `snapshot`, `session`, `rank`, `autopsy`, `ticker`, `dawn`, `trace`, `glow`, `tourScript`, `layout`, `deps`, `controller`. Three.js only in `visuals.ts` and `index.ts`.
- `src/ui/finale/` (DOM, takes `doc`): `finaleUi`, `finaleHud`, `grimoire`, `streamBadge`, `badEnding`, `dawnEnding`, `autopsyScreen`, `unavailablePanel`, `modeMark`, `announcer`, `focusTrap`.
- Engine and UI seams: hold tracker and hold events (`src/engine/hold.ts`), lighting moods, fade and flash mode, engine `pause`/`resume`/`unmountFloor`, `SceneManager.unmountCurrent`, `HudView.setHidden`, `return-to-title` and `open-possessed` screen actions, `BadgeState` `detail`, extra adapter exports (`createRisLiveStream`, `parseRisUpdate` and friends).
- Source rules: `src/engine/__tests__/sourceRules.test.ts` now has an explicit finale scan (Property 12): no `Math.random`, no `any`, no sentence-like string literal and no strings.ts text outside the strings modules. The scanner is also tested on small sample strings, so it fails if `Math.random` appears.

### Beacon capture decision (design F28)
- The first search listened to RIS Live for 900 s and checked every candidate with RIPEstat: 0 Invalid in 872 calls. A live Possession is rare, so the bundled capture is the expected path.
- The bundled Possession is the RIPE NCC RPKI test beacon 93.175.147.0/24, captured from RIPEstat only (looking-glass for the observed origin, then rpki-validation for that origin) by `npm run invalid:capture` (`scripts/capture-invalid.ts`, run with `tsx`).
- Capture of 2026-11-18: observed origin AS12654 (48 collector peers), ROA AS196615, state `invalid_asn`. File: `data/cache/finale/2026-11-18T13-25-32-113Z__finale-possession-beacon-invalid-asn.json`.
- Only `invalid_asn` is bundled. `invalid_length` is optional and comes only from live finds.
- The Grimoire footer and the Doctor line `possession.beacon` say it is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement, whenever the beacon snapshot is used.
- Node fix: the capture scripts call `net.setDefaultAutoSelectFamilyAttemptTimeout(1000)`, because Node's 250 ms happy-eyeballs default failed on the path to stat.ripe.net (same line in `capture-fixtures.mjs` and `capture-ghosts.mjs`).

### Open items of the design
- The storyboard marking step (tap the fake ASN or prefix) is out of scope. The seal choice is the only answer input.
- The Judge Tour uses the bundled capture, makes no RIPEstat call and still runs the RIS stream. It has no calm phase, 8 s minimum, finder or calm lines. It compresses the dawn by half.
- A retry keeps the Possession, the Mistakes and the run time, and skips the search, calm lines and 8 s minimum. `restartSearch()` has no minimum either.
- The success HUD says `ROUTE REJECTED BY ROV` and states the announcement is still Invalid (Cursed), instead of the storyboard text.
- Minimum calm: the possession starts at the later of 8 s after mount and the finder settling (at most 30 s). A live Invalid before 8 s is held, an early give-up waits until 8 s.
- Requirement 7.8 is met by the Grimoire footer and the sentence after the exorcism line. Please confirm.
- When no ROA has the wanted verdict, the Grimoire shows the first real ROA of the list.
- `BundledLoader.find` returns only the newest file per name, so an invalid newest file is skipped without trying older ones.
- The bad ending uses the CSS stand-in `fn-finale-map` until a clay world-map asset exists (listed in `public/assets/ASSETS.md`).
- No sound and no SHARE button. Rank thresholds are placeholders for a play test.

### Optional tasks skipped (marked `*` in tasks.md)
2.14 CalmLineScheduler, 2.15 calm line test, 5.2 hold tracker tests, 5.4 mood and flash tests, 5.7 screen state and flow tests, 6.2 phase machine test, 6.4 rank and run time tests, 6.7 dawn and tour tests, 6.9 controller flow tests, 6.10 pulse pipeline test, 7.3 glow and trace tests, 8.8 UI example tests, 9.3 Judge Tour test. Check tasks.md for which of these were later written.

### Deviations reported during execution
- No `CalmLineScheduler` (2.14 skipped): the calm lines are inline in the controller.
- The finder gives up when `buildPossession` returns null for an otherwise accepted result.
- The Judge Tour SKIP button is wired into the controller and the tour script.
- Pointer lock is exited when an overlay (Grimoire, bad ending, Autopsy) opens.
- Escape works inside the Judge Tour.

### Manual checks (requirement 18.7, fill in the results by hand)
Run `npm run dev`, open the Finale (`?unlock=1` walks the floors). Leave measured results blank.

| Check | Steps | Expected | Result |
|---|---|---|---|
| Live run | Enter the Finale with the network on. Watch up to 30 s. | The monster breathes with the live updates. If a Possession is found within 30 s, the Grimoire shows live data with `LIVE_STREAM` badges. Otherwise it falls back to the bundled capture. | |
| Bundled beacon run | Block the network or wait for the 30 s give-up. Open the Grimoire. | The Possession is 93.175.147.0/24, origin AS12654, ROA AS196615, cause unauthorized origin ASN. The Grimoire footer and the Doctor line say it is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement. Badge shows `CACHED_SNAPSHOT`. | |
| Three wrong tries | Choose the wrong seal or cause three times. | After the third Mistake the lights go out and the bad ending shows with the CSS map stand-in. TRY THE FINALE AGAIN restarts and keeps the Possession. | |
| Correct try | Hold the lever 2 s after the right answer. | The exorcism plays, the HUD says `ROUTE REJECTED BY ROV`, the Doctor says the route is still Invalid (Cursed). | |
| The dawn | Watch after the exorcism. | Letters, cues and the sign appear on the dawn timeline, ticker fills, no flashing beyond the budget. | |
| The Autopsy | Let the dawn finish. | Report lists every ledger source with its badge, the Mistakes, rank and run time. Focus is trapped in the panel. | |
| TITLE then fresh START | Press TITLE in the Autopsy, then START EXORCISM. | Title shows, a new run starts at the Prologue, no stale Mistakes or ledger. | |
| Judge Tour | Turn on the Judge Tour (or `?tour=1`) and start. | Runs to the Autopsy in 25 s plus or minus 5, 0 Mistakes, no RIPEstat call. SKIP reaches the Autopsy at once. | |
| Reduce flashing | Turn on Reduce flashing in Settings, rerun the possession and dawn. | Light changes use the pulse mode, no strobe, the glow does not change direction more than 3 times per second. | |
| Keyboard-only Grimoire | Open and read the Grimoire with Tab, Enter and Escape only. | Every page and the seal choice are reachable, a visible focus ring shows, Escape closes and focus returns. | |

## Floor 1 gameplay spec (.kiro/specs/floor1-gameplay), tasks 10 to 12

- Done: `tourScript.ts` (pure Judge Tour timeline: 2 s hall pause, 15 s from flight start, first Fastest_Corridor), controller `tick`/`tourPose` and the 8 s loading timeout, `createFloor1(deps)` registered in `src/ui/app.ts` through `src/ui/floor1Deps.ts`, Prologue `floor1Prefetch` wired to `prefetchTraceroute(TRACEROUTE_QUERY(DEFAULT_TARGET))`.
- Added `getBundledTraceroute` to `src/adapters/globalping.ts` (bundled snapshot only, enriched, CACHED_SNAPSHOT with the file's own `source` and `capturedAt`). Found by network-accuracy-reviewer: the first version built the telemetry object in the UI layer.
- Checkpoint 12: `npm run typecheck`, `npm test` and `npm run build` pass.
- Not verified in a browser: the tour camera flight (the floor writes `camera.position` each frame, the engine may fight it), the tour zone entry ending the floor, the hop cards and HUD, the loading timeout path, the real Prologue to Floor 1 prefetch join.
- Gap: when the tour loading timeout finds no bundled snapshot, the unavailable panel shows (Try again, Back to title). The "Finale continue path" of 9.4 is not implemented.
- Optional tests (2.2, 3.2, 4.3, 5.4 to 5.6, 6.2, 8.6 to 8.9, 10.3, 11.2) skipped.

## Status at Nov 22 23:41
- npm test: 843 tests passing (79 files). Doctor line "lower than the hop before it" reworded Nov 22 (strings.ts + requirement 8.4); STORYBOARD section 6 updated to match.

## Plan
Next: Prologue (Cable Crypt) art + polish pass 2, same approach (assets first, one tight Kiro prompt).
Before Dec 1 (~173 bonus): Prologue polish, Floor 1 browser checks and fixes, Kiro powers, MCP server.
From Dec 1 (1,000): Floor 2 (IODA + ghost), Possessed mode (simple), textures + instanced props, polish batch, sounds, hooks, CLI, judge agent, README, video, write-up, submit by Dec 4 (deadline Dec 5 06:00 SGT).
