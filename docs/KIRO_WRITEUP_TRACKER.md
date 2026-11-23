# FRANKENET: Kiro write-up coverage tracker

Status as of Nov 23. Tick items as they become true. Only claim what actually happened.

## Spec-driven development: STRONG
- Specs: data-layer, engine-and-greybox, ui-kit-and-title, finale-gameplay, prologue-gameplay (Quick Spec), floor1-gameplay.
- Review rounds caught design errors before code: Globalping must return all probes (Floor 1 corridors); Facebook 2021 is a withdrawal not a hijack; an Invalid route is "rejected by ROV", never "Sealed"; RIS Live failover would have left ~40 s dead air (changed to instant replay + background reconnect); failed floor mount left a stale id (now remount, else null); min 8 s calm so the BGP explanation always plays.
- Vibe (Default mode) used for: scaffold, small fixes, Netlify deploy, upcoming polish pass. Write the honest comparison.
- Observed: Kiro's agent picker lists built-in modes (Default, Spec, Quick Spec, Bug Fix, Plan) next to workspace custom agents.

## Steering: STRONG
- product.md, network-accuracy.md, art-style.md (fileMatch on src/engine|floors|ui; added charcoal clay), threejs-conventions.md, workflow.md.
- Biggest win: workflow.md (built-in file tools instead of PowerShell scripts, fewer approvals, no push/delete without asking). network-accuracy.md kept ROA vs ROV and RFC 6811 wording correct.
- Nov 23 evidence: in the get_outage_signals chat, Kiro treated a null IODA point as a data gap (not a zero) and called the result inconclusive instead of inventing an outage. Steering (network-accuracy + product) was auto-included in that chat.

## Property-based testing: STRONG
- IPv6 parser vs node net.isIPv6 oracle + independent RFC 5952 formatter; ASN normalizer; T568B permutations; collision no-tunnelling and stalled-frame (forced swept collision + 50 ms delta clamp); stop-motion idempotence (led to epsilon snap); scene manager leak-free over 20+ goTo.
- TODO: list any bug a property test actually found (check git history / AGENT_CATCHES.md).

## Custom agents: STRONG
- frankenet-lead, network-accuracy-reviewer (writes denied), threejs-perf-auditor (writes denied), kiroween-judge.
- Real catches (docs/AGENT_CATCHES.md): ::ffff:10.0.0.1 treated as public; missing 100::/64 and 3fff::/20; RFC 5952 mapped format; resolve.ts badge honesty; RIS Live stall watchdog; AS0 per RFC 7607; InstancedMesh dispose leak; light budget overflow; wrong T568B description in the storyboard itself ("blue split" -> green pair split around blue on 4-5); getBundledTraceroute built telemetry in the UI layer (moved to adapter).
- Debugging find: 56 failed RIPEstat calls traced to Node's 250 ms happy-eyeballs timeout (curl worked, node failed) -> net.setDefaultAutoSelectFamilyAttemptTimeout(1000).
- TODO: run kiroween-judge before submission. Try an agent in Kiro CLI.

## Hooks: MEDIUM
- test-adapters-on-save (active), submission audit on Stop (active, fires after every chat), spec-readme-sync (disabled: fired on every tasks.md tick and wasted credits; honest lesson).
- TODO: re-enable README hook near the end; consider one more useful hook.

## MCP: STRONG (5 tools, Nov 23)
- frankenet-telemetry server in mcp-server/ (MCP TS SDK, stdio, esbuild bundle at mcp-server/dist/index.js) reusing src/adapters, no separate HTTP clients.
- Tools: check_rpki, ris_live_sample, run_traceroute (Globalping, added with Floor 1), get_outage_signals (IODA bgp + ping-slash24, Nov 23), capture_ghost_snapshot.
- autoApprove: check_rpki, ris_live_sample, get_outage_signals. run_traceroute left manual on purpose (each call starts a real Globalping measurement and uses rate limit). capture_ghost_snapshot needs approval because it writes files. Kiro could not edit .kiro/settings itself (human edited mcp.json).
- Used live in Kiro chat: check_rpki AS13335 1.1.1.0/24 -> Valid; AS12654 93.175.147.0/24 (RIPE RPKI beacon) -> Invalid unauthorized-origin-asn, ROA AS196615; both LIVE_STREAM, validator routinator. Screenshot saved.
- Nov 23: get_outage_signals country SG 24 h -> BGP ~73,400 visible prefixes flat, ping /24 ~24,850-24,930 steady, both LIVE_STREAM, Doctor-style verdict inconclusive (no outage evidence). Screenshot for write-up.
- Lesson: a running chat keeps the tool list it started with, and the MCP server must be reconnected after a rebuild. An old chat fell back to web_fetch when the tool was missing; adding "if it is not available, stop and tell me" to the prompt stopped that.
- IODA adapter (data-layer P1-8 to P1-10b) uses a Netlify Function proxy at /api/ioda. The bgp + ping-slash24 split is the input for redesigning Doctor rule 3 in the Floor 2 spec.

## Kiro powers: DONE (Nov 22)
- Checked catalog: only Netlify Deployment fits the stack (MCP Developer power is Rust-only; BrowserStack/Kane need extra accounts).
- Netlify Deployment power installed; site "frankenet" created, linked, preview deploy built from netlify.toml (42 files). Login done by human in own terminal (interactive login hung in Kiro terminal).
- TODO at submission: production deploy to frankenet.netlify.app and make site public.

## Surfaces (IDE / CLI / Web / Crew)
- IDE: everything so far. Web: looked at model list only.
- TODO: use CLI once (agent swap kiroween-judge). Optional: Crew nightly ghost capture (zero credits).

## Order from here (Nov 23, ~172 bonus credits until Dec 1)
1. Browser playtest of the full run and the Judge Tour (0 credits), then one fix prompt for everything found.
2. Facebook ghost (data-layer P1-16 to P1-19) if credits allow, else Dec 1.
3. From Dec 1: Floor 2 gameplay spec (IODA + ghost, Doctor rule 3 redesign), Possessed mode, polish, hooks + CLI + judge agent + README + video + submit.