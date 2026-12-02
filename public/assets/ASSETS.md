# FRANKENET UI assets

Prepared from the original clay renders. Backgrounds removed, buttons split, states generated.

## ui/
| File | Size | Use |
|---|---|---|
| btn-start.webp | | Title: START EXORCISM |
| btn-possessed.webp | | Title: IS YOUR NETWORK POSSESSED? |
| btn-quit.webp | | Title: QUIT |
| sign-frankenet.webp | | Title logo (static) |
| sign-judge-tour.webp | | Title: 90 SECOND JUDGE TOUR, with the ON/OFF toggle beside it |
| badge-live.webp, badge-cached.webp, badge-ghost.webp | | Title data badge, by data mode |
| cursor-hand.png | 64 x 64 | Menu cursor. CSS hotspot: x 3, y 1 (fingertip, measured from the alpha channel) |
| cursor-hand-large.png | 256 x 256 | Larger cursor source. Hotspot would be x 12, y 4. Not used yet |

Hover, pressed and disabled are CSS only (brightness 1.15 and scale 1.04, scaleY 0.95, desaturated). There are no -hover or -pressed files.
All three menu buttons render at the same width with height auto.

## bg/
| File | Use |
|---|---|
| boot-reveal.webm / .mp4 | Boot screen reveal, plays once on the first visit |
| boot-heartbeat.webm / .mp4 | Optional. Loops after the reveal while loading, only if the file exists |
| title-storm-loop.webm / .mp4 | Title backdrop loop |
| title-storm-poster.jpg | Title poster: shown when reduce flashing is on or the video fails |
| title-mansion-1920.jpg / -1280.jpg | Still backdrop (also used by the Finale dawn) |
| loading-mansion-1920.jpg / -1280.jpg | Loading screen and intro first shot (rainbow sign) |

Use the 1280 version on screens narrower than 1400 px.

## Fonts

Self hosted through Fontsource, loaded once in `src/main.ts`. CSS variables: `--font-horror` Creepster (SIL OFL), `--font-clay` Chewy (Apache 2.0), `--font-body` Inter (SIL OFL), `--font-mono` JetBrains Mono (SIL OFL).
The boot and title screens use these. Other screens still use the system stacks in `src/ui/theme.ts` until their polish pass. Never use a display font for telemetry numbers, IPs or ASNs.

## Picked up automatically when added

- `ui/btn-plate-blank.png`: the blank clay plate. Plate buttons (BACK, CLOSE, SETTINGS and later Retry, Copy config) use it as their background when it loads. Without it they use a CSS plate.

## Still needed (not in this pack)
1. A blank clay plate with no text, for buttons the code labels itself (Retry, Back, Copy config).
2. The 8 T568B strands as separate PNGs.
3. The heart machine for the Prologue.
4. A clay hourglass for the loading screen (a stepped CSS indicator of three clay dots stands in for it).
5. A cracked look for disabled buttons (disabled buttons are desaturated with CSS for now).
6. A clay world map for the Finale bad ending. Until it exists, the bad ending uses the CSS stand-in `fn-finale-map`.

## Optional Finale models (`public/assets/models/`)

The Finale builds every prop as a procedural clay model. If one of these files exists, it replaces the static part of that model. A missing file keeps the procedural model, with no error.

| File | Replaces | Fitted inside | Faces |
|---|---|---|---|
| `finale-server-rack.glb` | the ten wall racks (one loaded copy, drawn as instances) | 0.9 x 2.2 x 0.8 m | the room |
| `finale-crt-monitor.glb` | the CRT cabinet and tube | 1.0 x 1.6 x 0.6 m | +Z |
| `finale-lever-machine.glb` | the lever machine frame | 1.0 x 1.9 x 0.25 m | +Z |
| `finale-grimoire-pedestal.glb` | the pedestal and the closed book | 0.8 x 1.2 x 0.6 m | +Z |

Author the model facing +Z (the glTF default). The floor turns, scales (uniformly) and stands it on the floor. The lever arm and needles, the book cover, the CRT screen and the rack LEDs stay procedural on top of the model, so leave them out of the file.

## Optional Floor 2 models (`public/assets/models/`)

Floor 2 (Seance Ward) builds every prop as a procedural clay model. If one of these files exists, it replaces the static model. A missing file keeps the procedural model, with no error. Floor 2 also lists `ouija-table.glb`, `side-table.glb` and the other prop names through the engine's `public/assets/props/` loader, as before. `candles.glb` and `crypt-door.glb` in `public/assets/props/` belong to the Prologue. Floor 2's image art is listed under "Art integration" below.

| File | Replaces | Fitted inside | Faces |
|---|---|---|---|
| `floor2-ouija-table.glb` | the ouija table, its lettering and legs (the planchette, map plane and sign text stay procedural) | 3.0 x 0.9 x 2.0 m (width x height x depth), top at 0.9 m | +Z, toward the player |
| `floor2-side-table.glb` | the side table that holds the Tarot cards (the cards stay procedural) | 2.4 x 0.9 x 0.8 m, author it 2.4 wide and 0.8 deep, top at 0.9 m | +Z in the file, turned to face east into the room |
| `floor2-candle.glb` | the three signal candle bodies (one loaded copy, drawn as instances) | 0.12 x 0.5 x 0.12 m, wax top at 0.5 m | any, it is round |

