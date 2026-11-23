---
inclusion: always
---

# Network accuracy rules (non negotiable)

## Zero fake telemetry

1. Never use `Math.random()` or invented numbers for anything shown as telemetry. Randomness is allowed only for visual noise (clay grain, candle flicker).
2. Every telemetry value shown to the player carries a provenance badge: `LIVE_STREAM`, `CACHED_SNAPSHOT`, or `HISTORICAL_GHOST`.
3. Cached and ghost snapshots store `source` (URL or API name), `capturedAt` (ISO 8601 UTC) and the raw response. They are captured from real APIs, never hand written.

## Terminology

1. RPKI states follow RFC 6811: Valid, Invalid, NotFound. Game names map 1:1: Valid = Sealed, Invalid = Cursed, NotFound = Unprotected.
2. An Invalid can be caused by an unauthorized origin ASN or a maxLength violation. Say which one.
3. A ROA is created at the RIR portal by the prefix holder. Routers do Route Origin Validation (ROV). Never describe router config as "creating a ROA".
4. ASNs display as `AS13335`. Accept input as `13335`, `as13335`, `AS13335`.
5. Write "BGP route leak" and "BGP hijack" as distinct things. A leak is a valid route propagated beyond its intended scope. A hijack is an unauthorized origin or path.

## T568B pinout (exact)

Pin 1 White/Orange, 2 Orange, 3 White/Green, 4 Blue, 5 White/Blue, 6 Green, 7 White/Brown, 8 Brown.
1000BASE-T uses all four pairs.

## The Doctor's signal correlation rules (IODA)

Compare against the entity's own recent baseline, not absolute values.

1. **Power or physical blackout:** Active Probing drop over 50% AND BGP visibility drop over 50% and under 90%.
2. **Firewall or traffic shutdown:** Active Probing drop over 50% AND BGP visibility drop under 15%.
3. **BGP routing failure:** BGP visibility drop over 40% while Active Probing drop under 30% ("routes down, hosts up"), OR BGP visibility drop of 90% or more AND Active Probing drop over 50% ("routes gone"), OR an RFC 6811 Invalid origin reported by RIPEstat or Radar.
4. **Inconclusive:** anything else. The Doctor says the evidence is unclear. It never guesses.

The 90% boundary between rules 1 and 3 is a placeholder. It was set on 2026-11-23 and is checked against real two-signal events (see `docs/AGENT_CATCHES.md`). The signals show a pattern, not a cause: a verdict names the pattern, and no Doctor line may claim who or what caused it.

The rules engine decides the verdict. Any LLM only rephrases the verdict and may not change it.

## Router config output

1. Cisco IOS XR and MikroTik RouterOS v7 snippets are labeled "template, review before applying".
2. Use real vendor syntax. If unsure of exact syntax, say so in a code comment instead of inventing commands.
