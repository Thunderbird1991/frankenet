<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th><p><strong>KIROWEEN 2026 HACKATHON | MASTER ARCHITECTURE &amp;
DESIGN BIBLE</strong></p>
<p><strong>FRANKENET</strong></p>
<p><em>Stitched Together from the Real Internet: Live Telemetry 3D
Clay-Horror Game &amp; Network Health Diagnostic Engine</em></p>
<p>Creator: Adrian Tiamson (@Net Route / Net Route Academy / Diskarte AI
Labs) | Category: Frankenstein ($5k) + Overall ($30k) + Startup ($10k) |
Deadline: Dec 4, 2026 (2:00 PM PT)</p></th>
</tr>
</thead>
<tbody>
</tbody>
</table>

**PART I — HIGH-LEVEL SUMMARY**

**1. Executive Summary: How FRANKENET Works at a Glance**

FRANKENET is a browser-based, walkable 3D educational horror game and
real-time network diagnostics utility built with Three.js and Kiro.
Instead of using scripted enemies or random number generators, the
monster inside FRANKENET is stitched together from live global internet
telemetry. Whatever is breaking on the internet right now—congested
transit hops, country-scale blackouts, or BGP route
leaks/hijacks—literally drives the scares, lighting, and puzzles inside
the building.

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th><p><strong>THE CORE HOOK &amp; DUAL-MODE VALUE
PROPOSITION</strong></p>
<p><strong>The Narrative Hook:</strong> Dr. Frankenstein did not build a
man from corpses; he built the internet from dead networks, and tonight
it is waking up angry. Players enter his gothic telecom manor and climb
four distinct playable stages—from Physical Layer copper wiring up to
BGP cryptographic route validation—to exorcise the possessed
network.</p>
<p><strong>Mode 1 — The 4-Part Story Campaign (&lt;10 Mins):</strong> A
tightly scoped, first-person 3D horror run across The Cable Crypt
(Prologue), The Routing Labyrinth (Floor 1), The Seance Ward (Floor 2),
and The Operating Theater (Finale), narrated in plain English by 'The
Doctor' (a grounded AI narrator).</p>
<p><strong>Mode 2 — 'Is Your Network Possessed?' (Real Engineering
Tool):</strong> Users type any real domain, IPv4/IPv6 CIDR prefix, or
Autonomous System Number (ASN). FRANKENET procedurally builds a custom
haunted diagnostic room showing live RPKI validation states
(Sealed/Cursed/Unprotected), 7-day IODA outage history, Globalping probe
latency paths, and a 1-Click 'Exorcism Scroll' with copy-pasteable RPKI
ROA remediation configs for Cisco IOS-XR and MikroTik RouterOS v7.</p>
<p><strong>Mode 3 — 'Ghosts of Outages Past' (Offline Safety
Net):</strong> If the live internet is unusually quiet when a judge
tests the app, or if an upstream API rate-limits, the engine seamlessly
replays famous historical disasters—such as the October 4, 2021 Facebook
(AS32934) global BGP withdrawal—captured as deterministic JSON
snapshots.</p></th>
</tr>
</thead>
<tbody>
</tbody>
</table>

| **System Pillar**               | **How It Works in Summary**                                                                                                                  | **Primary Tech / Data Source**                                     | **Judging Criterion Targeted**       |
|---------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------|--------------------------------------|
| **1. Live Telemetry Pipeline**  | Browser WebSockets + serverless proxy fetch real traceroutes, outages, BGP updates, and RPKI states with provenance badges.                  | Globalping, IODA, RIPE RIS Live, RIPEstat, Cloudflare Radar        | Innovation / Idea & Potential Impact |
| **2. Walkable 3D Clay Engine**  | First-person WASD + PointerLock 3D rooms built with procedural plasticine PBR shaders, 3D TubeGeometry cables, and 12-FPS stop-motion ticks. | Three.js, GLTFLoader (.glb props), CanvasTexture HUDs              | Design & Presentation                |
| **3. Grounded AI Narrator**     | 'The Doctor' maps raw telemetry drops (BGP vs Active Probing) into plain-English gothic commentary without hallucinating.                    | Deterministic JSON System Prompt + Signal Correlation Rules        | Potential Impact & Design            |
| **4. Kiro-Native Architecture** | Specs per floor, 3 steering files, automated adapter test hooks on save, and an open-source FRANKENET MCP server.                            | Kiro IDE/CLI, .kiro/specs, .kiro/steering, .kiro/hooks, Custom MCP | Technological Implementation         |

