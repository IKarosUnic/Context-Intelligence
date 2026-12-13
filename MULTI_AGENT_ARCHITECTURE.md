# MULTI_AGENT_ARCHITECTURE.md — how agents interoperate here

Status words are literal. "Shared files" is not "agent messaging".

## What really exists (Observed, 11 Dec 2026)

| Capability | Reality | Evidence |
|---|---|---|
| Shared read | YES — same repo files for every agent | AGENTS.md, PROJECT_*.md on disk |
| Shared write | YES, by convention — one owner per file/task | PROJECT_TASKS.md owner field; git status guard |
| Graph queries | YES — local CLI, agent-independent | graphify query/explain/path; 573 nodes/1427 edges |
| Graph via MCP | NOT ACTIVE — proposal only | .agents/mcp.json reviewed, not merged anywhere |
| Agent-to-agent messaging | NO documented direct channel | official docs checked; none found Antigravity↔Freebuff |
| Task delegation | FILE-BASED — task record in PROJECT_TASKS.md | MULTI_AGENT_CONTRACT.md fields |
| Result transfer | FILE-BASED — delivery report + handoff pointer | FREEBUFF_INTEGRATION_REPORT.md pattern |
| Context sync | MANUAL — each block updates PROJECT_* docs | AGENTS.md working rules |

## Roles

- **Antigravity = coordinator/integrator.** Splits large work, assigns
  independent tasks, reviews deliveries, resolves conflicts, keeps one
  architecture version. Only Antigravity marks INTEGRATED.
- **Freebuff/Buffy = executing agent.** Reads the contract, queries the
  graph, executes its owned task, delivers structured results. Desktop
  only in this environment (no CLI on PATH — Observed); the file
  contract makes the surface irrelevant.
- **Graphify = shared structural evidence.** Local CLI over
  graphify-out/graph.json. Regenerated only after relevant code change
  (`graphify extract . --code-only --no-cluster` or `graphify update .`).
  Provenance: graph mtime vs source mtimes + manifest.json AST hashes.
  Never the source of truth; never Graphify Cloud for this private repo.
- **Other agents (Codex, Claude Code, OpenCode)** join by reading the
  same AGENTS.md + PROJECT_* files. Claude Code may need CLAUDE.md
  precedence noted (official docs) — the files remain the contract.

## Flow

1. Coordinator writes task record (contract fields).
2. Owner cold-starts from files, runs the graph query named in the task.
3. Owner executes in its worktree/branch; touches only allowed files.
4. Owner runs validation commands, fills execution + result records.
5. Coordinator reviews, integrates once, updates PROJECT_STATE/DECISIONS.
6. Any later agent resumes from files + graph, without prior chat.

## Conflict prevention

One owner per task; parallel agents get independent worktrees; critical
files (manifest.yml, PROJECT_TASKS.md index, this architecture) are
written by one agent at a time; `git status` before/after proves which
files moved. Disputes go to the coordinator, not to silent overwrites.
