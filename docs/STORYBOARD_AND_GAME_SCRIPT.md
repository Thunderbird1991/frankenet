# FRANKENET: Storyboard, Game Script & Ending

Put this file in `docs/` in the repo. Every level spec in Kiro should be built from this document plus the steering files.

Tokens in `{curly}` braces inside Doctor lines are filled in by code at runtime from real telemetry (example: `{asn}` becomes `AS13335`). They are intentional, not placeholders for you to edit.

## 0. The one-line pitch

Dr. Frankenstein did not build a man from corpses. He built the internet from dead networks, and tonight it wakes up angry. You climb his manor from the copper in the cellar to the BGP routes in the operating theater, and you exorcise it with real data from the real internet.

## 1. Full game flow

```
BOOT (loading screen, clay hourglass)
  -> TITLE SCREEN (mansion backdrop + 3 clay buttons)
       |-- START EXORCISM ---------> INTRO CUTSCENE (20s)
       |                               -> PROLOGUE: The Cable Crypt
       |                               -> FLOOR 1: The Routing Labyrinth
       |                               -> FLOOR 2: The Seance Ward
       |                               -> FINALE: The Operating Theater
       |                               -> ENDING (good or bad)
       |                               -> AUTOPSY REPORT (score + real data used)
       |                               -> "Check your own network?" -> POSSESSED MODE
       |-- IS YOUR NETWORK POSSESSED? -> POSSESSED MODE (utility)
       |-- QUIT ----------------------> "The Doctor will wait." (fade to black, back to title)

Title screen toggle: [ 90 SECOND JUDGE TOUR ]  (auto solves puzzles, jumps to each climax)
Title screen badge:  LIVE / CACHED / GHOST  (shows which data mode is active right now)
```

Target run time: about 8 minutes normal, 90 seconds Judge Tour.

## 2. Art strategy (how 2D images become a walkable 3D game)

Real stop-motion films are dioramas: a real 3D set up front, painted flats in the back. FRANKENET copies that, which keeps your art investment useful and the game walkable.

| Layer | What it is | Built from |
|---|---|---|
| Near (you walk in it) | Floor, walls, arches, tables, cables | Three.js geometry + `createClayMaterial()` with your clay images as **textures** |
| Hero props (you touch them) | Heart machine, Ouija table, Grimoire, monster, lever | Your 2D renders converted to **.glb** (Tripo3D / Meshy), Draco compressed |
| Far (you only look at it) | Sky, distant mansion, walls beyond reach | Your 2D images on **flat planes**, 2 to 3 layers deep for parallax |
| HUD (on screen) | Buttons, cursor, health, Tarot cards, badges | Your clay sprites as **transparent PNG** |

Rule of thumb: if the player walks around it, make it 3D. If it's only seen from the front, a textured plane is enough.

## 3. Your sprites: what they're for and what they need

| Your file | Use in game | Fix needed before Kiro uses it |
|---|---|---|
| `Clay_game_UI_buttons` | Title menu buttons | 1. Remove black background, export transparent **PNG**. 2. Cut into 3 separate files. 3. Hover and pressed are CSS only (no extra images). 4. Also make one **blank plate** with no text, so code can write any label on it (Retry, Back, Copy config). |
| `Clay_hand_cursor` | Menu and HUD cursor | Transparent PNG at **64 x 64 px**. Hotspot = fingertip (x 3, y 1 at that size, measured from the processed `cursor-hand.png`). Used only on menus and overlays. In first-person walking, the cursor hides and a small clay dot crosshair shows instead. |
| `Title_Screen__Menu_Backdrop` (mansion, rainbow sign) | **Title screen** background | Split into 3 parallax layers if you can (sky / mansion / gate). If not, one plane with a slow 2% zoom works. |
| `Cables_covering_Victorian_mansion` (cables to the gate) | **Loading screen** and **Intro cutscene** first shot | Fine as is. |
| `Machine_with_copper_strands` | **Prologue** backdrop and reference for the Heart Machine .glb | Convert the machine to .glb. Use the brick walls as a tiling texture. |
| `Clay_wires_in_T568B_order` | **Prologue puzzle** strands | The order in your image is correct T568B. Cut into **8 separate transparent PNGs** named `strand-1-white-orange.png` through `strand-8-brown.png`. The game shuffles them. |

Naming and location in the repo:

