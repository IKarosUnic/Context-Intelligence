# PROJECT_VALIDATION.md — commands and results

Run from `context-intelligence/`. Labels: Tested / Not verified.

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

`graphify-out/graph.json` was not regenerated in this block. Regenerate after
review with `graphify . --code-only --no-cluster`.