**PART II — GAME DESIGN & INTERACTIVE SYSTEMS**

**2. Detailed Floor-by-Floor Gameplay & Network Mechanics**

To guarantee a high completion rate during judging while maintaining
deep technical authenticity, the campaign drops filler simulated rooms
and focuses strictly on four cohesive stages. A '90-Second Judge Tour'
toggle on the title screen also allows time-pressed judges to
auto-complete physical wiring and teleport directly to the climax of
each floor.

<table>
<colgroup>
<col style="width: 20%" />
<col style="width: 20%" />
<col style="width: 20%" />
<col style="width: 20%" />
<col style="width: 20%" />
</colgroup>
<thead>
<tr class="header">
<th><strong>Stage &amp; Room</strong></th>
<th><strong>OSI / Network Layer</strong></th>
<th><strong>Live Telemetry Feed</strong></th>
<th><strong>Interactive 3D Mechanic &amp; Win Condition</strong></th>
<th><strong>Target Playtime</strong></th>
</tr>
</thead>
<tbody>
<tr class="odd">
<td><strong>Prologue<br />
</strong>The Cable Crypt</td>
<td>Layer 1: Physical Layer (RJ45 / T568B)</td>
<td>None (Pre-fetches Floor 1 Globalping in background)</td>
<td>Walk up to the lifeless mechanical heart on the crypt wall. Arrange
8 copper clay strands into strict T568B pinout order (1: White/Orange,
2: Orange, 3: White/Green, 4: Blue, 5: White/Blue, 6: Green, 7:
White/Brown, 8: Brown) and crimp the latch to restore 1000BASE-T link
power.</td>
<td>30 – 45 sec</td>
</tr>
<tr class="even">
<td><strong>Floor 1<br />
</strong>The Routing Labyrinth</td>
<td>Layer 3: IP Routing, Hops &amp; Latency</td>
<td>Globalping REST API (Live Traceroutes)</td>
<td>Navigate a lost packet ghost down branching 3D stone hallways. Each
archway displays a real transit router ASN, IP, and RTT latency from
Globalping probes. High-latency (&gt;150ms) corridors strobe red with
electrical hazards; ICMP-filtered (* * *) hops are pitch dark. Pick the
lowest-latency path.</td>
<td>2 min</td>
</tr>
<tr class="odd">
<td><strong>Floor 2<br />
</strong>The Seance Ward</td>
<td>Macro Internet Outages &amp; Blackouts</td>
<td>Georgia Tech IODA v2 API</td>
<td>Inspect a candlelit 3D Ouija board world map where the wooden
planchette glides automatically to a country/ASN experiencing a live
anomaly. Listen to The Doctor's telemetry clues and place one of 3 clay
Tarot cards (Power Cut, Firewall Shutdown, or BGP Routing Failure) to
diagnose the root cause.</td>
<td>2 min</td>
</tr>
<tr class="even">
<td><strong>Finale<br />
</strong>The Operating Theater</td>
<td>BGP Control Plane &amp; RPKI Security</td>
<td>RIPE RIS Live WebSocket + RIPEstat + Cloudflare Radar</td>
<td>The stitched monster lies strapped to an operating table, chest
heaving to a throttled stream of live BGP updates. An RPKI-invalid route
possesses the monster. Open the 3D RPKI Grimoire lectern, compare the
announcing ASN against the cryptographic ROA ('Holy Seal'), select the
fake origin ASN, and pull the Exorcism Lever.</td>
<td>3 min</td>
</tr>
</tbody>
</table>

**2.1 Mode 2 in Detail: 'Is Your Network Possessed?' & The Exorcism
Scroll**

