# FRANKENET: Title Screen Redo (polish pass 1 of 5)

Order of the redo: 1. Title, 2. Prologue, 3. Floor 1, 4. Floor 2, 5. Finale.

## What looks unpolished now

1. The FRANKENET sign is baked into the backdrop and hidden behind the buttons, so the game name can't be read.
2. The 3 buttons are different widths, and the text is part of the image, so it can't change or scale cleanly.
3. The square orange box around START is the browser focus outline. It looks like a debug box.
4. SETTINGS and JUDGE TOUR use a thin serif font in flat outlined boxes. They don't look like clay.
5. The lightning is part of the still image, so the storm looks frozen.
6. The menu sits on the busiest part of the picture (gate and cables), so it's hard to read.

## New layout

```
+---------------------------------------------------------------+
| [FRANKENET clay sign]                        [ LIVE badge ]   |
|  "Exorcise the internet"                                      |
|                                         (mansion, right side) |
|  [   START EXORCISM    ]                                      |
|  [ IS YOUR NETWORK POSSESSED? ]                               |
|  [        QUIT         ]                                      |
|                                                               |
|  [ 90s JUDGE TOUR  (OFF) ]                                    |
| [gear]                                      v0.x  MIT  credits|
+---------------------------------------------------------------+
```

1. Logo and menu in the left third, over calm sky and fog. Mansion stays fully visible on the right.
2. All buttons the same width, built from ONE blank clay plate image, with the label written by code.
3. Focus ring only for keyboard users (`:focus-visible`), as a soft orange glow with rounded corners.
4. Hover: rim glows brighter, button grows 4%, clay squish sound. Pressed: squashes 5%.
5. Left side vignette (dark gradient) so text always reads.
6. Storm comes from the looping video, not the still.

## Fonts (free, safe to embed) - INSTALLED Nov 22

| Use | Font | License | Package |
|---|---|---|---|
| Logo, floor names, big titles (horror) | Creepster | SIL OFL | `@fontsource/creepster` |
| Buttons, headings, labels (clay feel) | Chewy | Apache 2.0 | `@fontsource/chewy` |
| Subtitles, settings, body text | Inter | SIL OFL | `@fontsource/inter` |
| IPs, ASNs, RTT, prefixes | JetBrains Mono | SIL OFL | `@fontsource/jetbrains-mono` |
| Optional horror alternatives | Nosifer, Griffy | SIL OFL | `@fontsource/nosifer`, `@fontsource/griffy` |

One line install (package names must be lowercase, spaces become dashes):

```
npm i @fontsource/creepster @fontsource/chewy @fontsource/inter @fontsource/jetbrains-mono
```

Self hosted through Fontsource (no Google CDN call, works offline in GHOST mode, license files ship in the package). Add a "Fonts" line to the README credits.

## Clay text effect (makes any font look like rolled clay)

```html
<svg width="0" height="0" style="position:absolute">
  <filter id="clay-lumpy">
    <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7"/>
    <feDisplacementMap in="SourceGraphic" scale="2.5"/>
  </filter>
</svg>
```

```css
.clay-text {
  font-family: 'Chewy', cursive;
  color: #f08a24;
  letter-spacing: 0.02em;
  text-shadow:
    0 -1px 0 #ffc184,
    0 1px 0 #d96f1c,
    0 2px 0 #b85a14,
    0 3px 0 #8f440e,
    0 5px 10px rgba(0,0,0,.6);
  filter: url(#clay-lumpy);
}
.clay-text--horror { font-family: 'Creepster', cursive; }
```

## One plate, any width (border-image stretch)

The rounded orange ends stay the same size, only the middle stretches, so short and long buttons share one image.

```css
.clay-btn {
  border: 28px solid transparent;
  border-image: url('/assets/ui/btn-plate-blank.png') 90 fill / 28px stretch;
  padding: 6px 28px;
}
```

`90` = pixels from the edge of the TRIMMED png to where the rounded corner ends. Measure after trimming and adjust.

## Image prompts (built on Net's clay base prompt)

Google Flow only offers 16:9, 4:3, 1:1, 3:4, 9:16. For wide plates, generate at 16:9 with the object centered on flat gray, then remove the background and trim. The trim gives the wide shape.

### 1. `bg/title-mansion-v2.jpg` (new backdrop, no text, no lightning) - Flow 16:9

```
A spooky Victorian mansion miniature made of modeling clay, sitting on a hill on the right side of the frame, thick colorful clay cables in orange, blue and yellow draped over the roof and spilling down the hill to a rusty iron gate in the foreground. Handcrafted plasticine texture with uneven sculpted shapes and visible fingerprints, stop-motion claymation look. Stormy night sky of layered charcoal, navy and plum clay clouds, soft drifting fog, bare twisted clay trees. Warm candle-like glow from the mansion windows, cool blue moonlight on the fog, shallow depth of field, rich tactile detail, macro photography. The left half of the frame is calm open sky and low fog with no objects, kept dark and simple for menu text. No text, no signs, no letters, no lightning. Wide 16:9 frame.
```