Author the model facing +Z (the glTF default). The floor turns, scales (uniformly) and stands it on the floor. Leave the flame out of the candle file: the flame and its light stay procedural. Materials are replaced by clay materials, keeping the base colour map.
## Optional Prologue models (`public/assets/models/`)

The Prologue builds its room, crypt door, candles, hanging cables and workbench as procedural clay models, and swaps in the existing art when it loads (see below). The heart machine and the crypt door come from `public/assets/props/` through the engine's props loader, unchanged. If this file exists, it replaces the procedural workbench. A missing file keeps the procedural model, with no error.

| File | Replaces | Fitted inside | Faces |
|---|---|---|---|
| `prologue-workbench.glb` | the cable workbench along the north wall | 2.0 x 1.4 x 0.7 m (the bench collider) | +Z |

Author the model facing +Z (the glTF default). The floor turns, scales (uniformly) and stands it on the floor, centred on the collider.

## Prologue art that is wired in

| File | Used by | How |
|---|---|---|
| `props/candles.glb` | the six Prologue candles | loaded once, simplified to 700 triangles, drawn with one InstancedMesh, fitted inside 0.3 x 0.3 x 0.3 m. The procedural candles are the fallback. The flame meshes and the six candle lights stay. |
| `props/hanging-cables.glb` | the ten hanging cables | loaded once, simplified to 900 triangles, one InstancedMesh, fitted inside 0.4 x 1.4 x 0.4 m, hanging from the ceiling. The procedural cables are the fallback. |
| `textures/brick-crypt.webp` | the stone walls above the panelling | one tile every 2 m, tinted by vertex colour. Without it the walls are rounded stone blocks. |
| `textures/floor-flagstone.webp` | the flagstone floor | one tile every 2 m, tinted by vertex colour. Without it the floor is rounded flagstones. |

The two models keep their own base colour texture but get the clay material like every other .glb. Each file is optional.
## Optional Floor 1 model (`public/assets/models/`)

Floor 1 builds every prop as a procedural clay model. If `floor1-archway.glb` exists, it replaces the carved archway (header, arch stones and pilasters) at all three corridor entrances. One loaded copy is drawn three times. A missing file keeps the procedural archway, with no error.

| File | Replaces | Fitted inside | Faces |
|---|---|---|---|
| `floor1-archway.glb` | the three archways on the hall's north wall | 2.5 x 3.2 x 0.3 m (opening width, wall height, wall thickness) | +Z, toward the hall and the player |

Author the model facing +Z (the glTF default), with the opening in the middle. The floor scales it uniformly, stands it on the floor and centres it on the wall. The wooden plaque board and the target sign text stay procedural on top, at 2.75 m, so leave a clear band there.


## Art integration (WebP)

Every file below is WebP, under 300 KB. Textures are 1024 px, backgrounds at most 1920 px wide. `node scripts/convert-art.mjs` makes them from the original JPG and PNG files (it needs `npm install --no-save sharp`). The game loads only the `.webp` files.

Room textures (`public/assets/textures/`) go on the clay material of the surface (`ctx.clay`), so candle light, lantern glow, the possession red and the shared bump map still act on them. Each repeats once every 2 m, is sRGB, mipmapped and anisotropic. Each floor loads its own files when it mounts, never on the title screen. A file that is missing keeps the procedural look.

| File | Floor | Used for |
|---|---|---|
| `brick-crypt.webp` | Prologue | the stone walls |
| `stone-labyrinth.webp` | Floor 1 | the hall and corridor walls (flat panels over the collider faces, the instanced blocks are hidden), the three archways and the closure plugs |
| `wood-ouija.webp` | Floor 2 | the walls and the wainscot panels |
| `tile-theater.webp` | Finale | the walls |
| `floor-flagstone.webp` | all four | the floor (a flat panel laid just over the procedural floor on Floors 1, 2 and the Finale, the room mesh on the Prologue) |
| `ouija-world-map.webp` | Floor 2 | the top of the ouija board only (the `map-plane`, 2.8 m by 1.8 m), where the planchette slides. The letters A to Z, YES and NO are drawn in code on a second transparent plane along the map's border. |

Card faces, overlays and the ending:

| File | Used for |
|---|---|
| `sprites/tarot-power-cut.webp`, `tarot-firewall.webp`, `tarot-broken-route.webp` | the art of each Tarot card: on the 3D card (art with the card name under it, drawn in code) and in the card overlay (the art above the card name text) |
| `bg/ending-dawn-mansion.webp` | the good ending (dawn), with a dark scrim |
| `bg/autopsy-clipboard.webp` | the Autopsy Report. The text sits on a dark scrim over the clipboard's paper. |
| `bg/grimoire-pages.webp` | the open Grimoire. The two page boxes sit on the two pages of the image. |
| `bg/scroll-parchment.webp` | the Exorcism Scroll tab, as a frame around the text |

`textures/floor-crypt.jpg` is no longer used by the game.
