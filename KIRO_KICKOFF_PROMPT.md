# FRANKENET: Kiro Kickoff Prompt

How to use: open the empty `frankenet` repo in Kiro IDE, copy the `.kiro/` folder and `scripts/` folder from this kit into the repo root, set the model to **Claude Opus 5.5**, start a **Spec** session, and paste everything below the line.

---

You are the lead engineer on FRANKENET, my solo entry for the Kiroween 2026 hackathon (Frankenstein category). Deadline is Friday Dec 4, 2026, 2:00 PM PT. Today is Nov 11. I am a network engineer (CCNP Enterprise), so network accuracy matters more to me than flashy shortcuts.

## What FRANKENET is

A browser based, first person 3D clay horror game (Three.js) where the monster is stitched together from LIVE internet telemetry. Whatever is breaking on the real internet right now drives the scares, lighting and puzzles. Story: Dr. Frankenstein built the internet from dead networks, and tonight it wakes up angry. The player climbs his gothic telecom manor and exorcises the possessed network.

Three modes:

1. **Story campaign (under 10 minutes), 4 stages**
   1. Prologue, The Cable Crypt (Layer 1): arrange 8 clay copper strands into T568B order and crimp to restart the mechanical heart. Prefetch the Floor 1 Globalping traceroute in the background while this plays.
   2. Floor 1, The Routing Labyrinth (Layer 3): branching stone hallways, one archway per real traceroute hop showing ASN, IP and RTT from Globalping. Over 150 ms strobes red, `* * *` hops are pitch dark. Pick the lowest latency path.
   3. Floor 2, The Seance Ward (outages): a 3D Ouija world map. The planchette glides to a country or ASN with a live IODA anomaly. Player places one of 3 clay Tarot cards (Power Cut, Firewall Shutdown, BGP Routing Failure) to diagnose it.
   4. Finale, The Operating Theater (BGP + RPKI): the monster's chest breathes to a throttled RIPE RIS Live BGP stream. An RPKI invalid route possesses it. Player opens the RPKI Grimoire, compares the announcing origin ASN to the ROA, picks the fake origin and pulls the Exorcism Lever.
   5. A "90 Second Judge Tour" toggle on the title screen auto completes the puzzles and jumps to each climax.
2. **"Is Your Network Possessed?" (real utility):** user enters a domain, IPv4/IPv6 prefix, or ASN. FRANKENET builds a haunted inspection vault with 4 stations: RPKI Seal Altar (RIPEstat validation: Valid = Sealed, Invalid = Cursed, NotFound = Unprotected), IODA 7 day incident wall chart, Globalping ceiling lantern traceroute, and the Exorcism Scroll (remediation generator, see correction below). Shareable deep link `?possessed=AS13335`.
3. **"Ghosts of Outages Past" (offline safety net):** if live data is quiet or rate limited, replay real captured snapshots, headlined by the Oct 4, 2021 Facebook AS32934 BGP withdrawal.

The Doctor: an AI narrator that explains telemetry in plain English with gothic flavor and must never invent causes.

## Full design reference

The complete design bible is in `docs/FRANKENET_Master_Guide.md` (I will add it). Treat it as the source of intent. Where it conflicts with the corrections below, the corrections win.

## Corrections to the design bible (these override it)

1. **ROA vs ROV.** A router cannot create a ROA. The Exorcism Scroll must output two separate things:
   1. The ROA to create at the RIR portal (prefix, origin ASN, maxLength), with a note on which RIR portal (APNIC, RIPE NCC, ARIN, LACNIC, AFRINIC) owns the prefix.
   2. Route Origin Validation (ROV) config for the router: Cisco IOS XR (RPKI cache server under `router bgp` plus a route policy that drops `validation-state is invalid`) and MikroTik RouterOS v7 (`/routing/rpki` plus a filter on `rpki invalid`). Label both as templates and keep syntax true to vendor docs.
