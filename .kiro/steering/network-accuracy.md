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

Compare each signal against the entity's own recent baseline, not absolute values. Three IODA signals: BGP (`bgp`), Active Probing (`ping-slash24`) and the Telescope (`merit-nt`). The baseline is the median of the signal's non-null points before the event inside the 12 hour window, with at least 6 points. The event level is the lowest level the signal held for 3600 s (`ceil(3600 / step)` consecutive non-null points; a single point never counts). The drop is `1 - level / baseline`.

1. **Power or physical blackout:** BGP drop over 50% AND Active Probing drop over 50% AND Telescope drop over 50%. Needs all three signals.
2. **BGP routing failure (Broken Route):** BGP drop over 50% AND Active Probing drop over 50% AND Telescope drop of 25% or less. Needs all three signals.
3. **Firewall or traffic shutdown:** Active Probing drop over 50% AND BGP drop of 15% or less. Needs only BGP and Active Probing; a missing Telescope does not block this verdict.
4. **Inconclusive:** anything else, including a Telescope drop above 25% and up to 50% while BGP and Active Probing are over 50%, and any case where BGP or Active Probing is missing (or the Telescope is missing and rule 3 does not match). The Doctor says the evidence is unclear. It never guesses.

The signals show a pattern, not a cause: a verdict names the pattern, and no Doctor line may claim who or what caused it.

The rules engine decides the verdict. Any LLM only rephrases the verdict and may not change it.

## Router config output

1. Cisco IOS XR and MikroTik RouterOS v7 snippets are labeled "template, review before applying".
2. Use real vendor syntax. If unsure of exact syntax, say so in a code comment instead of inventing commands.