### 2. `ui/sign-plate-blank.png` (logo board, code writes FRANKENET) - Flow 16:9

```
A weathered wooden sign board made of modeling clay, completely blank with no letters, held by two clay nails, thin orange and blue clay cables wrapped around one end, small drips of candle wax on top. Handcrafted plasticine texture with uneven sculpted edges and visible fingerprints, stop-motion claymation look. The sign is long and narrow, centered, filling about 85 percent of the width, with plain flat light gray background around it. Soft even lighting, no shadow on the ground, straight front view, rich tactile detail, macro photography, 16:9 frame.
```

### 3. `ui/btn-plate-blank.png` (one plate for every button) - Flow 16:9 - DONE Nov 22 (widest pill version picked)

```
A single blank rounded rectangle button plate made of charcoal gray modeling clay with a thick hand-rolled orange clay rim, slightly uneven edges, completely blank with no text. Handcrafted plasticine texture with visible fingerprints, stop-motion claymation look. The plate is long and narrow, centered, filling about 85 percent of the width, with plain flat light gray background around it. Soft even lighting, no shadow, straight front view, rich tactile detail, macro photography, 16:9 frame.
```

### 4. `ui/pill-plate-blank.png` (badge, toggle, small buttons) - Flow 16:9 - DONE Nov 22 (shorter chunky version picked)

```
A small blank pill shaped plate made of charcoal gray modeling clay with a thin hand-rolled orange clay rim, completely blank with no text. Handcrafted plasticine texture with visible fingerprints, stop-motion claymation look. The plate is centered, filling about 60 percent of the width, with plain flat light gray background around it. Soft even lighting, no shadow, straight front view, macro photography, 16:9 frame.
```

### 5. `ui/icon-gear.png` (settings) - Flow 1:1

```
A small cog wheel made of charcoal gray modeling clay with an orange clay center bolt. Handcrafted plasticine texture with visible fingerprints, stop-motion claymation look. Plain flat light gray background, soft even lighting, no shadow, straight front view, macro photography, square 1:1 frame.
```

After generating 2 to 5: remove the background, export transparent PNG, trim empty edges.

### 6. Storm loop video (use title-mansion-v2 as first AND last frame) - Flow Video 16:9

```
Static locked camera, no camera movement. Claymation stop motion style, handmade plasticine Victorian mansion on a hill on the right, thick clay cables draped over the roof down to the iron gate. Heavy storm: layered charcoal and plum clay clouds rolling slowly, light rain, low fog drifting across the left side, two lightning strikes far behind the mansion that briefly light the sky, clay cables pulse with a soft orange glow after each strike. Mansion windows flicker with candle light. Slight 12 fps stop motion jitter. Left side stays dark and calm. No people, no text. Seamless loop, last frame identical to the first frame.
```

Compress and loop with the ffmpeg commands in ART_ASSET_LIST.md section 1.2.

## Round 2: clay lettered buttons (Nov 22)

Decision: main menu labels are real sculpted clay letters (generated), not font text. Blank plates stay for dynamic labels (Retry, Back, Copy config) with Chewy clay text. In Flow, add the picked button plate / pill / sign as the reference image for every prompt so all pieces match. Hover, pressed and disabled are CSS only (no extra images). After generating: remove background in Photoshop, trim, export transparent PNG.

Files: ui/btn-start.png, ui/btn-possessed.png, ui/btn-quit.png, ui/sign-frankenet.png, ui/pill-judge-tour.png, ui/badge-live.png, ui/badge-cached.png, ui/badge-ghost.png. Prompts are in the chat of Nov 22 and below in short form: same plate as reference, orange rolled clay capital letters, letters 35 percent of plate height on every button, spelling stated exactly, flat light gray background, 16:9, plate 85 percent of width.

Kiro add-on: "Main menu buttons now use labeled images ui/btn-start.png, ui/btn-possessed.png, ui/btn-quit.png, all rendered at the same width (height auto). Keep the border-image blank plate component for dynamic labels. Use the label as the button's aria-label. Logo uses ui/sign-frankenet.png. Badge uses ui/badge-live.png / badge-cached.png / badge-ghost.png by data mode."

## Round 3: logo decision and asset status (Nov 22)

Decision: TWO logos, each with its own job.
1. Wide wooden FRANKENET sign = title screen logo (matches the wooden Judge Tour sign, fits the left third).
2. Round heart emblem = brand mark: boot/loading screen (heartbeat loop on black), favicon, Devpost thumbnail, social share card, YouTube, small stamp on the Autopsy Report. NOT on the title screen.

Title layout v2:

