# FRANKENET build progress

## Setup (done Nov 15)
- Repo: github.com/Thunderbird1991/frankenet (private until ~Dec 1, MIT license, Node .gitignore)
- Local: Documents\Projects\frankenet, Kiro IDE, Kiro Pro (Auto model; Opus/Sonnet 5.x not offered in this region)
- Devpost draft created: name, elevator pitch, placeholder story. Hackathon 4,000 credit request still to do (deadline Dec 1).
- Steering: product, network-accuracy, art-style, threejs-conventions, workflow. Hook spec-readme-sync disabled until README has Features / How Kiro was used sections.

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
- Known issue for Floor 2 spec: Doctor rule 3 (BGP drop with probing up) rarely fires because withdrawn routes also kill probing. Redesign the rule there.
- Deferred to UI/Doctor specs: never guess a cause for RPKI "unspecified" invalids.
- docs/AGENT_CATCHES.md logs real bugs caught by the custom reviewer agents (write-up material).

## Next
1. Copy FRANKENET_UI_Assets.zip public/ folder into the repo and commit.
2. Create spec ui-kit-and-title (prompt is in the chat of Nov 15).
3. Then Finale spec (needs RIS Live + RPKI, both done).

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
