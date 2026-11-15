# Agent catches

Real findings from the `network-accuracy-reviewer` sub-agent, with what was wrong and how it was fixed.

## 2026-11-15: P0 normalizers and T568B (`cidr.ts`, `ip.ts`, `t568b.ts`)

Verdict: FAIL on first pass, 3 findings. `t568b.ts` passed (pin order, pairs, four pairs for 1000BASE-T).

| File | What was wrong | How it was fixed |
|---|---|---|
| `src/adapters/normalize/ip.ts` | `isGloballyRoutable('::ffff:10.0.0.1')` returned `true`. An IPv4-mapped IPv6 address matched no listed range, so a private or loopback IPv4 address written in IPv6 syntax would have triggered an ASN lookup. | Mapped addresses (`::ffff:0:0/96`) are unwrapped and checked against the IPv4 list. Tests added for private and public mapped addresses. |
| `src/adapters/normalize/ip.ts` | The IPv6 list lacked `100::/64` (discard-only, RFC 6666) and `3fff::/20` (documentation, RFC 9637). | Both added with boundary tests. `2001::/23` and `5f00::/16` are left out on purpose (they contain globally reachable blocks) and the reason is in a code comment. |
| `src/adapters/normalize/cidr.ts` | `formatCidr` prints IPv4-mapped addresses as `::ffff:c000:201`. RFC 5952 section 5 recommends the dotted form (`::ffff:192.0.2.1`). | **Not changed.** Requirement 9.5, design 9.2 and task P0-12 all specify pure hex output, and the reviewer rated it SHOULD-level. The deviation is now documented in a code comment. Decision for the maintainer: keep the spec, or change the spec and the formatter together. |

Reviewer limit: it checked the IANA ranges from memory, not against the live registry.

## 2026-11-15: P0-22 RIPEstat RPKI adapter (`ripestatRpki.ts` and its tests)

Verdict: PASS on all seven checks (1:1 state and game label mapping, Invalid names its cause, no "router creates a ROA" text, `AS13335` display, `RpkiState` produced only here, no `Math.random`, provenance and `capturedAt`). Two minor findings, neither needed a code change:

| File | Finding | Outcome |
|---|---|---|
| `src/adapters/__tests__/ripestatRpki.test.ts` | Said `scripts/capture-fixtures.mjs` does not exist. | **False positive.** The script exists on disk (it is untracked until committed, which is probably why the reviewer did not see it). It created the five fixtures in P0-20. |
| `src/adapters/ripestatRpki.ts` | Invalid with cause `unspecified` (a status not seen live) must never be turned into a guessed cause by the UI or the Doctor. | **Deferred to the UI and Doctor specs.** There is no UI or Doctor text yet to test. The adapter returns `unspecified`, and the design says the UI shows "cause not reported". |

Reviewer limit: the telemetry MCP tools were not available, so nothing was checked live. It did not review `cache/resolve.ts`, where badges are assigned.
