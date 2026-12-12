# PROJECT_VALIDATION.md — commands and results

Keep local / fixture / live validation separate. Live = NOT VERIFIED.

## Local (context-intelligence/)

| Command | Result (12 Dec 2026, L5 block) |
|---|---|
| `npm test` | 257 tests, 257 pass, 0 fail |
| `npm run typecheck` | exit 0 |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 |
| `forge lint --non-interactive` | 0 errors, 0 warnings, 1 approval (`MAJOR_VERSION_RULE`, scope change) |
| `forge deploy -e development --approve MAJOR_VERSION_RULE` | Deployed version 4.0.0 |
| `forge install --upgrade` (Jira + Confluence, one-atlas-xdza) | Both at version 4, Up-to-date |
| manifest vs `@forge/manifest` 13.10.0 JSON schema | VALID before `app.rovo`; the old schema rejects that new field |
| Live panel / Rovo / D4-D8 | NOT VERIFIED: no Atlassian session in the local browser |

## L3 benchmark (local, `test/adversarial.test.ts`)

| Case | Budget | Result |
|---|---|---|
| Blast radius, 500 nodes / 2,000 edges | < 2,000 ms, < 128 MiB heap | pass (see test output) |
| Section diff, 200-block document | < 1,000 ms | pass |

## Graphify (repo root, local only)

| Command | Result |
|---|---|
| `graphify . --code-only --no-cluster` | 880 nodes, 2384 edges (code-only, no LLM) |
| core → adapters/rovo/intelligence/@forge edges | 0 |
| orphan nodes | 1 (`static/main-custom-ui/src/vite-env.d.ts`) |
| `graphify query "readiness assessment gap detection panel"` | subgraph incl. Assessment, DetectionResult, runRules, panel tests |
| `graphify explain "context-intelligence/src/core/types.ts::DetectionResult"` | node L202, contained by types.ts |
| `graphify path processEvent DetectionResult` | 3 hops via eventPipeline.ts → types.ts |

Equivalent form note: the documented CLI is `graphify extract . --code-only
--no-cluster`; the bare form used here also worked (0.9.85). Prefer the
documented `extract` form in new instructions.

## Forge (read-only, this terminal)

`forge whoami` / `forge install list` / `forge deploy list --environment
development` → all fail: "Not logged in". Run from `context-intelligence/`
with the owner's authenticated session. No deploy/install was attempted.

## After code changes

`graphify update .` (AST-only, no API cost) keeps the graph current.
Regenerate fully only when extraction scope changes.
