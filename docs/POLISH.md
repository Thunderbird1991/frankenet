# FRANKENET polish list

Items marked "browser check" pass the tests and the build, but nobody has looked at them in a browser yet.

## Earlier items

- [x] Title screen: title text overlapping (check and fix spacing). Closed: the logo is now a separate sign image in the left column, laid out with flex gaps, so nothing overlaps the buttons (needs a browser check)
- [x] Floor 2: Rogers ghost needs the merit-nt capture. Closed: data/cache/ghosts/rogers-2022-07-08 already holds the merit-nt capture (2026-12-01T14-20-47-476Z).
- [x] Prologue board: strand images are tiny in the slots and tray. Done: sprites are 7.5rem tall (vertical, like an RJ45 plug), slots and tray cells are sized to match, hit areas are the whole button (browser check)
- [x] Prologue board: empty slots look the same as filled ones. Done: empty slots have a dashed outline and a darker fill (`data-empty`), filled slots stay solid (browser check)
- [x] Floor 1: lantern point lights still sit at the greybox candle positions. Done: the lights are placed from the lantern instance matrices after the corridors are built. Dark (timed out) hops give no light. Hall sconces are the only candles left in the rig (browser check)
- [x] Windows: capture scripts print a harmless libuv assertion at exit (exit code 1). Done: no `process.exit()` while sockets are open. The scripts close the fetch pool and the WebSocket, set `process.exitCode` and exit on their own. Checked with `npx tsx scripts/smoke-possessed.ts`: exit code 0
- [x] Floor 1: provenance badge hidden under the F3 debug overlay. Done: the badge is top-right, under the target buttons (browser check)
- [x] Floor 1: lanterns are plain orange squares. Done: procedural clay lantern (dark iron frame, glowing core, flicker on the point light). One geometry and one material per part, shared by all lanterns (browser check)
- [x] Floor 2: card overlay has no Escape key. Done: Esc closes it, E at the side table (or a card) reopens it, and a hint line says so (browser check)

## Polish batch

- [x] Fonts: only the latin and latin-ext Fontsource subsets (Inter, JetBrains Mono, Chewy, Creepster). No cyrillic, greek or vietnamese files in `dist/assets`.
- [x] Lazy loading: Prologue, Floor 1, Floor 2, Finale, the engine (Three.js) and Possessed mode load with dynamic `import()`. Main chunk 977.10 kB to 50.52 kB.
- [x] Test doubles built by hand do not use the CACHED_SNAPSHOT badge (routing test uses a test-only badge, the badge text test has a comment).
- [x] Possessed routing tests: maxLength violation, IPv6 prefix validated exactly, row stamps.
- [x] IODA chart: gaps are shaded (dashed edge and a note), so missing points do not look like zero. Note: the chart is in Possessed mode, Floor 2 has no chart (browser check)
- [x] Cisco IOS XR template: one `router bgp 64500` block (was already merged), remote-as comment, "check your platform's documentation".
- [x] MikroTik template: PEER-NAME comment (was already there, reworded), refresh-interval is in seconds.
- [x] RIR portals: APNIC note about national registries (NIR) such as JPNIC and CNNIC.
- [x] Exorcism Scroll: each item shows its badge (was already applied: ROA items and the registry line carry the badge).
- [x] docs/STORYBOARD_AND_GAME_SCRIPT.md: the three cause-aware Cursed lines (was already applied, and matches `src/possessed/strings.ts` word for word).