Last year's top Kiroween winners succeeded because they combined a
memorable game with a reusable utility. When a user selects 'Is Your
Network Possessed?' and inputs a domain (e.g., example.com), IP prefix
(e.g., 1.1.1.0/24), or ASN (e.g., AS13335), FRANKENET resolves the
resource and constructs a custom 3D inspection vault containing four
interactive stations:

- **1. The RPKI Seal Altar:** Queries RIPEstat RPKI validation and
  classifies the network's announced prefixes as Sealed (RFC 6811 Valid
  — golden cryptographic seal), Cursed (RFC 6811 Invalid due to
  unauthorized origin ASN or maxLength violation — glowing red cracked
  seal), or Unprotected (NotFound — exposed stone tablet).

- **2. The IODA Incident Wall Chart:** Plots the target ASN or country's
  last 7 days of BGP visibility, Active Probing, and Darknet signals
  from Georgia Tech IODA.

- **3. The Ceiling Lantern Path:** Runs a live Globalping traceroute
  from a user-selected probe region; each ceiling lantern represents a
  hop and flickers in proportion to its real RTT latency.

- **4. The Exorcism Scroll (1-Click Remediation Generator):** If the
  network is Unprotected or Cursed, clicking the central pedestal
  generates the exact RPKI Route Origin Authorization (ROA)
  specification (ASN, Prefix, MaxLength) plus copy-pasteable router
  configuration snippets for Cisco IOS-XR and MikroTik RouterOS v7,
  alongside a shareable deep link (?possessed=ASxxxx) and social card.

**PART III — VISUAL & TECHNICAL ARCHITECTURE**

**3. 3D Clay-Horror Engine & 2D-to-3D Asset Pipeline**

A critical technical challenge is ensuring that 2D claymation concept
images do not result in a flat, static point-and-click slideshow.
FRANKENET solves this by combining real, walkable First-Person Three.js
geometry (WASD + PointerLock mouse-look) with a hybrid 3-tier asset
pipeline:

- **Tier 1 — Image-to-3D (.glb) Hero Props:** Isolated 2D clay renders
  of the Monster on the Operating Table, the RPKI Grimoire Lectern, the
  Ouija World Map Table, and the Vintage CRT Oscilloscope are converted
  via Tripo3D / Meshy into textured .glb meshes loaded via
  THREE.GLTFLoader.

- **Tier 2 — Procedural Clay Shader & Dynamic 3D Cables:** Walls, gothic
  arches, branching Floor 1 corridors, and server racks are constructed
  in Three.js using a custom createClayMaterial() factory
  (MeshStandardMaterial with roughness: 0.88, metalness: 0.08, and a
  procedural canvas fingerprint/noise bumpMap). Over 24 sagging 3D
  Ethernet cables (THREE.TubeGeometry along CatmullRomCurve3) physically
  connect the server racks into the operating table, firing emissive
  light pulses down the tubes on every live BGP message.

