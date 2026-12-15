# PROJECT_VALIDATION.md — commands and results

Run from `context-intelligence/`. Labels: Tested / Not verified.

## MiniSearch BM25 + Block Diff + React Flow / Dagre (12 Dec 2026, Antigravity)

| Command | Result |
| --- | --- |
| `npm test` | 322 tests, 322 pass, 0 fail |
| `npm run typecheck` | exit 0 |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 (built in 1.85s, local CSS `context-CmSp3Wkr.css` 15.19 kB) |
| `forge lint --non-interactive` | No issues found |
| CJS smoke (`require('./dist/core/discovery.js')`, `adfDiff.js`) | `CJS OK: function function` |

## Editorial Causal Graph + Workflow + Export (12 Dec 2026, Antigravity)

| Command | Result |
| --- | --- |
| `npm test` | 315 tests, 315 pass, 0 fail |
| `npm run typecheck` | exit 0 |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 (built in 988ms) |

## P1 block (12 Dec 2026, Freebuff/Buffy)

| Command | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test` | 296 tests, 296 pass, 0 fail |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 |
| `forge lint --non-interactive` | 0 errors, 0 warnings, 1 approval (`MAJOR_VERSION_RULE`) |
| `forge deploy -e development --approve MAJOR_VERSION_RULE` | v5.0.0 deployed |
| `forge install --upgrade -p Jira -s one-atlas-xdza.atlassian.net -e development` | upgrade complete |
| `forge install --upgrade -p Confluence -s one-atlas-xdza.atlassian.net -e development` | upgrade complete |

## Not verified (live browser)

- The issue panel, the role views, the two confirmation buttons, the code
  index save, Rovo `Context Intelligence` agent and the `rovo:mcp` server
  were not clicked through in a browser in this session.
- `create-guided-subtask`, `publish-context-brief`, `link-discovered-source`:
  request payloads are built and tested locally; no live write was sent.
- Real Jira/Confluence payloads for D4/D5/D8 remain not verified.

## Graphify

Updated via `graphify update .` (12 Dec 2026): 4001 nodes, 7608 edges, 260 communities.

## P4 block validation (13 Dec 2026)

- `npm test` (from `context-intelligence/`): 347 tests, 347 pass, 0 fail (19 suites).
- `npm run typecheck`: exit 0.
- `npm run build:backend`: exit 0.
- `npm --prefix static/main-custom-ui run build`: exit 0 (292 modules, 2.08s).
- `forge lint --non-interactive`: No issues found.
- `forge deploy -e development --non-interactive`: Deployed version **6.2.0**.
- `forge install list`: `one-atlas-xdza.atlassian.net` (Jira required + Confluence) at version 6, Up-to-date.
- `forge deploy -e production --non-interactive`: Deployed version **3.2.0**.
- Live browser verification of P4 UI flows: Not verified.

## Codegeist 2026 English UI + Judge README (13 Dec 2026, Antigravity)

- `npm test` (from `context-intelligence/`): 351 tests, 351 pass, 0 fail (19 suites).
- `npm run typecheck`: exit 0.
- `npm run build:backend`: exit 0.
- `npm --prefix static/main-custom-ui run build`: exit 0 (292 modules, 3.06s).
- `forge lint --non-interactive`: No issues found.
- Custom UI Spanish-string audit (`static/main-custom-ui/src/`): 0 matches remaining.
- Live Atlassian browser verification, Forge sharing link, Devpost submission, and YouTube demo: Not verified (require owner login/browser).