```
public/assets/
  ui/        btn-start.webp, btn-possessed.webp, btn-quit.webp, btn-plate-blank.png, cursor-hand.png
  bg/        title-sky.png, title-mansion.png, title-gate.png, loading.jpg
  textures/  brick-crypt.jpg, stone-labyrinth.jpg, wood-ouija.jpg, tile-theater.jpg
  props/     heart-machine.glb, ouija-table.glb, grimoire.glb, monster.glb, lever.glb, crt.glb
  sprites/   strand-1-white-orange.png ... strand-8-brown.png, tarot-power.png, tarot-firewall.png, tarot-bgp.png
  audio/     (your files, see section 10)
```

## 4. INTRO CUTSCENE (20 seconds, skippable)

| Time | Shot | Doctor VO / text |
|---|---|---|
| 0:00 | Black. Thunder. Lightning lights up the cable-covered mansion. | (none) |
| 0:04 | Slow push in through the gate along the cables. | "Every network that ever died... I kept them. Copper. Fibre. Routes no one remembered." |
| 0:10 | Inside: a heartbeat line on an old CRT, flat. Then one spike. | "Tonight, the internet I stitched together has woken up. And it is not well." |
| 0:15 | Live data ticker crawls along the bottom: real prefixes from RIS Live. | "Everything you see in this house is real. Happening right now, somewhere on Earth." |
| 0:19 | Cut to the crypt door. | "Start at the bottom. Start with the copper." |

## 5. PROLOGUE: The Cable Crypt (Layer 1, about 45 seconds)

**Setting:** brick cellar, candles, cables hanging from the ceiling, the rusty Heart Machine in the middle with a dead RJ45 socket.

**Live data:** none shown. In the background, the game quietly starts the Floor 1 Globalping traceroutes so they're ready later.

**Gameplay:**

1. Player walks (WASD + mouse) to the Heart Machine. A prompt appears: "Rewire the heart."
2. View switches to a close-up board: 8 shuffled clay strands on the left, an empty RJ45 connector with 8 numbered slots on the right.
3. Player drags each strand into a slot. A slot glows faintly when filled.
4. When all 8 are placed, a **CRIMP** lever appears. Hold click for 1.5 seconds to crimp.
5. **Correct (T568B):** the heart thumps, the link LED turns green, the HUD shows `LINK UP 1000BASE-T FULL DUPLEX`. A door opens upward.
6. **Wrong:** sparks, the heart twitches but dies, wrong slots flash red. Strands stay in place so the player only fixes the wrong ones.

**Doctor lines:**

| Moment | Line |
|---|---|
| Enter crypt | "Before routes and protocols, there was copper. Eight wires, four pairs. Get the order wrong and nothing above this floor will ever wake." |
| Board opens | "The B standard. Orange pair first, then the green pair split around the blue pair in the middle, brown last." |
| Wrong, first time | "Sparks, but no pulse. Pins {wrongPins} are in the wrong place." |
| Wrong, second time | "Remember: the blue pair sits in the middle on pins 4 and 5, and the green pair is split around it on 3 and 6." |
| Success | "A pulse! One gigabit, full duplex. All four pairs are carrying the signal. Climb." |
| Fun fact on door open | "Most gigabit ports detect crossover cables by themselves now. What still matters is keeping each pair on its own twist, or crosstalk kills the link." |

**Judge Tour:** strands snap into place one by one (0.2s each), auto crimp, door opens. 8 seconds total.

## 6. FLOOR 1: The Routing Labyrinth (Layer 3, about 2 minutes)

**Setting:** stone hallways lit by hanging lanterns. A glowing packet ghost floats in front of the player.

**Live data (accurate design):** a real traceroute shows only one path. So the game runs **3 real Globalping traceroutes from 3 different networks** (for example 3 probes in Singapore on different ISPs) to the same target (default `1.1.1.1`, player can pick from a short list). Each corridor = one real path.

**Gameplay:**

1. The entrance hall has 3 archways. Above each: probe network name, city, and the total hop count.
2. Each corridor is lined with lanterns, **one lantern per hop**. Each lantern shows a hop card: hop number, IP, ASN, RTT.
3. Lantern behavior from real data:
   1. RTT under 50 ms: steady warm glow.
   2. 50 to 150 ms: slow flicker.
   3. Over 150 ms: strobes red with electrical crackle.
   4. `* * *` (no reply): lantern is dark and cold, the hop card reads "SILENT".
