# FRANKENET build progress

## Setup (done Nov 15)
- Repo: github.com/Thunderbird1991/frankenet (private until ~Dec 1, MIT license, Node .gitignore)
- Local: Documents\Projects\frankenet, Kiro IDE, Kiro Pro (Auto model; Opus/Sonnet 5.x not offered in this region)
- Devpost draft created: name, elevator pitch, placeholder story. Hackathon 4,000 credit request still to do (deadline Dec 1).
- Steering: product, network-accuracy, art-style, threejs-conventions, workflow. Hook spec-readme-sync disabled until README has Features / How Kiro was used sections.

## Data layer spec (.kiro/specs/data-layer)
- P0 complete (P0-1 to P0-24): types, fetchJson, cache, bundled loaders, resolveTelemetry, ASN/CIDR/domain normalizers, T568B validator, property tests incl. IPv6 oracle, RIPEstat RPKI adapter, barrel, boundaries test.
- P1 RIS Live done (P1-11 to P1-14): live stream, 4 pulses/s throttle, replay sample, immediate replay on failure with background reconnect, stall watchdog, AS_SET + AS0 (RFC 7607) handling.
- State at Nov 15 23:08: 384 tests passing, typecheck clean, build OK, audit 9/9 green.
- Remaining P1: Globalping + hop ASN (P1-1 to P1-7), IODA + proxy (P1-8 to P1-10b), capture-fixtures finish (P1-15), Facebook ghost (P1-16 to P1-19), checkpoint P1-20. P2 Radar only after a token exists.

## Decisions made
- IPv4-mapped IPv6 prints as ::ffff:192.0.2.1 (RFC 5952 s5); other addresses pure hex.
- Only RIPEstat Invalid counts as RFC 6811. Radar hijack = "Cloudflare hijack detection".
- Globalping returns all probe results (Floor 1 needs one corridor per probe).
- Facebook 2021 ghost built from RIPEstat + IODA signals; which floor uses it decided in Floor 2 spec.
- Known issue for Floor 2 spec: Doctor rule 3 (BGP drop with probing up) rarely fires because withdrawn routes also kill probing. Redesign the rule there.
- Deferred to UI/Doctor specs: never guess a cause for RPKI "unspecified" invalids.
- docs/AGENT_CATCHES.md logs real bugs caught by the custom reviewer agents (write-up material).

## Next
1. Copy FRANKENET_UI_Assets.zip public/ folder into the repo and commit.
2. Create spec ui-kit-and-title (prompt is in the chat of Nov 15).
3. Then Finale spec (needs RIS Live + RPKI, both done).
