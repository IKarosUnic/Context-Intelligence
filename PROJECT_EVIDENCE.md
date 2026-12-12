# PROJECT_EVIDENCE.md — observed vs inferred vs tested vs not verified

Labels: Observed / Inferred / Implemented / Tested / Not verified.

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