4. Player can peek down each corridor (lanterns visible from the entrance), then walks into one.
5. At the end of each corridor is a door marked with the target. Entering it ends the floor.
6. **Score:** choosing the corridor with the lowest final-hop RTT gives full marks. Any other still passes, but the Doctor explains why it was slower.

**Doctor lines:**

| Moment | Line |
|---|---|
| Enter | "Your packet is lost. Three roads lead to {target}. Each one is a real route, measured {secondsAgo} seconds ago." |
| Near a red lantern | "{rtt} milliseconds at hop {hop}. Congestion, or simply a long way to travel. Light does take its time." |
| Near a dark lantern | "Silent. Don't fear it. Many routers refuse to answer a traceroute while still forwarding traffic perfectly well." |
| RTT goes down mid path | "Lower than the hop before it? Routers answer pings last, after real work. A slow reply is not always a slow road." |
| Chose fastest | "The swiftest road. {finalRtt} ms to {target}, through {asnPath}." |
| Chose slower | "You arrived, but {fastestProbe} got there in {fastestRtt} ms. Same target, different road. That is routing." |

**Fallback:** if Globalping is slow or rate limited, load the cached traceroutes and switch the badge to `CACHED_SNAPSHOT`.

**Judge Tour:** camera flies down the fastest corridor, lanterns lighting as it passes. 15 seconds.

## 7. FLOOR 2: The Seance Ward (outages, about 2 minutes)

**Setting:** candlelit room, a large Ouija table with a clay world map, a wooden planchette, 3 Tarot cards on a side table.

**Live data:** IODA, three signals per event: `bgp`, `ping-slash24` and `merit-nt` (the telescope). The game looks at recent outage events and **only uses an event where the rules engine gives a clear verdict** (Power Cut, Broken Route or Firewall, not "Inconclusive"). If none in the last 7 days, use the Rogers ghost. If the Rogers verdict is not clear, use the Facebook lesson.

**The four verdicts** (each signal is compared with its own baseline, never with absolute values):

| Verdict | Signals needed | Pattern |
|---|---|---|
| Power Cut | bgp, ping-slash24, merit-nt | all three drop over 50% |
| Broken Route | bgp, ping-slash24, merit-nt | bgp and probing drop over 50%, telescope drop 25% or less |
| Firewall | bgp, ping-slash24 | probing drop over 50%, bgp drop 15% or less (telescope not needed) |
| Inconclusive | | anything else, including a telescope drop above 25% and up to 50%, or a missing bgp or probing signal |

**Gameplay:**

1. The planchette slides across the map and stops on a country or network. A label rises: entity name, time the event started.
2. Three candles around the table show the 3 IODA signals for that event as flame height compared to normal:
   1. **BGP candle:** how many routes are still announced.
   2. **Active Probing candle:** how many hosts still answer pings.
   3. **Telescope candle:** background unsolicited traffic seen from that network.
3. The Doctor reads the signs (lines below).
4. Player picks up one Tarot card and places it on the planchette:
   1. **The Power Cut**: BGP, probing and the telescope all collapsed.
   2. **The Firewall**: routes still announced, but nothing answers.
   3. **The Broken Route**: the routes and the hosts both collapsed, but the telescope's background hum barely moved. The flames show the pattern, not the cause.
5. **Correct:** candles relight, the map region glows, door to the Finale unlocks.
6. **Wrong:** the card burns, the Doctor explains which signal contradicts it, and the player picks again. Each wrong card counts one Mistake.

**Ghost events to keep on hand:**

1. The **Jul 8, 2022 Rogers outage (AS812)**. Real data captured from the IODA API (`bgp`, `ping-slash24` and `merit-nt`), shown with the `HISTORICAL_GHOST` badge when no live event has a clear verdict. The rules engine decides its verdict like any other event. If the captured `merit-nt` series is empty or the verdict is Inconclusive, the Rogers ghost is not used.
2. The **Oct 4, 2021 Facebook outage (AS32934)**, the fallback when Rogers is not clear. IODA has no series for that date, so it is not scored. It is an unscored Broken Route lesson built from RIPEstat data (a BGP withdrawal), shown with the `HISTORICAL_GHOST` badge and labeled "historical ghost". There is no card choice and no Mistake; the Doctor tells the story and the player continues to the Finale door.

**Doctor lines:**

