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

Floor 2 (Seance Ward) builds every prop as a procedural clay model. If one of these files exists, it replaces the static model. A missing file keeps the procedural model, with no error. Floor 2 also lists `ouija-table.glb`, `side-table.glb` and the other prop names through the engine's `public/assets/props/` loader, as before. There is no Floor 2 art in `public/assets/props/` or `public/assets/textures/` yet: `candles.glb`, `crypt-door.glb`, `brick-crypt.jpg` and `floor-crypt.jpg` belong to the Prologue.

| File | Replaces | Fitted inside | Faces |
|---|---|---|---|
| `floor2-ouija-table.glb` | the ouija table, its lettering and legs (the planchette, map plane and sign text stay procedural) | 3.0 x 0.9 x 2.0 m (width x height x depth), top at 0.9 m | +Z, toward the player |
| `floor2-side-table.glb` | the side table that holds the Tarot cards (the cards stay procedural) | 2.4 x 0.9 x 0.8 m, author it 2.4 wide and 0.8 deep, top at 0.9 m | +Z in the file, turned to face east into the room |
| `floor2-candle.glb` | the three signal candle bodies (one loaded copy, drawn as instances) | 0.12 x 0.5 x 0.12 m, wax top at 0.5 m | any, it is round |

Author the model facing +Z (the glTF default). The floor turns, scales (uniformly) and stands it on the floor. Leave the flame out of the candle file: the flame and its light stay procedural. Materials are replaced by clay materials, keeping the base colour map.
