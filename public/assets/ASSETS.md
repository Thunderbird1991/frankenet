# FRANKENET UI assets

Prepared from the original clay renders. Backgrounds removed, buttons split, states generated.

## ui/
| File | Size | Use |
|---|---|---|
| btn-start.png, -hover, -pressed | 941 x 287 | Title: START EXORCISM |
| btn-possessed.png, -hover, -pressed | 994 x 203 | Title: IS YOUR NETWORK POSSESSED? |
| btn-quit.png, -hover, -pressed | 336 x 158 | Title: QUIT |
| cursor-hand.png | 64 x 64 | Menu cursor. CSS hotspot: x 8, y 1 (fingertip) |
| cursor-hand-large.png | full size | Source for a bigger cursor or HUD art |

States: hover = brighter and more saturated; pressed = darker and squashed 5% on the same baseline.
Display buttons scaled down with CSS (for example max-width 420px for Start). Keep aspect ratio.

## bg/
| File | Use |
|---|---|
| title-mansion-1920.jpg / -1280.jpg | Title screen backdrop (cables running to the gate) |
| loading-mansion-1920.jpg / -1280.jpg | Loading screen and intro first shot (rainbow sign) |

Use the 1280 version on screens narrower than 1400 px.

## Still needed (not in this pack)
1. A blank clay plate with no text, for buttons the code labels itself (Retry, Back, Copy config).
2. The 8 T568B strands as separate PNGs.
3. The heart machine for the Prologue.