| Moment | Line |
|---|---|
| Planchette stops | "The spirits point to {entity}. Something went wrong there {timeAgo}." |
| Reading candles | "The routes are at {bgpPct} percent of their own normal. The living answer at {probePct} percent. The background hum of the network sits at {telescopePct} percent." |
| Hint, Power Cut | "All three flames have fallen together. The routes are gone, the voices are gone, and even the background hum of the network has dropped. That is what a power cut looks like from outside." |
| Hint, Broken Route | "The routes and the voices have both fallen, but the background hum of the network is barely changed. The roads vanished from the map; the house may still be lit." |
| Hint, Firewall | "The routes are still announced to the world, yet no one answers. The door exists, but it is as if it were bolted from inside." |
| Hint, Inconclusive | "The evidence is incomplete or mixed, so no outage pattern can be named. The Doctor will not guess." |
| Wrong card, signal still up | "No. {contradictingSignal} is still at {value} percent of normal. A {wrongCard} would have taken it down too." |
| Wrong card, signal already fallen | "No. {contradictingSignal} has already fallen to {value} percent of normal. A {wrongCard} needs it to stay close to normal." |
| Correct | "Well read. {entity}: {cardName}, {verdictText}. The flames show the pattern, not the cause. Real people lost their connection to the world in this event. Remember that." |
| Facebook lesson | "This is a borrowed memory: in October 2021, a giant social network's BGP routes were withdrawn, as RIPEstat's data shows, a Broken Route pattern, told here as a historical ghost. No card to place, no cause to name." |

**Judge Tour:** planchette slides, the correct card flies onto it, the door unlocks. 12 seconds. With no clear live event it plays the Rogers ghost if clear, else the Facebook lesson, in the same 12 seconds.

## 8. FINALE: The Operating Theater (BGP + RPKI, about 3 minutes)

**Setting:** tiled operating theater. The monster (cables stitched into clay flesh, like your hand sprite) strapped to the table. Cables run from server racks on the walls into its chest. A CRT oscilloscope shows its heartbeat. A lectern holds the **RPKI Grimoire**. A big **Exorcism Lever** on the wall.

**Live data:**

1. **Breathing:** RIPE RIS Live BGP updates, throttled to max 4 pulses per second. Every pulse sends light down a cable into the chest. The chest rises with the update rate.
2. **The possession:** a real route that is **RPKI Invalid right now**. There are always some invalid announcements in the global routing table, so the game finds one through RIS Live and confirms it with RIPEstat. If none can be confirmed in time, use a ghost one captured by the nightly Crew job.

**Accuracy note:** the Facebook 2021 outage was a **withdrawal**, not an RPKI hijack. It belongs on Floor 2 and in the intro hook. The Finale needs a real **Invalid** captured from live data.

**Gameplay:**

1. **Calm phase (20s):** the monster breathes slowly. Player can walk around. The Doctor explains BGP.
2. **Possession:** the room turns red, the monster's eyes open, its chest flashes crimson, the CRT goes wild. A HUD alert: `RPKI STATE: INVALID (CURSED)`.
3. Player walks to the lectern and opens the **Grimoire** (2D overlay, clay book pages):
   1. Left page, **the Holy Seal (the ROA):** prefix `{roaPrefix}`, authorized origin `{roaAsn}`, max length `/{maxLength}`.
   2. Right page, **the Possession (the announcement):** prefix `{announcedPrefix}`, from origin `{announcedAsn}`.
4. Player must choose **why** it's cursed (2 clay seals to tap):
   1. **Wrong Origin**: the announcing ASN isn't the one in the ROA.
   2. **Too Specific**: the prefix is longer than the ROA's max length allows.
5. Then the player taps the **fake origin ASN** (or the offending prefix) to mark it.
6. Player walks to the **Exorcism Lever** and holds click for 2 seconds to pull it.
7. **Correct:** white light, choir chime, red drains from the room, the monster goes calm. HUD: `ROUTE REJECTED BY ROV`. The announcement stays Invalid (Cursed); it is never shown as Sealed.
8. **Wrong:** the monster strains against its straps, one strap breaks. 3 wrong tries = **Bad Ending**.

**Doctor lines:**

