# FRANKENET

A clay horror game where the monster is stitched together from the live internet, and a real network health tool. Built with Kiro for Kiroween 2026 (Frankenstein category).

> Status: project scaffold. Specs and gameplay are not built yet.

## Quick start

```bash
npm install
npm run dev
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build |
| `npm test` | Vitest |
| `npm run audit:submit` | Kiroween submission checklist (`scripts/audit-submission.mjs`) |
| `npm run ghosts:capture` | Save real API snapshots to `data/cache/ghosts/nightly` (`scripts/capture-ghosts.mjs`) |

## Layout

- `src/engine`, `src/floors`, `src/adapters`, `src/ui`: game code
- `mcp-server/src`: MCP server (planned)
- `netlify/functions`: server side proxies (planned)
- `data/cache`: real captured snapshots with source and capture time
- `docs`: design guide and storyboard
- `.kiro`: steering, agents, hooks, specs

## License

MIT, see `LICENSE`.

## Features

To be filled in before submission.

## How Kiro was used

To be filled in before submission.
