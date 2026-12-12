# PROJECT_HANDOFF.md — handoff between agents

## P1 block status (12 Dec 2026, Freebuff/Buffy)

- Delivered: live-hydrated Rovo/MCP reads (already in L7, now also carry the
  profile and code matches), `src/core/codeContext.ts` plus KVS adapter and
  `saveCodeIndex` resolver, practical profile views (startup / compact /
  coordination), `create-guided-subtask` and `publish-context-brief` actions
  with a preview-then-confirm UI, and a code index panel on the global page.
- Deployed v5.0.0 to `development`; Jira and Confluence installs upgraded on
  `one-atlas-xdza.atlassian.net`.
- Not verified: live browser behaviour, real writes, Rovo answers.
  The owner should run `PROJECT_NEXT_ACTION.md` step 1.
- Freebuff is not the integrator: nothing was merged by another agent.

## For Antigravity (coordinator/integrator)

- Review `src/core/codeContext.ts`, `intelligence/adapter.ts` profile views,
  `rovoAction.ts` write derivation and the manifest action renames.
- Commit only after the live acceptance in `PROJECT_NEXT_ACTION.md`.
- Blocking item unchanged: D4/D5/D8 real payload evidence; Phase B not
  authorised.

## For any agent resuming cold

1. Read `AGENTS.md` then `PROJECT_STATE.md`, `PROJECT_TASKS.md`.
2. Query the graph before grepping: `graphify query "<task keywords>"`.
3. Work only on your assigned task/branch. Update the PROJECT_* docs in the
   same block and keep the five labels distinct.
