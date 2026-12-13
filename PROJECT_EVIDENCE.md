# PROJECT_EVIDENCE.md — observed vs inferred vs tested vs not verified

Labels: Observed / Inferred / Implemented / Tested / Not verified.

## MiniSearch BM25 + Block Diff + React Flow / Dagre (12 Dec 2026)

- Observed: Installed licenses verified — `minisearch` 7.2.0 (MIT), `diff` 9.0.0
  (BSD-3-Clause), `@types/diff` 7.0.2 (MIT), `@xyflow/react` 13.1.0 (MIT),
  `@dagrejs/dagre` 3.1.5 (MIT), `@types/dagre` 0.7.54 (MIT).
- Implemented: BM25 + fuzzy discovery index in `src/core/discovery.ts` (ephemeral,
  built only from `asUser()`-verified candidates); `diffWords`/`diffLines` block
  diffs in `src/core/adfDiff.ts` propagated strictly through P11-verified gaps;
  interactive `@xyflow/react` + `@dagrejs/dagre` causal graph with `<Controls>`,
  `<MiniMap>`, visual red/green diff panel, and local bundled CSS in `CausalPanel.tsx`.
- Tested: 322/322 tests pass; typecheck, backend build, UI build, CJS smoke check,
  and `forge lint --non-interactive` (No issues found) all pass. Built `panel.html`
  and `global.html` reference only local `./assets/...` files (Forge CSP-safe).
- Not verified: live Atlassian browser rendering/interaction of the updated UI.

## P1 block (12 Dec 2026)

- Observed: `forge whoami` is logged in as the owner in this session; the two
  installations on `one-atlas-xdza.atlassian.net` were version 4 ("Outdated")
  before the upgrade.
- Observed: `forge lint` reports 0 errors, 0 warnings and one approval,
  `MAJOR_VERSION_RULE`, for the `write:jira-work` scope.
- Implemented: code index bridge (`core/codeContext.ts`,
  `adapters/codeIndex.ts`, `saveCodeIndex`), profile views
  (`buildProfileView`), hydrated profile/code payloads for Rovo/MCP, guided
  subtask and context brief writes with preview, code index panel.
- Tested: 296 tests pass; typecheck, backend build and UI build exit 0.
- Tested: `forge deploy` produced v5.0.0 in development; both installs
  upgraded with the new scope.
- Not verified: the issue panel, role views, preview/confirm buttons, Rovo
  agent answers and any real Jira write. No browser session was driven in
  this block. Treat those as unconfirmed until the owner runs
  `PROJECT_NEXT_ACTION.md`.
- Inferred: the hydrated Rovo path (L7) now returns the populated brief; the
  code path is the same one the panel tested locally. Live answer not seen.
- Not verified: D4/D5/D8 real link literals and `parent` mapping.
