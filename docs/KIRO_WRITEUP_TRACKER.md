# FRANKENET: Kiro write-up coverage tracker

Status as of Nov 17. Tick items as they become true. Only claim what actually happened.

## Spec-driven development: STRONG
- Specs: data-layer, engine-and-greybox, ui-kit-and-title, finale-gameplay.
- Review rounds caught design errors before code: Globalping must return all probes (Floor 1 corridors); Facebook 2021 is a withdrawal not a hijack; an Invalid route is "rejected by ROV", never "Sealed"; RIS Live failover would have left ~40 s dead air (changed to instant replay + background reconnect); failed floor mount left a stale id (now remount, else null).
- Vibe (Default mode) used for: scaffold, small fixes, upcoming polish pass. Write the honest comparison.

## Steering: STRONG
- product.md, network-accuracy.md, art-style.md (fileMatch on src/engine|floors|ui), threejs-conventions.md, workflow.md.
- Biggest win: workflow.md (built-in file tools instead of PowerShell scripts, fewer approvals, no push/delete without asking). network-accuracy.md kept ROA vs ROV and RFC 6811 wording correct.

## Property-based testing: STRONG
- IPv6 parser vs node net.isIPv6 oracle + independent RFC 5952 formatter; ASN normalizer; T568B permutations; collision no-tunnelling and stalled-frame (forced swept collision + 50 ms delta clamp); stop-motion idempotence (led to epsilon snap); scene manager leak-free over 20+ goTo.
- TODO: list any bug a property test actually found (check git history / AGENT_CATCHES.md).

## Custom agents: STRONG
- frankenet-lead, network-accuracy-reviewer (writes denied), threejs-perf-auditor (writes denied), kiroween-judge.
- Real catches (docs/AGENT_CATCHES.md): ::ffff:10.0.0.1 treated as public; missing 100::/64 and 3fff::/20; RFC 5952 mapped format; resolve.ts badge honesty (receivedAt window, future entries, provenance checks); RIS Live stall watchdog; AS0 per RFC 7607; InstancedMesh dispose leak; light budget overflow.
- TODO: run kiroween-judge before submission. Try an agent in Kiro CLI.

## Hooks: MEDIUM
- test-adapters-on-save (active), submission audit on Stop (active), spec-readme-sync (disabled: fired on every tasks.md tick and wasted credits; honest lesson).
- TODO: re-enable README hook near the end; consider one more useful hook.

## MCP: MISSING (biggest gap)
- .kiro/settings/mcp.json points to mcp-server/dist/index.js which does not exist yet.
- TODO: build frankenet-mcp (check_rpki, get_outage_signals, run_traceroute, capture_ghost_snapshot) wrapping existing adapters; use it in real work (accuracy reviewer verifying live, ghost capture).

## Kiro powers: MISSING
- TODO: ask Kiro which powers fit Three.js + Vite + Netlify + MCP; install 1-2 and use them for real.

## Surfaces (IDE / CLI / Web / Crew)
- IDE: everything so far. Web: looked at model list only.
- TODO: use CLI once (agent swap kiroween-judge). Optional: Crew nightly ghost capture (zero credits).

## Order after the Finale build
1. Powers  2. MCP server  3. Remaining floors gameplay  4. Hooks + CLI + judge agent near the end.
