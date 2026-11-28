# FRANKENET polish list

- [x] Title screen: title text overlapping (check and fix spacing). Closed: the logo is now a separate sign image in the left column, laid out with flex gaps, so nothing overlaps the buttons (needs a browser check)
- Prologue board: strand images are tiny in the slots and tray; show them bigger (most of the slot height), maybe vertical like a real RJ45 view.
- Prologue board: empty slot 1 looks the same as filled ones; give empty slots a dimmer or dashed look.
- Floor 1: lantern point lights still sit at the greybox candle positions; move them to the real lantern positions.
- Windows: capture scripts print a harmless libuv assertion at exit (exit code 1).
- Floor 1: provenance badge (top-left) is hidden under the F3 debug overlay; move the badge or the overlay.
- Floor 1: lanterns are plain orange squares; needs lantern art (GLB or sprite).
- Floor 2: card overlay has no Escape key; add Escape to close it plus a way to reopen it (press E on the side table again).
- Floor 2: Rogers ghost needs the merit-nt capture when IODA is back: npm run outage:capture -- --ghost rogers-2022-07-08