2. **Hooks use the Kiro IDE 1.0 format:** `.kiro/hooks/<name>.json` with `"version": "v1"` and a `hooks` array. Manual trigger hooks no longer exist, so the submission audit runs on the `Stop` trigger and as `npm run audit:submit`. The hook files are already in `.kiro/hooks/`.
3. **The Doctor is deterministic first.** A pure TypeScript rules engine decides the diagnosis from the signal correlation rules (in `network-accuracy.md` steering). An LLM is optional and only rephrases the already decided verdict. If no LLM key is configured, use a bank of hand written gothic template lines. Judges must never need an API key to play.
4. **Ghost snapshots must be real data**, captured from the real APIs (RIPEstat has historical BGP data for Oct 4, 2021) with source URL and capture timestamp stored in the JSON. Never hand write or randomize telemetry.
5. **One spec folder naming scheme** (the bible has two). Use exactly: `data-layer`, `frankenet-mcp`, `floor-0-cable-crypt`, `floor-1-routing-labyrinth`, `floor-2-seance-ward`, `floor-3-operating-theater`, `possessed-utility-mode`.
6. **Hosting:** Vite static build on Netlify, server side proxies as Netlify Functions at `/api/ioda` and `/api/radar-hijacks`. The Cloudflare Radar token lives only in Netlify env vars, never in client code or the repo.
7. **Verify every external API shape before coding the adapter.** Use the frankenet-telemetry MCP server (once built) or fetch the official docs. Do not guess endpoint paths or response fields.

## Tech stack

TypeScript (strict), Vite, Three.js (GLTFLoader, PointerLockControls), Vitest, fast-check for property based tests, Node MCP server using the official MCP TypeScript SDK, Netlify Functions. MIT license. No backend database.

## Hard rules

1. Read every file in `.kiro/steering/` before planning. They are law.
2. Every visible telemetry value carries a provenance badge: `LIVE_STREAM`, `CACHED_SNAPSHOT`, or `HISTORICAL_GHOST`.
3. Every adapter has a timeout, a CORS aware path, and falls back to cached then ghost data. Nothing ever throws to the player.
4. `.kiro/` is committed to git and must never appear in `.gitignore`.
5. Keep changes surgical. Do not rewrite working modules to "clean up" unless a task asks for it.
6. When unsure about a network fact, stop and ask me rather than guessing.

## Build order (follow this, one spec at a time)

1. **Spec: `data-layer`** (do this first, everything depends on it). Typed adapters for Globalping, RIPE RIS Live, RIPEstat RPKI validation, IODA, Cloudflare Radar. Shared `Provenance` type, timeout wrapper, cache layer (localStorage plus `data/cache/` JSON), ghost fallback. Input normalizers for domain, CIDR (v4 and v6) and ASN. Property based tests with fast-check for the CIDR parser, ASN normalizer and T568B validator.
2. **Spec: `frankenet-mcp`.** MCP server in `mcp-server/` exposing 4 tools: `run_traceroute` (Globalping), `get_outage_signals` (IODA), `check_rpki` (RIPEstat), `capture_ghost_snapshot` (writes a real snapshot into `data/cache/` with source and timestamp). Wire it in `.kiro/settings/mcp.json` (already stubbed).
3. **Spec: `floor-3-operating-theater`** (the climax first, it carries the demo video).
4. **Spec: `possessed-utility-mode`.**
5. **Specs: `floor-0-cable-crypt`, `floor-1-routing-labyrinth`, `floor-2-seance-ward`.**

## Your first task right now

1. Scaffold the repo: `package.json`, Vite + TypeScript config, `LICENSE` (MIT, holder "Adrian Tiamson"), `README.md` stub, `.gitignore` (without `.kiro`), folders `src/engine`, `src/adapters`, `src/floors`, `src/ui`, `mcp-server/src`, `netlify/functions`, `data/cache`, `docs`, plus the `audit:submit` npm script pointing to `scripts/audit-submission.mjs`.
2. Then create the `data-layer` spec: write `requirements.md` (EARS format), `design.md`, and `tasks.md` in `.kiro/specs/data-layer/`. Stop after the spec and let me review before implementing.