- **Tier 3 — Stop-Motion 12-FPS Quantization + 2D Clay HUD:** While
  player camera rotation and WASD movement run at a smooth 60 FPS to
  prevent motion sickness, all monster breathing, candle flickering, and
  packet ghost bobbing are quantized to a 12-FPS stop-motion step clock
  (Math.floor(elapsed \* 12) / 12). Transparent 2D clay sprites form the
  bottom HUD ('BANISH THE CURSE' button, health bar, and Tarot
  overlays).

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th><strong>Three.js Procedural Clay Material &amp; 12-FPS Stop-Motion
Ticker (src/engine/clayMaterial.ts)</strong></th>
</tr>
</thead>
<tbody>
<tr class="odd">
<td>import * as THREE from 'three';<br />
<br />
export function createClayBumpTexture(): THREE.CanvasTexture {<br />
const canvas = document.createElement('canvas');<br />
canvas.width = 256; canvas.height = 256;<br />
const ctx = canvas.getContext('2d')!;<br />
ctx.fillStyle = '#808080';<br />
ctx.fillRect(0, 0, 256, 256);<br />
// Procedural thumbprint grooves and plasticine grain<br />
for (let i = 0; i &lt; 4000; i++) {<br />
const v = 110 + Math.floor(Math.random() * 36);<br />
ctx.fillStyle = `rgb(${v},${v},${v})`;<br />
ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);<br />
}<br />
const tex = new THREE.CanvasTexture(canvas);<br />
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;<br />
tex.repeat.set(4, 4);<br />
return tex;<br />
}<br />
<br />
const sharedBump = createClayBumpTexture();<br />
<br />
export function createClayMaterial(colorHex: number, emissiveHex =
0x000000): THREE.MeshStandardMaterial {<br />
return new THREE.MeshStandardMaterial({<br />
color: colorHex,<br />
emissive: emissiveHex,<br />
roughness: 0.88,<br />
metalness: 0.08,<br />
bumpMap: sharedBump,<br />
bumpScale: 0.035,<br />
});<br />
}<br />
<br />
// Inside main render loop: 60 FPS camera, 12 FPS stop-motion world
animation<br />
export function getStopMotionTime(elapsedSeconds: number): number
{<br />
return Math.floor(elapsedSeconds * 12) / 12;<br />
}</td>
</tr>
</tbody>
</table>

**PART IV — NETWORK & AI ENGINEERING**

**4. Live Telemetry Data Layer, Caching & 'The Doctor' AI**

Every external telemetry feed passes through a unified TypeScript
adapter layer with strict timeout protection, CORS handling, provenance
tagging (LIVE_STREAM, CACHED_SNAPSHOT, or HISTORICAL_GHOST), and
automatic fallback.

| **Telemetry Source**    | **Endpoint / Protocol**                               | **Browser CORS Status**    | **Rate Limits & Stream Quirks**                                                | **FRANKENET Engineering Strategy**                                                                                         |
|-------------------------|-------------------------------------------------------|----------------------------|--------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------|
| **Globalping**          | REST POST/GET api.globalping.io/v1/measurements       | Direct Browser OK          | ~250 unauthenticated measurements/hr; probes take 1.5–4s to finish traceroute. | Trigger Floor 1 measurement automatically when player enters the 30s Prologue so Floor 1 hallways load instantaneously.    |
| **RIPE RIS Live**       | WebSocket wss://ris-live.ripe.net/v1/ws/              | Direct Browser OK          | Unfiltered subscription floods browser with 1,000+ msg/sec and freezes WebGL.  | Filter subscription to collector 'rrc00' + type 'UPDATE' and sample through a 250ms ring buffer (max 4 visual pulses/sec). |
| **RIPEstat**            | REST GET stat.ripe.net/data/rpki-validation/data.json | Direct Browser OK (\*)     | Fast public REST API; returns RFC 6811 status and validating_roas array.       | Query directly from browser and cache per ASN+prefix in localStorage + ./data/cache/ripestat/ fallback JSON.               |
| **IODA (Georgia Tech)** | REST GET api.ioda.inetintel.cc.gatech.edu/v2/         | Partial / Flaky on errors  | Heavy global queries can stall 3–6s; occasional missing CORS headers on 5xx.   | Route through serverless proxy (/api/ioda) with a 60-second edge cache and pre-captured fallback snapshots.                |
| **Cloudflare Radar**    | REST GET api.cloudflare.com/client/v4/radar/bgp/...   | Blocked (Needs Bearer Key) | Requires secret API token in Authorization header.                             | Route strictly through serverless proxy (/api/radar-hijacks) cached every 5 minutes to seed Finale possession events.      |

**4.1 Grounding 'The Doctor' (AI Narrator Signal-Correlation Logic)**

Raw network telemetry contains numerical drops rather than human labels
like 'power blackout' or 'firewall block.' To prevent The Doctor from
hallucinating causes or introducing dead air, the AI narrator is
governed by a deterministic system prompt that enforces strict signal
correlation:

- **Physical / Power Blackout Rule:** Triggered when IODA Active Probing
  drops \>50% AND BGP Visibility drops \>50% simultaneously (both
  physical reachability and control-plane announcements vanished
  together).

