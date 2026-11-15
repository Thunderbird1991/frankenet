# FRANKENET: Follow-up prompts for Kiro

Paste these one at a time after the kickoff prompt. Each one assumes the previous step is reviewed and merged. Model: Claude Opus 5.5 for specs and hard logic. Switch to Sonnet 5.5 (cheaper) for polish, CSS and repetitive tasks.

## Sprint 1 (Nov 11 to Nov 16): Foundation, data layer, MCP

**1. After you review the data-layer spec**
```
Spec approved. Implement .kiro/specs/data-layer/tasks.md one task at a time. After each task, run the adapter tests and show me the result before moving on. Before writing each adapter, fetch the official API docs and confirm the endpoint and response fields. Do not guess.
```

**2. MCP server spec**
```
Create the frankenet-mcp spec in .kiro/specs/frankenet-mcp/ (requirements.md in EARS format, design.md, tasks.md). It wraps our data-layer adapters as 4 MCP tools: run_traceroute, get_outage_signals, check_rpki, capture_ghost_snapshot. capture_ghost_snapshot must save the raw real response with source and capturedAt into data/cache/. Use the official MCP TypeScript SDK over stdio. Stop after the spec for review.
```

**3. Capture the ghosts (do this live on camera for the video, Shot 14)**
```
Using the frankenet-telemetry MCP server, capture real ghost snapshots into data/cache/ghosts/:
1. RIPEstat historical routing data for AS32934 around 2021-10-04 15:30 to 22:00 UTC (the Facebook withdrawal).
2. Current RPKI validation for AS13335 and 1.1.1.0/24.
3. The last 7 days of IODA signals for one country with a notable recent event.
Show me each file's source and capturedAt when done.
```

## Sprint 2 (Nov 17 to Nov 23): Finale and utility mode

**4. Finale spec**
```
Create the floor-3-operating-theater spec. Read the Finale section of docs/FRANKENET_Master_Guide.md and all steering files first. Include: monster breathing synced to the throttled RIS Live ring buffer, 24 TubeGeometry cables with emissive pulses per BGP message, CRT oscilloscope, RPKI Grimoire comparing announcing origin ASN against the ROA, Exorcism Lever, and a ghost fallback using the AS32934 snapshot. Every live value shows a provenance badge. Stop after the spec.
```

**5. Utility mode spec**
```
Create the possessed-utility-mode spec. Input accepts domain, IPv4/IPv6 CIDR, or ASN. Four stations: RPKI Seal Altar, IODA 7-day wall chart, Globalping lantern traceroute, Exorcism Scroll. The Scroll outputs (a) the ROA to create at the correct RIR portal and (b) ROV router templates for Cisco IOS XR and MikroTik RouterOS v7, per the network-accuracy steering. Add the ?possessed=ASxxxx deep link and an Open Graph social card. Stop after the spec.
```

## Sprint 3 (Nov 24 to Nov 30): Prologue, Floors 1 and 2, The Doctor

**6. Three floor specs in one go**
```
Create three specs: floor-0-cable-crypt, floor-1-routing-labyrinth, floor-2-seance-ward, following the guide and steering. Include the 90 Second Judge Tour toggle that auto-solves each floor. The Prologue must prefetch the Floor 1 Globalping measurement. Stop after the specs.
```

**7. The Doctor**
```
Implement The Doctor as src/doctor/: a pure rules engine that applies the IODA signal correlation rules from network-accuracy.md and returns { verdict, evidence, confidence }. Add fast-check property tests proving the verdict never changes when only the narration layer changes. Narration uses a bank of gothic template lines; an optional LLM rephrasing step is behind a feature flag and may not alter the verdict.
```

**8. Polish pass (vibe mode is fine here, switch to Sonnet 5.5)**
```
Vibe pass on visuals only, no logic changes: tune the 12 FPS stop motion on candles, monster breathing and packet ghosts; add lightning flashes on telemetry spikes; check 60 FPS on the Finale with the dev tools performance panel and fix the top 3 costs.
```

## Sprint 4 (Dec 1 to Dec 4): Ship it

**9. Pre-ship review**
```
Run npm run audit:submit and npm run build. Then act as a hackathon judge: play through with the network offline (ghost mode only) and list anything that breaks, throws, or shows a value without a provenance badge. Fix only those issues.
```

**10. Kiro write-up draft**
```
Draft docs/KIRO_WRITEUP.md for the Devpost "How Kiro was used" section. Cover, with real file paths from this repo: spec-driven vs vibe coding (where we used each and why), the 3 steering files and which rule made the biggest difference, the 3 hooks and what they automated, the frankenet-telemetry MCP server and what it made possible, which bugs the fast-check property tests caught, and which Kiro surfaces and model we used. Plain English, no hype.
```

## Optional extras worth a few points in the write-up

1. **Custom agent:** ask Kiro to create a `network-accuracy-reviewer` custom agent that only reviews diffs against `network-accuracy.md`. Run it before each merge.
2. **Kiro Crew:** schedule a nightly Crew job that calls `capture_ghost_snapshot` so the ghost library grows with real events up to submission day. Mention it in the write-up. A full Crew app is only needed if you go for the Best Kiro Crew App bonus.
3. **Kiro powers:** ask Kiro "which powers fit a Three.js + Netlify + MCP project?" and install one or two that genuinely help (for example a testing or deployment power), so you can answer the powers question honestly.