```
+---------------------------------------------------------------+
| [FRANKENET wooden sign]                       [LIVE badge]    |
|  Exorcise the internet                                        |
|                                                               |
|  [ START EXORCISM ]                       (mansion, right)    |
|  [ IS YOUR NETWORK POSSESSED? ]                               |
|  [ QUIT ]                                                     |
|                                                               |
|  [90 SECOND JUDGE TOUR sign]  (ON/OFF)                        |
| [gear]                                     v0.x  MIT  credits |
+---------------------------------------------------------------+
```

Generated so far: title-mansion-v2 (left side clear), storm loop mp4, btn START EXORCISM, btn IS YOUR NETWORK POSSESSED? (2 lines), btn QUIT, FRANKENET wooden sign, 90 SECOND JUDGE TOUR wooden sign (2 lines), badges LIVE / CACHED / GHOST (round), heart emblem. To do: remove backgrounds in Photoshop, check spelling, gear icon, emblem heartbeat loop + reveal videos.

Boot screen: emblem heartbeat loop (mp4, black background) centered on black, "Loading the Doctor's machines..." in Chewy below. Video prompts keep the letters still so the spelling never warps.

## Final asset map (Nov 22) - this overrides earlier file names

| Generated file | Rename to | Folder (public/assets/) | Remove BG? |
|---|---|---|---|
| Clay_mansion_with_colorful_cables | title-mansion-v2.jpg (also copy as title-storm-poster.jpg) | bg/ | No |
| Storm_over_Victorian_clay_mansion (mp4) | title-storm-loop.mp4 + .webm (ffmpeg) | bg/ | No |
| Lightning_animates_clay_emblem (mp4) | boot-reveal.mp4 + .webm (ffmpeg) | bg/ | No (black) |
| Monster_gripping_weathered_sign | sign-frankenet.png | ui/ | Yes |
| Clay_plate_with_exorcism_text | btn-start.png | ui/ | Yes |
| Clay_text_spelling_network_possessed | btn-possessed.png | ui/ | Yes |
| Sculpting_clay_plate_with_QUIT | btn-quit.png | ui/ | Yes |
| Custom_clay_wooden_sign_design | sign-judge-tour.png | ui/ | Yes |
| Clay_plate_with_LIVE_text | badge-live.png | ui/ | Yes |
| Clay_plate_with_CACHED_text | badge-cached.png | ui/ | Yes |
| Clay_plate_with_ghost_sculpture | badge-ghost.png | ui/ | Yes |
| Clay_emblem_badge_for_FRANKENET | emblem.png | brand/ | Yes (favicon, social card, Autopsy stamp) |
| Charcoal_gray_and_orange_button (blank) | btn-plate-blank.png | ui/ | Yes (dynamic labels: Retry, Back, Copy config) |

Not needed in repo: emblem-frame-16x9.jpg / 9x16 (only Flow inputs).
Still to make: boot-heartbeat loop video (bg/boot-heartbeat.mp4 + .webm), icon-gear.png (ui/).
Judge Tour is now a wooden sign image (sign-judge-tour.png), not a pill plate. Pill plate no longer needed.

## Kiro prompt

```
Polish the title screen only. Do not change game flow, routes, data mode logic or the ?tour=1 behavior.

1. Fonts: @fontsource/creepster, @fontsource/chewy, @fontsource/inter and @fontsource/jetbrains-mono are already installed. Load them once in the app entry. Add CSS variables --font-horror (Creepster), --font-clay (Chewy), --font-body (Inter), --font-mono (JetBrains Mono). Add the clay text CSS and SVG filter from docs/TITLE_REDO.md.
2. Backdrop: use public/assets/bg/title-mansion-v2.jpg, and the storm loop video if present (title-storm-loop.webm/mp4, muted, autoplay, loop, playsinline, poster fallback, poster only when flashing lights are off). Add a left side dark vignette gradient.
3. Layout: logo and menu in the left third as in docs/TITLE_REDO.md. Logo = ui/sign-plate-blank.png with "FRANKENET" in Creepster clay text, small tagline in Chewy below.
4. Buttons: one component using ui/btn-plate-blank.png as a CSS border-image (see "One plate, any width" in docs/TITLE_REDO.md) with the label as Chewy clay text. All menu buttons the same width. Hover: brightness 1.15, scale 1.04, hover sound. Pressed: scaleY 0.95. Disabled: desaturated. Remove the square focus outline; use :focus-visible with a rounded soft orange glow. Arrow keys and Enter work.
5. Judge Tour toggle, LIVE/CACHED/GHOST badge and Settings: use ui/pill-plate-blank.png (same border-image approach) and ui/icon-gear.png with Chewy text, no thin serif outlined boxes.
6. Respect prefers-reduced-motion and the flashing setting.
7. Close the "title text overlap" item in docs/POLISH.md. Keep old button images as fallback if the new plates fail to load. Add tests for the button states and the video fallback.
```