| Moment | Line |
|---|---|
| Enter | "Listen to it breathe. Every breath is a real routing update from somewhere on Earth. {updatesPerMin} a minute, tonight." |
| Calm explanation | "Networks tell each other which addresses they own. That is BGP. It runs on trust. And trust, my friend, can be possessed." |
| Possession | "There! {announcedAsn} claims {announcedPrefix}. The seal says otherwise." |
| Grimoire opens | "The Holy Seal is a ROA, signed by the true owner at their registry. It names who may announce these addresses, and how specific they may be." |
| Wrong Origin hint | "Compare the names. The seal blesses {roaAsn}. Who is speaking now?" |
| Too Specific hint | "The seal allows nothing longer than /{maxLength}. This announcement is /{announcedLength}." |
| Wrong pick | "No! You've cut the wrong strap. Read the seal again." |
| Lever pulled, correct | "Rejected! Any router that checks the seals will now refuse this route. That is Route Origin Validation. That is the exorcism." |

**Judge Tour:** possession triggers right away, the Grimoire opens with the answer highlighted, the lever pulls itself. 25 seconds.

## 9. THE ENDING

### Good ending (about 30 seconds)

| Time | Shot | Doctor VO |
|---|---|---|
| 0:00 | The monster's breathing slows. Its eyes close. The red cable glow turns calm green. | "It sleeps. For now." |
| 0:06 | Cut outside: the mansion at **dawn**. Cables glow green. The FRANKENET sign lights up letter by letter. | "Somewhere out there, a real network is still announcing what it should not. Tonight, you learned how to stop it." |
| 0:15 | The camera rises over the roof. The live ticker keeps scrolling. | "The internet is never finished. It is stitched together, every day, by people like you." |
| 0:22 | Fade to the **Autopsy Report**. | "Now... shall we examine *your* network?" |

### Bad ending (3 wrong tries in the Finale)

The monster breaks free. Lights die. A single CRT shows the bad route spreading across a world map. Doctor: "It spreads. Every router that trusts it, believes it. Without seals, lies travel at the speed of light." Then a button: **TRY THE FINALE AGAIN** (restarts only the Finale, not the whole game).

### Autopsy Report (results screen)

A clay medical chart on a clipboard:

1. **Time:** total run time.
2. **Mistakes:** per floor.
3. **Rank:** Intern / Resident / Surgeon / Exorcist (by time + mistakes).
4. **Tonight's real data:** every data source used, with its provenance badge and capture time. Example: "Floor 1: 3 traceroutes to 1.1.1.1, LIVE, 22:41 SGT".
5. **Buttons:** `CHECK YOUR OWN NETWORK` (opens Possessed mode), `SHARE` (social card), `TITLE`.

This screen is the bridge from game to real tool, and it's the moment for the demo video.

## 10. "IS YOUR NETWORK POSSESSED?" mode

**Flow:** title button -> clay input plate "Enter a domain, prefix or ASN" -> the Doctor: "Let me look inside." -> loading (the packet ghost drifts) -> the Inspection Vault.

**Vault stations (walk between them or click the HUD tabs):**

1. **RPKI Seal Altar:** each announced prefix as a seal. Gold = Sealed (Valid), red cracked = Cursed (Invalid, with reason), bare stone = Unprotected (NotFound). Coverage % on top.
2. **IODA Wall Chart:** 7 days of signals painted as a clay graph on the wall.
3. **Lantern Path:** a live traceroute from a probe region the player picks.
4. **Exorcism Scroll:** only if anything is Cursed or Unprotected. Unrolls with:
   1. The ROA to create at the right RIR portal (prefix, origin ASN, max length).
   2. ROV templates for Cisco IOS XR and MikroTik RouterOS v7, each with a COPY button.
   3. Share link `?possessed=AS13335`.

**Doctor verdict lines:**

| Result | Line |
|---|---|
| 100% Sealed | "Clean. Every route carries its seal. Whoever runs {asn} knows what they're doing." |
| Some Unprotected | "{pct} percent of your routes carry no seal. Anyone could claim them, and many routers would believe it. Here is your scroll." |
| Any Cursed, unauthorized origin ASN | "Cursed. {prefix} is announced by {asn}, but its ROA names a different origin. Either the ROA is out of date, or someone else is announcing your space. Check it now." |
| Any Cursed, maxLength violation | "Cursed. {prefix} is more specific than its ROA allows (max length /{maxLength}). Raise the ROA max length or stop announcing the more specific route." |
| Any Cursed, cause not reported | "Cursed. {prefix} is announced in a way its ROA does not allow; the cause was not reported. Check the ROA at your RIR." |

