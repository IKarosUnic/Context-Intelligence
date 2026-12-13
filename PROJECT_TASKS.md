# PROJECT_TASKS.md — shared task board

Rule: one task, one owner agent, one branch/worktree. Antigravity is
coordinator and sole integrator. No agent edits another agent's task.
States: OPEN / IN PROGRESS / DELIVERED / INTEGRATED / BLOCKED.

## T-AUDIT-001 — Local reality audit + Graphify (previous session)

- Owner: Freebuff/Buffy. Status: DELIVERED (docs pending at stop point).
- Goal: verify repo state, install Graphify local, audit capabilities.
- Allowed files: repo docs + `.graphifyignore`, `.agents/` (Graphify).
- Result: 182/182 tests, typecheck/builds OK; graph 573 nodes/1427 edges;
  Forge login absent in that terminal too. Live = Not verified.
- Delivery: this board + `PROJECT_*` docs (completed by T-FB-001).

## T-FB-001 — Freebuff shared-agent integration + interoperability test

- Owner: Freebuff/Buffy. Status: DELIVERED 11 Dec 2026 (awaiting Antigravity integration review).
- Goal: shared context contract (AGENTS.md + PROJECT_*), Freebuff paths
  inspected, Graphify queried via official local CLI, independent
  analysis task executed and recorded, handoff left for Antigravity.
- Allowed files: `AGENTS.md`, `PROJECT_*.md`, `FREEBUFF_INTEGRATION_REPORT.md`,
  `.agents/mcp.json` (proposal), `.gitignore` (root, if needed).
- Dependencies: existing `graphify-out/graph.json`; no Forge login needed.
- Acceptance: state recovered from disk files (not chat); graph queried;
  analysis result persisted; another agent can re-read it after restart.
- Validation: `graphify query/explain/path`; `npm test`; `npm run typecheck`.
- Delivery: `FREEBUFF_INTEGRATION_REPORT.md` + updated `PROJECT_TASKS.md`
  and `PROJECT_HANDOFF.md` for Antigravity integration. No auto-merge.

## T-MA-001 — Multi-agent interoperability engineering

- Owner: Freebuff/Buffy. Status: DELIVERED 11 Dec 2026 (awaiting Antigravity integration review).
- Goal: audit real connections, common contract, Graphify provenance,
  Freebuff interfaces, orchestration, files-only transfer drill.
- Allowed files: MULTI_AGENT_*.md, AGENTS.md, PROJECT_HANDOFF.md.
  No production code, manifest, scopes or global config touched.
- Validation: graph queries; mtime/stale checks; git worktree/status
  guards. 182 tests NOT re-run (no code change, per brief).
- Delivery: MULTI_AGENT_INTEROPERABILITY_REPORT.md +
  MULTI_AGENT_VALIDATION.md for Antigravity review. No auto-merge.

## T-PHASE0-001 — Real Atlassian evidence capture (OPTIONAL, one future owner session)

- Owner: project owner. Status: OPEN-OPTIONAL (archived 11 Dec 2026).
- No longer blocks local work. Phase 0 closed documentarily
  (PHASE_0_CLOSURE.md). Run once only if/when D4/D8 live evidence is wanted:
  PHASE_0_CAPTURE.ps1 from repo root, reviewed output in phase0-evidence\.

## T-PHASE0-002 — Phase 0 investigation (Freebuff independent research)

- Owner: Freebuff/Buffy. Status: DELIVERED 11 Dec 2026 (awaiting Antigravity integration review).
- Goal: inventory + official-docs evidence + decision resolution + capture
  procedure, per PHASE_0 brief §§4-9. Read-only; no code/manifest/scope change.
- Allowed files: PHASE_0_*.md, PHASE_0_CAPTURE.ps1, PROJECT_* shared docs.
- Result: 7 PHASE_0 reports; live = Not verified (no login in this terminal,
  re-confirmed `forge whoami` exit 1); D4/D8 Pending evidence, D5 Rejected
  for now; R1-R8 requirements for next integrated block. No tests re-run
  (no code change). Next: owner runs PHASE_0_CAPTURE.ps1 (T-PHASE0-001).

## T-P1-001 — Real product block P1 (memory, role views, Jira execution)

- Owner: Freebuff/Buffy. Status: DELIVERED 12 Dec 2026 (live browser acceptance pending owner).
- Goal: hydrate Rovo/MCP from live reads, code index bridge, practical role
  views, confirmed Jira actions, deploy and install upgrade.
- Allowed files: `context-intelligence/src/**`, `manifest.yml`, Custom UI,
  `test/codeContext.test.ts`, `PROJECT_*` docs.
- Result: 296/296 tests, typecheck and both builds exit 0; v5.0.0 deployed
  to development; Jira and Confluence installs upgraded. Live panel/Rovo and
  real writes NOT verified in a browser.
- Next: `PROJECT_NEXT_ACTION.md` step 1, owner session.

## T-UI-DIAGRAM-001 — Editorial causal graph, role workflow & self-contained HTML export

- Owner: Antigravity. Status: DELIVERED + INTEGRATED 12 Dec 2026 (live browser acceptance pending owner).
- Goal: Apply `diagram-design` editorial SVG standards to `CausalPanel.tsx`, add
  Context Graph / Guided Workflow toggle (5 profiles), enforce `asUser()` neutral
  `Restricted source` node, and add pure CSP-safe `.html` export.
- Allowed files: `context-intelligence/static/main-custom-ui/src/shared/{exportContextDiagram.ts,CausalPanel.tsx,ContextPanel.tsx}`,
  `context-intelligence/test/diagramExport.test.ts`, `PROJECT_*` docs.
- Result: 315/315 tests, typecheck, backend build, and UI build all exit 0.
  `manifest.yml`, scopes, and deploy state untouched. Live browser: Not verified.

## T-UX-LIBS-001 — MiniSearch BM25, block-level diff, and React Flow + Dagre graph

- Owner: Antigravity. Status: DELIVERED + INTEGRATED 12 Dec 2026 (live browser acceptance pending owner).
- Goal: Integrate MIT/BSD-3-Clause libraries (`minisearch`, `diff`, `@xyflow/react`,
  `@dagrejs/dagre`) inside the Forge bundle while preserving the deterministic core,
  P11 evidence suppression, and `asUser()` isolation.
- Allowed files: `context-intelligence/package*.json`, `context-intelligence/src/core/{discovery,adfDiff,types,rules,panel}.ts`,
  `context-intelligence/static/main-custom-ui/package*.json`,
  `context-intelligence/static/main-custom-ui/src/shared/{context,exportContextDiagram,CausalPanel}.*`,
  `context-intelligence/test/{discoveryAndContradictions,blockDiff}.test.ts`, `PROJECT_*` docs.
- Result: 322/322 tests, typecheck, backend build, UI build (local CSS 15.19 kB),
  and `forge lint --non-interactive` all pass with zero issues. `manifest.yml`,
  scopes, and deploy state untouched. Live browser: Not verified.

## T-PHASEB-001 — Phase B quality & sufficiency (NOT AUTHORISED)

- Owner: TBD by Antigravity/owner. Status: BLOCKED (no authorisation).
- Do not start until the owner authorises and Phase A gates are accepted.
