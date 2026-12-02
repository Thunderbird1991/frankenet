# FRANKENET

A clay horror game where the monster is stitched together from the live internet.

Demo video: coming soon
Live site: coming soon

## What it is

FRANKENET is a browser 3D game in a claymation style. You walk through four rooms and each one teaches a real networking idea using real data: RIPEstat RPKI validation, RIPE RIS Live BGP updates, Globalping traceroutes and IODA outage signals.

The same data powers **Possessed mode** ("Is your network possessed?"). You type a domain, prefix or ASN and it checks RPKI status, IODA signals and a live traceroute. If something is Cursed (RPKI Invalid) or Unprotected (NotFound), it shows the ROA to create at the right RIR portal and router ROV templates for Cisco IOS XR and MikroTik RouterOS v7. It also makes a share link (`?possessed=AS13335`).

Built with Kiro for Kiroween 2026 (Frankenstein category).

## The floors

- **Prologue, The Cable Crypt:** wire an RJ45 connector in T568B order and crimp it to wake the Heart Machine. No live data is shown.
- **Floor 1, The Routing Labyrinth:** three real Globalping traceroutes to the same target from different networks. Each is a corridor, and each hop is a lantern coloured by its RTT.
- **Floor 2, The Seance Ward:** read three IODA signals (BGP, active probing, telescope) as candles and decide what kind of outage it was. The default case is the Rogers outage of 2022-07-08 (AS812), shown from saved real IODA data. The Facebook 2021-10-04 case is an unscored lesson built from RIPEstat data.
- **Finale, The Operating Theater:** RIS Live updates make the monster breathe, then a real RPKI Invalid route "possesses" it. You read the ROA against the announcement, say why it is Invalid, and pull the lever. The route is rejected by ROV.

## Live, cached and ghost data

Every telemetry value shows a badge for where it came from, using the names in [`src/adapters/types.ts`](src/adapters/types.ts):

- `LIVE_STREAM`: fetched from the API just now.
- `CACHED_SNAPSHOT`: an earlier real response, saved with its source and capture time.
- `HISTORICAL_GHOST`: a real capture of a past event, such as Rogers 2022.

Snapshots under [`data/cache`](data/cache) are captured from the real APIs by scripts and never written by hand. Each stores `source`, `capturedAt` and the raw response. If an API is down, the adapters fall back to these bundled captures, so the game still runs and the badge shows what you are looking at. The title screen also shows the current data mode ([`src/ui/dataMode.ts`](src/ui/dataMode.ts)).

## How Kiro was used

More detail and dates are in [`docs/KIRO_WRITEUP_TRACKER.md`](docs/KIRO_WRITEUP_TRACKER.md).

**Specs** in [`.kiro/specs`](.kiro/specs): [data-layer](.kiro/specs/data-layer), [engine-and-greybox](.kiro/specs/engine-and-greybox), [ui-kit-and-title](.kiro/specs/ui-kit-and-title), [prologue-gameplay](.kiro/specs/prologue-gameplay), [floor1-gameplay](.kiro/specs/floor1-gameplay), [floor2-gameplay](.kiro/specs/floor2-gameplay), [finale-gameplay](.kiro/specs/finale-gameplay), [possessed-mode](.kiro/specs/possessed-mode) and [possessed-utility-mode](.kiro/specs/possessed-utility-mode) (superseded by possessed-mode, kept for reference). Spec review caught design errors before code, for example that Facebook 2021 was a BGP withdrawal and not a hijack.

**Steering** in [`.kiro/steering`](.kiro/steering):
- [`network-accuracy.md`](.kiro/steering/network-accuracy.md): no fake telemetry, RFC 6811 terms, ROA vs ROV. In one chat Kiro treated a null IODA point as a gap and called the result inconclusive.
- [`workflow.md`](.kiro/steering/workflow.md): use built-in file tools and ask before `git push`. In Kiro Web, Kiro quoted this rule.
- [`product.md`](.kiro/steering/product.md): the game must always run, so live data falls back to cached and ghost data.
- [`threejs-conventions.md`](.kiro/steering/threejs-conventions.md): network calls go through `src/adapters/`, never from a floor module.
- [`art-style.md`](.kiro/steering/art-style.md): one shared clay material and a fixed palette for `src/engine`, `src/floors` and `src/ui`.

**Custom agents** in [`.kiro/agents`](.kiro/agents): `frankenet-lead`, `network-accuracy-reviewer` (read only), `threejs-perf-auditor` (cannot edit source) and `kiroween-judge`. Two catches from [`docs/AGENT_CATCHES.md`](docs/AGENT_CATCHES.md):
- `isGloballyRoutable('::ffff:10.0.0.1')` returned `true`, so a private IPv4 address written as IPv6 would have triggered an ASN lookup. Mapped addresses are now unwrapped and checked as IPv4.
- `formatCidr` printed IPv4-mapped addresses in hex. It now prints the dotted form that RFC 5952 recommends.

**Hooks** in [`.kiro/hooks`](.kiro/hooks):
- `test-adapters-on-save`: runs the adapter tests when a file in `src/adapters` is saved.
- `submission-audit-on-stop`: runs `scripts/audit-submission.mjs` after each agent turn.
- `spec-readme-sync`: **disabled**. It fired on every `tasks.md` tick and wasted credits.

**MCP server** [`frankenet-telemetry`](mcp-server/src/index.ts) reuses `src/adapters` and has 5 tools: `check_rpki`, `run_traceroute`, `get_outage_signals`, `capture_ghost_snapshot` and `ris_live_sample`. Config is in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json). Only `check_rpki` and `ris_live_sample` are auto-approved. Traceroutes use Globalping rate limit and ghost capture writes files, so those need approval.

**Netlify power:** installed to deploy the site. [`netlify.toml`](netlify.toml) builds `dist` and proxies `/api/ioda/*` to a [Netlify Function](netlify/functions/ioda.ts).

**Kiro Web:** the 3D pass ran as cloud sessions. Prologue, Floor 1, Floor 2 and Finale each got their own branch and pull request, and three floor sessions ran in parallel. Kiro opened the PRs and they were merged on GitHub after review.

## Quick start

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build |
| `npm run typecheck` | Typecheck only |
| `npm test` | Vitest, single run |
| `npm run mcp:build` | Bundle the MCP server to `mcp-server/dist/index.js` |
| `npm run mcp:start` | Start the MCP server on stdio |
| `npm run audit:submit` | Kiroween submission checklist (`scripts/audit-submission.mjs`) |
| `npm run ghosts:capture` | Save real API snapshots to `data/cache/ghosts/nightly` |
| `npm run fixtures:capture`, `outage:capture`, `traceroute:capture`, `invalid:capture` | Capture real API responses for tests and fallbacks |

## Layout

- `src/adapters`: all network calls (RIPEstat, RIS Live, Globalping, IODA) and the cache
- `src/engine`: renderer, movement, collision, clay material, scene manager
- `src/floors`: `prologue`, `floor1`, `floor2`, `finale`
- `src/possessed`: Possessed mode logic
- `src/ui`: screens, HUD, title, clay UI kit
- `mcp-server/src`: the `frankenet-telemetry` MCP server
- `netlify/functions`: IODA proxy
- `data/cache`: real captured snapshots with source and capture time
- `public/assets`: backgrounds, sprites, GLB props, textures
- `docs`: design guide, storyboard, agent catches, progress notes
- `.kiro`: steering, agents, hooks, specs, MCP settings

## Tests

`npm test` runs 98 test files with 1002 tests (Vitest and fast-check property tests). They all passed when this README was written.

## License

MIT, see [`LICENSE`](LICENSE).
