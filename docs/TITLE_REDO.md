FRANKENET: Boot + Title Screen (current spec, Nov 22)

This file is the single source of truth for the boot and title screens. Older ideas (blank sign with font logo, border-image menu buttons, pill plate) are retired.

Redo order: 1. Title (this file), 2. Prologue, 3. Floor 1, 4. Floor 2, 5. Finale.

1. Screen flow
BOOT (black, emblem reveal video, loads assets)
  -> "Click to enter" (or "Tap to enter" on touch)
  -> clay smear transition
  -> TITLE
Boot reveal plays once on the first visit (remembered in localStorage, wrapped in try/catch). Repeat visits skip it.
While assets load, the last frame stays. If bg/boot-heartbeat.webm exists, it loops after the reveal while loading.
Any click or key skips the reveal. The enter click also unlocks audio.
?tour=1 skips the boot screen completely.
2. Title layout (v3, "gate" layout)
+---------------------------------------------------------------+
|                                                     (LIVE)    |
|        [   FRANKENET monster sign, biggest   ]                |
|               Exorcise the internet                           |
|                                                               |
|              [ START EXORCISM ]              mansion          |
|              [ IS YOUR NETWORK POSSESSED? ]                   |
|              [ QUIT ]                                         |
|                                                               |
|                                       [Judge sign on gate]   |
| (gear)                                     (ON/OFF)           |
+---------------------------------------------------------------+
Everything sits on one 16:9 stage that scales like background-size: cover, positioned in % of the stage, so UI stays aligned with the backdrop on any screen.
Logo, tagline and the 3 buttons share one vertical axis at left 30% of the stage.
Logo: width 34% of stage, top 4%. Largest UI element. Static (only the storm background moves).
Tagline "Exorcise the internet": Chewy, 1.4% of stage width, bone white, soft dark shadow.
Buttons: each 22% of stage width, height auto, gap 1.5% of stage height. All the same width.
Judge Tour sign hangs on the mansion gate: center left 77%, top 86%, width 13%, rotate -3deg. ON/OFF toggle directly under it (min 40px tall, Chewy, charcoal #1c1a1f fill, orange rounded border). Sign is clickable too; hover swings it to 0deg.
Settings: viewport bottom-left, 24px margin, 48px round charcoal clay button with gear icon, aria-label "Settings".
Data badge: viewport top-right, 24px margin, width clamp(56px, 4.5vw, 80px).
Under 900px wide or portrait: drop the stage, stack everything centered in one column.
Dark vignette on the left of the backdrop so the menu always reads.
3. Button behavior
Hover: brightness 1.15, scale 1.04, hover sound.
Pressed: scaleY 0.95.
Disabled: desaturated.
Focus: outline none. Only on :focus-visible, filter: drop-shadow(0 0 10px rgba(240,138,36,.9)). No focus effect after a mouse click.
Arrow keys and Enter navigate the menu. Each image button has an aria-label with its text.
Respect prefers-reduced-motion and the flashing lights setting (flashing off = poster image instead of storm video).
4. Assets (all in public/assets/)
File	Use
bg/boot-reveal.webm + .mp4	Boot screen emblem reveal
bg/boot-heartbeat.webm + .mp4	(later) boot loop while loading
bg/title-storm-loop.webm + .mp4	Title backdrop, muted autoplay loop
bg/title-storm-poster.jpg	Poster + fallback when flashing off or video fails
bg/title-mansion-v2.jpg	Same still as poster
ui/sign-frankenet.webp	Title logo (monster gripping wooden sign)
ui/btn-start.webp	START EXORCISM
ui/btn-possessed.webp	IS YOUR NETWORK POSSESSED?
ui/btn-quit.webp	QUIT
ui/sign-judge-tour.webp	90 SECOND JUDGE TOUR (hangs on gate)
ui/badge-live.webp, badge-cached.webp, badge-ghost.webp	Data mode badge
ui/cursor-hand.png (64x64) + cursor-hand-large.png (256)	Cursor, hotspot at index fingertip top-left (about 2,1)
ui/btn-plate-blank.png	(later) blank plate for dynamic labels (Retry, Back, Copy config) with Chewy clay text
ui/icon-gear.png	(later) Settings icon; inline SVG gear until then
brand/emblem.png	Favicon source (32 + 180 px), social card, Autopsy stamp

Deleted on purpose: btn--hover.png and btn--pressed.png. Hover and pressed are CSS only.

Image settings: ui images are .webp (yuva420p, quality 85; buttons and signs 1000 px wide, badges 400 px). Cursor stays PNG.

5. Fonts (installed, self hosted via Fontsource)
Variable	Font	License	Use
--font-horror	Creepster	SIL OFL	Floor names, big horror titles
--font-clay	Chewy	Apache 2.0	Tagline, toggles, dynamic labels, "Click to enter"
--font-body	Inter	SIL OFL	Subtitles, settings, body text
--font-mono	JetBrains Mono	SIL OFL	IPs, ASNs, RTT, prefixes

Clay text effect for Chewy labels:

html
<svg width="0" height="0" style="position:absolute">
  <filter id="clay-lumpy">
    <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7"/>
    <feDisplacementMap in="SourceGraphic" scale="2.5"/>
  </filter>
</svg>
css
.clay-text {
  font-family: var(--font-clay);
  color: #f08a24;
  letter-spacing: 0.02em;
  text-shadow: 0 -1px 0 #ffc184, 0 1px 0 #d96f1c, 0 2px 0 #b85a14, 0 3px 0 #8f440e, 0 5px 10px rgba(0,0,0,.6);
  filter: url(#clay-lumpy);
}
6. Still to make (art)
bg/boot-heartbeat loop. Flow Video 16:9, emblem-frame-16x9.jpg as BOTH start and end frame, 1080p:
Static locked camera, no camera movement. The clay FRANKENET emblem stays centered on a pure black background. The stitched clay heart beats slowly twice, swelling slightly and settling back, the green glow in the stitches pulses brighter with each beat, a small orange electric spark travels down the blue cable into the RJ45 plug and its tiny gold contacts flash, the four metal bolts give a tiny twitch. The orange clay ring and the FRANKENET letters stay perfectly still and unchanged. Claymation stop motion style, handmade plasticine with fingerprints, 12 fps stop motion jitter. Seamless loop, last frame identical to the first frame.
ui/icon-gear.png. Flow Image 1:1, then remove background, trim, export PNG:
A small cog wheel made of charcoal gray modeling clay with an orange clay center bolt. Handcrafted plasticine texture with visible fingerprints, stop-motion claymation look. Plain flat light gray background, soft even lighting, no shadow, straight front view, macro photography, square 1:1 frame.
ui/btn-plate-blank.png: the blank plate already generated (Charcoal_gray_and_orange_button), background removed.

Video compress (run in the folder with the raw file):

ffmpeg -y -loglevel error -i raw.mp4 -vf scale=1920:-2 -c:v libx264 -crf 26 -preset veryfast -pix_fmt yuv420p -movflags +faststart -an boot-heartbeat.mp4
ffmpeg -y -loglevel error -i raw.mp4 -vf scale=1920:-2 -c:v libvpx-vp9 -crf 40 -b:v 0 -an boot-heartbeat.webm

Image compress to webp (keeps transparency):

ffmpeg -y -loglevel error -i input.png -vf scale=1000:-1 -c:v libwebp -pix_fmt yuva420p -quality 85 output.webp

Old image prompts for finished assets live in the claude.ai project chat history; they are not needed in the repo.

7. Tuning without Kiro credits

Positions live in the title CSS (search *.css for 77%, 34%, 22%). Nudge the numbers by hand and refresh. Use Kiro only for logic and new features.