- **Firewall / Traffic Shutdown Rule:** Triggered when Active Probing
  drops \>50% BUT BGP Visibility drops \<15% (routes are still
  advertised globally on BGP, but packets are being dropped inside the
  network perimeter).

- **Control-Plane / BGP Routing Failure Rule:** Triggered when BGP
  Visibility drops \>40% while Active Probing drop is \<30%, or when
  RIPEstat/Radar reports an RFC 6811 Invalid route origin announcement.

**PART V — MAXIMIZING TECHNOLOGICAL IMPLEMENTATION**

**5. Kiro Implementation Architecture (/.kiro Directory Blueprint)**

Technological Implementation is a core judging pillar, and the rules
require the /.kiro directory to be committed at the root of the public
GitHub repository (never inside .gitignore). FRANKENET demonstrates
mastery across five distinct Kiro capabilities:

| **Kiro Feature**                 | **Repository Path**                                                   | **Exact Role in Building FRANKENET**                                                                                                                | **Proof Shown in Video & Write-up**                                                           |
|----------------------------------|-----------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------|
| **Spec-Driven Dev**              | /.kiro/specs/{prologue,floor1,floor2,finale,data-layer,mcp}/          | Every floor, data adapter, and MCP server begins with requirements.md, design.md, and tasks.md before code generation.                              | Split-screen in Act V (2:15–2:28) comparing structured specs against vibe coding polish.      |
| **Steering Docs**                | /.kiro/steering/{network-accuracy,art-style,threejs-conventions}.md   | Enforces zero fake live data (mandatory provenance badges), T568B pinout accuracy, RFC 6811 terminology, and 60-FPS Three.js memory disposal.       | Zoom-in on network-accuracy.md rule forbidding Math.random() telemetry spoofing.              |
| **Custom MCP Server**            | /mcp-server/src/index.ts + /.kiro/settings/mcp.json                   | Wraps Globalping, IODA, and RIPEstat into 4 MCP tools (including capture_ghost_snapshot) so Kiro queries live internet data while coding levels.    | Live Kiro chat invocation in Act V (2:28–2:42) pulling real BGP/IODA data into ./data/cache/. |
| **Agent Hooks**                  | /.kiro/hooks/{adapter-test-on-save,readme-sync,pre-submit-audit}.json | Automatically runs Vitest schema tests against cached API snapshots whenever a data adapter is saved; audits LICENSE and .kiro tracking pre-commit. | Terminal toast notification shown in Act V (2:42–2:52).                                       |
| **Property-Based Testing (PBT)** | /src/adapters/\_\_tests\_\_/telemetry.pbt.test.ts                     | Uses fast-check to fuzz-test CIDR prefix parsers, ASN normalizers, and T568B wire permutations against arbitrary malformed strings.                 | Highlighted in the Devpost Kiro Write-up to answer the official PBT evaluation question.      |

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th><strong>Required Repository Tree (Public GitHub Root — Do NOT
gitignore /.kiro)</strong></th>
</tr>
</thead>
<tbody>
<tr class="odd">
<td>frankenet/<br />
├── LICENSE # MIT License (visible in GitHub About section)<br />
├── README.md # Auto-updated via Kiro Hook on spec changes<br />
├── .kiro/ # COMMITTED TO GIT (Strictly required by rules)<br />
│ ├── specs/<br />
│ │ ├── data-layer/ # requirements.md, design.md, tasks.md<br />
│ │ ├── frankenet-mcp/ # Custom MCP server specification<br />
│ │ ├── floor-0-cable-crypt/ # Prologue T568B RJ45 spec<br />
│ │ ├── floor-1-routing-labyrinth/ # Globalping 3D hallway spec<br />
│ │ ├── floor-2-seance-ward/ # IODA Ouija &amp; Doctor AI spec<br />
│ │ ├── floor-3-operating-theater/ # RIPE RIS Live + RPKI Finale
spec<br />
│ │ └── possessed-utility-mode/ # Network health check &amp; ROA
generator spec<br />
│ ├── steering/<br />
│ │ ├── network-accuracy.md # Zero fake telemetry + RFC 6811 &amp; T568B
rules<br />
│ │ ├── art-style.md # Clay-horror palette, lighting &amp; 12-FPS
rules<br />
│ │ └── threejs-conventions.md # Geometry disposal, instancing &amp;
60-FPS rules<br />
│ ├── hooks/<br />
│ │ ├── test-adapters-on-save.json # Runs Vitest + fast-check PBT on
adapter save<br />
│ │ └── pre-submission-audit.json # Verifies LICENSE, .kiro git tracking
&amp; build<br />
│ └── settings/<br />
│ └── mcp.json # Connects frankenet-telemetry MCP server<br />
├── mcp-server/ # Open-source FRANKENET MCP package<br />
│ └── src/index.ts # Globalping, IODA, RIPEstat &amp; Ghost capture
tools<br />
├── data/cache/ # Real telemetry snapshots + Oct 2021 FB BGP Ghost<br />
└── src/ # Three.js 3D Engine, Telemetry Adapters &amp; UI HUD</td>
</tr>
</tbody>
</table>

