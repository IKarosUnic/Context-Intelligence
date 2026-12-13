# AGENTS.md — Context Intelligence (shared agent contract)

This file is the permanent instruction set for every agent that works in
this repository: Antigravity (coordinator), Freebuff/Buffy, Codex,
Claude Code, OpenCode and other MCP/AGENTS.md-compatible clients.
It does not depend on any one account, model or chat history.

## Read first, in this order

1. `PROJECT_STATE.md` — real, verifiable state.
2. `PROJECT_ARCHITECTURE.md` — what exists and how it connects.
3. `PROJECT_DECISIONS.md` — approved, rejected and pending decisions.
4. `PROJECT_TASKS.md` — task board. One task = one owner agent.
5. `PROJECT_HANDOFF.md` — abnormality and recovery notes.
6. `PROJECT_EVIDENCE.md` — observed vs inferred vs tested vs not verified.
7. `PROJECT_VALIDATION.md` — commands and results.
8. `PROJECT_NEXT_ACTION.md` — next executable block (when present).
9. `MULTI_AGENT_CONTRACT.md` — task/execution/result record format.
   `MULTI_AGENT_ARCHITECTURE.md` — roles and real connection limits.

Do not assume old reports are correct. Verify against code and the
Graphify graph. Reports such as `TASK_2_*.md` are history, not truth.

## Graphify (shared code graph)

- Graph lives at `graphify-out/graph.json` (local, code-only, no LLM).
- Query it before reading many files:
  `graphify query "<question>"`, `graphify explain "<path>::<Symbol>"`,
  `graphify path "<A>" "<B>"`.
- Do not regenerate needlessly. Regenerate only after code changes with
  `graphify . --code-only --no-cluster` (see `.agents/workflows/graphify.md`).
- Never enable Graphify Cloud / hosted MCP for this private repo.
- Exclusions are in `.graphifyignore` (node_modules, dist, build, .git).

## Working rules

- Antigravity is the coordinator and sole integrator. Other agents
  deliver changes; they do not integrate each other's work automatically.
- One task, one owner, one branch/worktree. No concurrent writes to the
  same branch or files. Parallel agents use independent worktrees.
- Every task record in `PROJECT_TASKS.md` states: id, owner, goal,
  allowed files, dependencies, acceptance criteria, validation commands,
  delivery protocol.
- Update the shared docs in the same block as the code change:
  state, tasks, evidence, validation, handoff. Keep the five labels
  distinct: Observed / Inferred / Implemented / Tested / Not verified.
  Never call something finished just because an agent implemented it.
- Deterministic core first. AI is interchangeable and optional. No
  inference may be presented as a confirmed fact.
- Human context first: role, responsibility, experience, workload and
  communication preference shape depth and language, transparently and
  correctably. Never stereotype; never saturate.

## Hard limits (owner authorisation required)

- No Forge deploy, install/update, scope or permission change.
- No destructive actions, no paid external services, no Graphify Cloud.
- No secrets, tokens or private payloads in the repository.
- Phase B is NOT authorised. Phase 0 real Atlassian payloads are a hard
  gate for D4, D5 and D8 (see `PROJECT_DECISIONS.md`).
- MCP servers: add only after reviewing command, permissions and origin.
  Never overwrite an existing `mcp_config.json`; merge only.

## Validation (local only unless stated)

Run from `context-intelligence/`:
`npm test` (182 tests), `npm run typecheck`, `npm run build:backend`,
and frontend `npm --prefix static/main-custom-ui run build`.
Separate: local validation / fixture validation / real Atlassian
validation. The last one is currently NOT VERIFIED (no Forge login in
this environment).
