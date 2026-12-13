# MULTI_AGENT_CONTRACT.md — common contract for every agent

One record per task execution. Any agent (Antigravity, Freebuff/Buffy,
Codex, Claude Code, OpenCode, a future account) fills this record in
`PROJECT_TASKS.md` + the delivery report. No chat history is required
to resume. Labels stay distinct: Observed / Inferred / Implemented /
Tested / Not verified.

## Task record (coordinator fills first)

| Field | Content |
|---|---|
| Task ID | e.g. T-PHASE0-001 |
| Coordinator | Antigravity (sole integrator) |
| Owner agent | agent identity that executes (never two owners) |
| Goal in one sentence |  |
| Scope / restrictions | allowed files, forbidden files, hard limits |
| Required context | PROJECT_* files + graph query to run first |
| Dependencies | tasks/decisions that must exist first |
| Acceptance criteria | observable, checkable statements |
| Validation commands | exact commands + where they run |
| Delivery protocol | DELIVERED → coordinator reviews → INTEGRATED |

## Execution record (owner fills during work)

| Field | Content |
|---|---|
| Agent identity | product + session/account-agnostic name (e.g. freebuff/buffy) |
| Files consulted | list (graph queries count: command + symbols found) |
| Evidence used | observations with source (file, command output, report) |
| Files modified | list; production files only if the task allows them |
| Tests run | command + result; "not re-run" is a valid, honest value |
| Decisions taken | only within scope; anything else goes to PROJECT_DECISIONS as Pending owner |
| Blockers | concrete missing input + who can unblock it |

## Result record (owner fills at delivery)

| Field | Content |
|---|---|
| Result state | Implemented / Tested / Not verified — each stated separately |
| Deliverable path(s) | report/file the coordinator integrates |
| Next action | one executable step + its owner |
| Handoff note | pointer in PROJECT_HANDOFF.md for the next agent |

## Rules that make transfer work

1. Cold start = files only: AGENTS.md → PROJECT_STATE → PROJECT_TASKS →
   graph query. If a fact is only in a chat, it does not exist.
2. One owner per task. Parallel work = separate worktrees/branches;
   never two writers on critical files (manifest, shared docs indexes).
3. Coordinator integrates. Owners deliver; they never merge each other.
4. Stale check before use: compare doc date + graph provenance
   (git HEAD + graphify-out/manifest.json mtimes) with current code.
   No source file newer than the graph = graph is current.
5. Graphify is evidence, not truth. Code + tests outrank the graph.
6. Secrets never enter records. MCP entries stay proposals until a
   human reviews command, permissions and origin.