**PART VI — PRESENTATION & EXECUTION**

**6. 3-Minute Demo Video Storyboard & 25-Day Build Schedule**

Judges are not required to watch beyond 3:00 and may score primarily
from the video and write-up. The video timeline front-loads the live
telemetry hook, hits the Operating Theater climax before 1:40,
demonstrates real engineering value by 2:15, and dedicates a full 45
seconds to showcasing Kiro's workflow.

<table>
<colgroup>
<col style="width: 25%" />
<col style="width: 25%" />
<col style="width: 25%" />
<col style="width: 25%" />
</colgroup>
<thead>
<tr class="header">
<th><strong>Act &amp; Timestamp</strong></th>
<th><strong>Shots &amp; Visual Action on Screen</strong></th>
<th><strong>Live Telemetry / Proof Overlay</strong></th>
<th><strong>Voiceover (VO) &amp; Audio Cues</strong></th>
</tr>
</thead>
<tbody>
<tr class="odd">
<td><strong>Act I: The Hook<br />
0:00 – 0:15</strong></td>
<td>Shot 1–3: Split-screen of live IODA/Radar outage spike + lightning
hitting the 3D clay manor. Push-in to the monster jolting on the
table.</td>
<td>Live UTC badge + scrolling RIPE RIS WebSocket prefix ticker.</td>
<td>SFX: Thunder + defibrillator arc. VO: 'Right now, a network is
dying—and inside this building, it's waking up. This monster is made of
the real internet.'</td>
</tr>
<tr class="even">
<td><strong>Act II: The Stack<br />
0:15 – 1:05</strong></td>
<td>Shot 4 (Prologue): Crimping T568B RJ45 into the mechanical heart.
Shot 5 (Floor 1): Racing packet ghost through Globalping hop hallways.
Shot 6 (Floor 2): IODA Ouija planchette sliding + The Doctor
speaking.</td>
<td>T568B pinout HUD, Globalping JSON inspector, and IODA Active Probing
vs BGP chart.</td>
<td>Doctor AI Voice (4s unducked) diagnosing a firewall shutdown. VO
explaining physical layer, traceroute hops, and IODA outages.</td>
</tr>
<tr class="odd">
<td><strong>Act III: The Finale<br />
1:05 – 1:40</strong></td>
<td>Shot 7–9: The Operating Theater. Monster chest syncing to RIPE RIS
Live BGP stream, crimson possession by an invalid route, opening the
RPKI Grimoire, and pulling the Exorcism Lever.</td>
<td>Alert: RPKI STATE INVALID (CURSED) -&gt; ROA Signed Owner Verified
(SEALED).</td>
<td>SFX: Heart monitor, alarm klaxon, choir chime purge. VO explaining
BGP route hijacks and cryptographic RPKI ROA exorcism.</td>
</tr>
<tr class="even">
<td><strong>Act IV: Utility Mode<br />
1:40 – 2:15</strong></td>
<td>Shot 10–12: Typing a real ASN into 'Is Your Network Possessed?',
touring the generated health-check room, exporting the Exorcism Scroll
(Cisco/MikroTik ROA config), and flashing 'Ghosts of Outages Past'.</td>
<td>Engineer HUD: RPKI Coverage %, IODA 7-Day Incidents, Globalping P95
RTT + Social Card.</td>
<td>VO showing how network engineers get a real shareable health check
and how offline historical replay works.</td>
</tr>
<tr class="odd">
<td><strong>Act V: Built w/ Kiro<br />
2:15 – 3:00</strong></td>
<td>Shot 13–16: Screen recording inside Kiro IDE showing /.kiro/specs,
steering rules, live MCP server tool call, adapter save hook running
Vitest/PBT tests, and final CTA card.</td>
<td>Diagram of FRANKENET MCP Server + green terminal toast: Hook &amp;
Audit Passed.</td>
<td>VO detailing Spec-Driven Dev vs Vibe Coding, Steering guardrails,
custom open-source MCP server, and Agent Hooks.</td>
</tr>
</tbody>
</table>

