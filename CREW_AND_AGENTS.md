# FRANKENET: Custom Agents and Kiro Crew setup

## Part 1: Custom agents (already in `.kiro/agents/`)

Custom agents are Markdown files in `.kiro/agents/`. The front matter holds the settings (model, tools, permissions, which steering to load). The body is the agent's system prompt. They live in the repo, so judges can see them.

| Agent | Role | Can edit code? | Model |
|---|---|---|---|
| `frankenet-lead` | Main builder. Implements spec tasks and calls the other three as sub-agents | Yes | Opus 5.5 |
| `network-accuracy-reviewer` | Checks RFC 6811 wording, ROA vs ROV, T568B, provenance badges, Doctor rules. Can call your MCP server to verify facts live | No (writes denied) | Opus 5.5 |
| `threejs-perf-auditor` | Hunts GPU memory leaks, missing dispose(), draw call bloat. Can run build and tsc only | No | Sonnet 5.5 (cheaper) |
| `kiroween-judge` | Scores you on the 5 official judging criteria and runs the submission audit | No | Opus 5.5 |

### How to use them

1. In Kiro IDE, switch the session's agent to `frankenet-lead` (agent picker in the chat panel). In the CLI: `/agent swap frankenet-lead`.
2. Work normally. When an adapter task is finished, the lead calls `network-accuracy-reviewer` on its own and fixes what fails.
3. You can also call one directly: "Use the network-accuracy-reviewer sub-agent on src/adapters/ripestat.ts".
4. End of each sprint: "Ask kiroween-judge for a full score."

### Why this scores well

1. It shows a real pattern: one builder plus read-only specialist reviewers, with permissions that block the reviewers from editing. That is a "thoughtful strategy to AI development", which is literally in the judging criteria.
2. It answers the write-up question "Did you create or use any custom agents? How did they impact your build?" with real files.
3. Keep a log: every time the reviewer catches a real bug, paste it into `docs/AGENT_CATCHES.md`. Those become your best write-up and blog material.

### Notes

1. If the model ID is rejected (names differ slightly between versions), change `model:` to whatever your selector shows, or remove the line to use your default.
2. Do not add a `hooks:` field inside these agent files. The IDE ignores agents that contain it. Your hooks already live in `.kiro/hooks/`.

## Part 2: Kiro Crew

Crew is Kiro's always-on side. It runs a local Gateway (`kirocrew gateway`, dashboard at http://localhost:5476) that keeps working while you are away: scheduled jobs, heartbeats that watch something until it changes, and a Task Runner you hand a spec to and walk away from. It reads your existing `.kiro` setup.

Important limits:

1. Jobs only fire while the Gateway is running. If your laptop sleeps, nothing runs.
2. Command jobs run through `sh -c`, so on Windows use WSL.
3. Jobs that run a script or command (no agent) use no model, so they cost **zero credits**. Only agent jobs spend credits.

### Use 1: Nightly ghost hunter (zero credits, recommended)

Grows your library of real outage and RPKI snapshots every night until Dec 4, so Ghost mode has fresh real data, not just Facebook 2021.

1. Add to `package.json` scripts: `"ghosts:capture": "node scripts/capture-ghosts.mjs"`
2. Test it once by hand: `npm run ghosts:capture`
3. Register the nightly job (3:17 AM, swap in your real repo path):

```
kirocrew cron add "frankenet-ghosts" "" --cron "17 3 * * *" --command "cd ~/frankenet && npm run ghosts:capture" --timeout 120 --no-persistent-session --minimal-context
```

4. Check it: `kirocrew cron list`. Run it now: `kirocrew cron trigger <job_id>`

### Use 2: Weekly judge review (spends credits, worth it)

Every Sunday morning, an agent reviews the week's work against the judging criteria so you start Monday knowing what to fix.

```
kirocrew cron add "frankenet-weekly-judge" "In ~/frankenet, act as the kiroween-judge agent: score the project on the 5 Kiroween criteria, run npm run audit:submit, and give me the 3 highest value fixes for this week." --cron "43 8 * * 0"
```

### Use 3: Deploy heartbeat

A heartbeat checks something about every minute and clears itself once the condition is met. Add a line to `~/.kiro/crew/workspace/HEARTBEAT.md` like:

```
Watch the latest Netlify deploy for frankenet. When it finishes, tell me whether it passed, and if it failed, show the first build error.
```

Good for the last week, when you are pushing often and don't want to keep refreshing Netlify.

### Use 4: Overnight Task Runner

For long, well specified, low risk work (the Prologue's clay props, sound wiring, README polish), hand Crew the spec before bed:

"Run the tasks in .kiro/specs/floor-0-cable-crypt/tasks.md. Run npm test after each task, checkpoint, and stop on the first failure."

Review the diff in the morning. Don't use it for the Finale or the data layer; keep those hands on.

### Optional: Best Kiro Crew App bonus ($1,000)

This needs a **separate public repo** for a Crew app, with its own description. A natural fit that reuses your code: **FRANKENET Night Watch**, a crewmate that watches IODA and RIPEstat for your saved ASNs and sends you a Doctor-style alert with a `?possessed=ASxxxx` deep link when something breaks. Only attempt it if the main game is done by about Nov 28. It's a side bonus, and the main entry matters far more. Check Kiro's Crew Apps docs for the current app format before starting.

## Part 3: What to say in the Devpost write-up

1. **Custom agents:** "One builder agent plus three read-only reviewers with permission rules that deny file writes. The accuracy reviewer caught N real bugs, for example ..." (pull from AGENT_CATCHES.md).
2. **Crew:** "A zero-credit nightly Crew job captured X real snapshots between Nov 12 and Dec 4, which feed Ghost mode. A weekly Crew agent job scored the build against the judging criteria."
3. **Surfaces compared:** IDE for specs and building, CLI for agent swaps and scripting, Crew for unattended work. The write-up asks how they differed, so note one honest pro and con for each.