## 11. Game UI spec

**Look:** everything is clay. Dark charcoal plates, orange clay letters (from your button image), bone white for body text.

**Font:** one display font for titles that matches your hand-shaped letters (for example *Creepster* or a rounded hand-drawn face, check the license allows embedding), and one plain readable font for numbers and hop cards (for example *Inter* or *JetBrains Mono* for IPs). Never use the horror font for telemetry numbers.

**HUD layout while walking:**

```
+---------------------------------------------------------------+
| [FLOOR NAME]                         [LIVE / CACHED / GHOST]  |
|                                                               |
|                                                               |
|                           .  (clay dot crosshair)             |
|                                                               |
|                                                               |
| [Doctor subtitle line, 2 lines max, bottom center]            |
| [HEART HEALTH bar]                 [E] interact  [J] Journal  |
+---------------------------------------------------------------+
```

**Button states:** idle -> hover (rim brightens, button grows 4%, soft clay squish sound) -> pressed (squashes 5%, darker) -> disabled (desaturated, cracked).

**Transitions:** between floors, a 12 FPS stop-motion "clay smear" wipe (0.8s). Never a plain fade.

**Journal (J key):** a clay notebook that keeps every real fact learned so far (T568B order, what a silent hop means, the 3 outage types, ROA vs ROV). Doubles as the educational payoff for Net Route Academy viewers.

**Accessibility:**

1. Every color state also has text or an icon.
2. Subtitles for every Doctor line, on by default.
3. Option to turn off flashing lights (red strobes become slow pulses).
4. Mouse sensitivity slider.

## 12. Sound cue list (you produce these)

| ID | Where | Description | Length |
|---|---|---|---|
| `amb-title` | Title | Storm, wind, distant electric hum | Loop 60s |
| `amb-crypt` | Prologue | Dripping water, buzzing cables | Loop 45s |
| `amb-labyrinth` | Floor 1 | Stone echo, faint data chirps | Loop 60s |
| `amb-seance` | Floor 2 | Candles, low whispers, wooden creaks | Loop 60s |
| `amb-theater` | Finale | Heart monitor + machine hum (tempo can speed up) | Loop 30s |
| `sfx-btn-hover` | UI | Soft clay squish | 0.2s |
| `sfx-btn-press` | UI | Clay thud | 0.2s |
| `sfx-strand-place` | Prologue | Wire click into slot | 0.3s |
| `sfx-crimp` | Prologue | Metal crimp crunch | 0.8s |
| `sfx-spark` | Prologue / fails | Electric spark | 0.5s |
| `sfx-heartbeat` | Prologue / Finale | Single heavy thump | 0.6s |
| `sfx-lantern-strobe` | Floor 1 | Electrical crackle | Loop 1s |
| `sfx-planchette` | Floor 2 | Wood sliding on wood | 2s |
| `sfx-card-burn` | Floor 2 | Paper burning whoosh | 1s |
| `sfx-possession` | Finale | Distorted roar + alarm klaxon | 3s |
| `sfx-grimoire` | Finale | Heavy book opening | 1s |
| `sfx-lever` | Finale | Big lever + electrical surge | 2s |
| `sfx-exorcism` | Finale | Choir chime, purification | 3s |
| `mus-ending` | Good ending | Calm music box version of the main theme | 30s |
| `vo-doctor-*` | Everywhere | Doctor lines (optional; subtitles work without them) | |

Use only audio you made or have rights to. That covers the rules on copyrighted music in the demo video too.

## 13. Build order (matches the sprints)

1. Title screen + UI kit (buttons, cursor, fonts, transitions). Small, and it makes everything after it look finished.
2. Finale (carries the demo video).
3. Autopsy Report + Possessed mode.
4. Prologue, Floor 1, Floor 2.
5. Intro cutscene + endings.
6. Judge Tour pass across all floors.

## 14. Prompt to give Kiro

```
Read docs/STORYBOARD_AND_GAME_SCRIPT.md and all steering files. Create a spec called ui-kit-and-title in .kiro/specs/ui-kit-and-title/ covering section 11 (Game UI spec), the title screen from section 1, and asset loading from the folder layout in section 3. Use the existing images in public/assets/. Stop after the spec for my review.
```

After that, one spec per section: Finale (section 8), Ending + Autopsy (section 9), Possessed mode (section 10), then Prologue, Floor 1, Floor 2.