**6.1 The 25-Day Build & Submission Schedule (Nov 10 – Dec 4, 2026)**

<table>
<colgroup>
<col style="width: 33%" />
<col style="width: 33%" />
<col style="width: 33%" />
</colgroup>
<thead>
<tr class="header">
<th><strong>Sprint Window</strong></th>
<th><strong>Primary Deliverables</strong></th>
<th><strong>Kiro Workflow &amp; Verification Gate</strong></th>
</tr>
</thead>
<tbody>
<tr class="odd">
<td><strong>Sprint 1: Nov 10 – Nov 16<br />
Foundation, Specs &amp; MCP</strong></td>
<td>Initialize public GitHub repo with MIT License. Create /.kiro/specs
and /.kiro/steering. Build &amp; test frankenet-mcp-server wrapping
Globalping, IODA, and RIPEstat. Populate ./data/cache/ including Oct
2021 Facebook BGP Ghost.</td>
<td>Record 15s clip of Kiro invoking the custom MCP server live (for
Shot 14). Verify /.kiro is tracked in git.</td>
</tr>
<tr class="even">
<td><strong>Sprint 2: Nov 17 – Nov 23<br />
The Finale &amp; Possessed Mode</strong></td>
<td>Build the walkable 3D Operating Theater (Three.js clay material, 3D
vein cables, CRT oscilloscope, RPKI Grimoire). Wire throttled RIPE RIS
Live WebSocket + RPKI exorcism. Build 'Is Your Network Possessed?' room
+ Exorcism Scroll config generator.</td>
<td>Configure Kiro Hook to run Vitest + fast-check PBT suite on every
adapter save.</td>
</tr>
<tr class="odd">
<td><strong>Sprint 3: Nov 24 – Nov 30<br />
Prologue, Floors 1–2 &amp; Doctor AI</strong></td>
<td>Build Prologue (T568B RJ45 wiring + 90s Judge Tour toggle), Floor 1
(Globalping 3D branching corridors), and Floor 2 (IODA Ouija board +
Tarot cards). Integrate 'The Doctor' grounded JSON narrator and convert
2D hero props to .glb.</td>
<td>Use Kiro Vibe Coding for 12-FPS stop-motion shader polish, lighting,
and sound design.</td>
</tr>
<tr class="even">
<td><strong>Sprint 4: Dec 1 – Dec 4<br />
Video, Blog, Social &amp; Submit</strong></td>
<td>Record &amp; edit the 3:00 YouTube demo video. Publish third-party
technical blog post (Bonus Blog Prize) and LinkedIn/X post starting with
#KiroweenHackathon26 (Social Blitz). Complete Devpost Kiro write-up and
startup verification fields.</td>
<td>Run pre-submission audit hook. Submit before Friday, Dec 4 at 2:00
PM PT (Saturday, Dec 5 at 6:00 AM SGT — target Thursday night SGT).</td>
</tr>
</tbody>
</table>
