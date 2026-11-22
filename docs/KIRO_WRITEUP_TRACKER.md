# FRANKENET: Kiro write-up coverage tracker

Status as of Nov 22. Tick items as they become true. Only claim what actually happened.

## Spec-driven development: STRONG
- Specs: data-layer, engine-and-greybox, ui-kit-and-title, finale-gameplay, prologue-gameplay (Quick Spec).
- Review rounds caught design errors before code: Globalping must return all probes (Floor 1 corridors); Facebook 2021 is a withdrawal not a hijack; an Invalid route is "rejected by ROV", never "Sealed"; RIS Live failover would have left ~40 s dead air (changed to instant replay + background reconnect); failed floor mount left a stale id (now remount, else null); min 8 s calm so the BGP explanation always plays.
- Vibe (Default mode) used for: scaffold, small fixes, Netlify deploy, upcoming polish pass. Write the honest comparison.
- Observed: Kiro's agent picker lists built-in modes (Default, Spec, Quick Spec, Bug Fix, Plan) next to workspace custom agents.

## Steering: STRONG
- product.md, network-accuracy.md, art-style.md (fileMatch on src/engine|floors|ui; added charcoal clay), threejs-conventions.md, workflow.md.
- Biggest win: workflow.md (built-in file tools instead of PowerShell scripts, fewer approvals, no push/delete without asking). network-accuracy.md kept ROA vs ROV and RFC 6811 wording correct.

## Property-based testing: STRONG
- IPv6 parser vs node net.isIPv6 oracle + independent RFC 5952 formatter; ASN normalizer; T568B permutations; collision no-tunnelling and stalled-frame (forced swept collision + 50 ms delta clamp); stop-motion idempotence (led to epsilon snap); scene manager leak-free over 20+ goTo.
- TODO: list any bug a property test actually found (check git history / AGENT_CATCHES.md).

## Custom agents: STRONG
- frankenet-lead, network-accuracy-reviewer (writes denied), threejs-perf-auditor (writes denied), kiroween-judge.
- Real catches (docs/AGENT_CATCHES.md): ::ffff:10.0.0.1 treated as public; missing 100::/64 and 3fff::/20; RFC 5952 mapped format; resolve.ts badge honesty; RIS Live stall watchdog; AS0 per RFC 7607; InstancedMesh dispose leak; light budget overflow; wrong T568B description in the storyboard itself ("blue split" -> green pair split around blue on 4-5).
- Debugging find: 56 failed RIPEstat calls traced to Node's 250 ms happy-eyeballs timeout (curl worked, node failed) -> net.setDefaultAutoSelectFamilyAttemptTimeout(1000).
- TODO: run kiroween-judge before submission. Try an agent in Kiro CLI.

## Hooks: MEDIUM
- test-adapters-on-save (active), submission audit on Stop (active), spec-readme-sync (disabled: fired on every tasks.md tick and wasted credits; honest lesson).
- TODO: re-enable README hook near the end; consider one more useful hook.

## MCP: DONE (Nov 22)
- frankenet-telemetry server in mcp-server/ (MCP TS SDK, stdio, esbuild bundle) reusing src/adapters: check_rpki, capture_ghost_snapshot (ripestat-rpki, writes real snapshots), ris_live_sample.
- autoApprove only read tools; capture_ghost_snapshot needs approval because it writes files. Kiro could not edit .kiro/settings itself (human edited mcp.json).
- Used live in Kiro chat: check_rpki AS13335 1.1.1.0/24 -> Valid; AS12654 93.175.147.0/24 (RIPE RPKI beacon) -> Invalid unauthorized-origin-asn, ROA AS196615; both LIVE_STREAM, validator routinator. Screenshot saved for write-up.
- TODO: use it during real work again (e.g. reviewer agent verifying, or capture a snapshot), add run_traceroute / get_outage_signals when Floor 1 / Floor 2 adapters exist.

## Kiro powers: DONE (Nov 22)
- Checked catalog: only Netlify Deployment fits the stack (MCP Developer power is Rust-only; BrowserStack/Kane need extra accounts).
- Netlify Deployment power installed; site "frankenet" created, linked, preview deploy built from netlify.toml (42 files). Login done by human in own terminal (interactive login hung in Kiro terminal).
- TODO at submission: production deploy to frankenet.netlify.app and make site public.

## Surfaces (IDE / CLI / Web / Crew)
- IDE: everything so far. Web: looked at model list only.
- TODO: use CLI once (agent swap kiroween-judge). Optional: Crew nightly ghost capture (zero credits).

## Order from here
1. Floor 1 (Globalping + corridors, add run_traceroute MCP tool)  2. Floor 2 (IODA + Facebook ghost, add get_outage_signals)  3. Possessed mode  4. Textures/instanced props support  5. Polish batch  6. Hooks + CLI + judge agent + README + video + submit.