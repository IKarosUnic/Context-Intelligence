# PROJECT_STATE.md — Context Intelligence

Last verified: 12 December 2026 (Freebuff P1 session, local machine + Forge).
Labels: Observed / Inferred / Implemented / Tested / Not verified.
Phase 0 executed 11 Dec 2026: see PHASE_0_* reports. Live payloads still
Not verified — this terminal has no Forge login; owner capture pending
(PHASE_0_CAPTURE.ps1). No new dependency rules implemented.

## Observed (checked in this workspace)

- Repo root: `C:\GIT HUB\code`; app: `context-intelligence/` (Forge app).
- Branch `main`, commit `ba9be0c`. Untracked: `.agents/`, `.graphifyignore`,
  `graphify-out/` (Graphify artefacts from the previous session parcel).
- Forge manifest: 2 Custom UI surfaces (issue panel, global page),
  1 resolver function, 2 event handlers, 5 product triggers,
  4 read/storage scopes, no write scope. See `context-intelligence/manifest.yml`.
- This terminal has NO Forge login: `forge whoami`, `forge install list`
  and `forge deploy list --environment development` all fail with
  "Not logged in". `FORGE_EMAIL` / `FORGE_API_TOKEN` are not set.

## Implemented + Tested (local)

- Deterministic core in `context-intelligence/src/core/`: ingest, graph,
  rules (5), panel delivery (P11), propagation, page reads, authz,
  versioning, audit, events. Pure TypeScript, no `@forge/llm` import.
- Phase A readiness contract v2: detection/evaluation split,
  `score: number|null`, closed coverage reasons, per-type counters,
  `hasContent`, same-hash refresh persistence, UI parser cross-check.
- Adapters: Forge asUser reads, KVS storage (`storage:app`), event
  pipeline with idempotency, repositories, impact delivery.
- UI: issue panel + global health page (React/Vite, `@forge/bridge`).

## Implemented + Tested (L3+L4 block, 11 Dec 2026)

- Storage resilience: OCC metadata (`__rev`/`__etag`) on critical types,
  `updateWithRetry` with a short lock plus exponential backoff and jitter,
  transparent sharding above 180 KiB (chunk rows + manifest), and a
  dead-letter queue with attempts and backoff, retried by `scheduledTrigger`.
- Structural ADF/XHTML section parser and semantic section diff
  (`cosmetic` / `contextAdded` / `contextChanged` / `requirementChanged`),
  with `sourceId#blockHash` evidence on every change.
- Grounded structured extraction (obligations, contradictions) that drops any
  output whose block was not verified; briefs and blast radius carry the exact
  changed section.
- `manifest.yml`: four read-only `action` modules, `rovo:agent`, `rovo:mcp`
  and `scheduledTrigger` (hourly). Every action is `actionVerb: GET` and the
  handler requires an `asUser` read before it runs a tool.
- Validated against the local `@forge/manifest` 13.10.0 JSON schema: VALID.
  `graphify-out/graph.json` regenerated (880 nodes, 2384 edges); core has
  zero edges to `adapters`, `rovo`, `intelligence` or `@forge/*`. One orphan
  node: the Vite `vite-env.d.ts` declaration (expected).

## Implemented + Tested (L5 block, 12 Dec 2026)

- Exact UTF-8 byte measurement for sharding (`Buffer.byteLength` /
  `TextEncoder`), with a per-row budget that includes the serialized
  overhead; every chunk is verified before it is written.
- Content-only idempotency: `product:sourceId:contentHash`. A `created` and
  an `updated` event for the same content converge to one signal, one impact
  and one audit row.
- DLQ retry resumes the reserved content signal instead of treating it as a
  duplicate, so a KVS failure after the signal insert still completes the
  work once. The stored impact report now counts section gaps.
- `test/fuzz.test.ts`: seeded PRNG (mulberry32), 260 scenarios across graph
  chaos, temporal drift, hostile ADF/XHTML, multibyte sharding, tenant
  isolation, evidence suppression, profile briefs and determinism.
- `test/e2ePipeline.test.ts`: ingest, KVS failure, DLQ sweep, section diff,
  multi-hop propagation, temporal drift, four profile briefs and Rovo/MCP
  as an allowed and a revoked user.
- Dead code removed: `EntityList`, `RovoActionDeps`, `blocksUnder`,
  `SWEEP_INTERVAL`, `SWEEP_BOUNDS`.

## Implemented + Tested (L6 block, 12 Dec 2026)

- Custom UI synced with L3–L5: section gaps show `headingPath`, the change
  kind and verified `sourceId#blockHash` evidence in the causal tracer, the
  gap cards and the brief cards. A section gap is visible only when its page
  was read as the user.
- Panel and global page show `lastCheckedAt`, storage consistency and the
  DLQ counts through the new `getRecoveryStatus` resolver (counts only).
- Sandbox Rovo/MCP console runs the four deterministic tools over demo data
  and shows the exact JSON request, response and evidence ids.
- `forge lint --non-interactive`: No issues found.
- Graphify: 895 nodes, 2426 edges; 0 core edges to adapters/rovo/
  intelligence/@forge; 1 orphan (`vite-env.d.ts`).
- D4/D8 real link literals and `parent`/Epic mapping: NOT VERIFIED. The
  local browser has no Atlassian session, so no real payload was observed.

## Tested (re-run 12 Dec 2026, this session)

- `npm test`: 261 tests, 261 pass, 0 fail.
- `npm run typecheck`: exit 0.
- `npm run build:backend`: exit 0.
- `npm --prefix static/main-custom-ui run build`: exit 0.
- `forge lint --non-interactive`: 0 errors, 0 warnings. One approval:
  `MAJOR_VERSION_RULE` (scope change), acknowledged on deploy.
- `forge deploy -e development --approve MAJOR_VERSION_RULE`: deployed
  version 4.0.0 (12 Dec 2026).
- `forge install --upgrade` for Jira and Confluence on
  `one-atlas-xdza.atlassian.net`: both at version 4, Up-to-date.
- Local `@forge/manifest` 13.10.0 schema rejects `app.rovo`: that schema
  predates the field. `forge lint` (current CLI) accepts it.
- Live browser checks: NOT VERIFIED. The local browser has no Atlassian
  session (`id.atlassian.com/login`). Rovo/MCP activation, the issue panel
  and the real D4/D8 link literals need an owner login.

## Implemented + Tested (P1 block, 12 Dec 2026)

- `src/core/codeContext.ts`: compact module/symbol index (or Graphify graph)
  with strict path validation and deterministic term/path matching. Only
  indexed paths are returned. `src/adapters/codeIndex.ts` stores one index
  per installation; `saveCodeIndex` resolver; paste panel on the global page.
- `loadIssueContextDetailed` now loads the index, matches the issue title,
  description, gap explanations and changed section headings, and returns
  `codeMatches` plus the calling user's profile.
- Practical profile views in `intelligence/adapter.ts` (`buildProfileView`):
  onboarding -> startup guide (goal, read-first blocks, code entry points,
  checklist); developer/specialist -> compact (normative diffs, blocking
  dependencies, temporal drift); tech-lead/PM -> coordination (changed
  sources, affected roles, findings without an owner). Readiness is not
  changed by any view.
- Rovo/MCP brief payload now carries the profile and code matches, so external
  agents get the same adaptive brief as the panel.
- Manifest actions renamed to `create-guided-subtask` and
  `publish-context-brief` (old keys still accepted). Both can derive their
  text from the same live `asUser` hydration, always after `approved: true`.
- Issue panel: perspective bar saves the profile, profile view renders, and
  both write actions show the exact payload before the user confirms.
- `forge deploy`: v5.0.0 in `development`; Jira and Confluence installs
  upgraded on `one-atlas-xdza.atlassian.net`.

## Implemented + Tested (Editorial Causal Graph + Workflow + Export, 12 Dec 2026)

- Added `context-intelligence/static/main-custom-ui/src/shared/exportContextDiagram.ts`
  (pure TS, zero React/`@forge/bridge` imports): node/edge classifier respecting
  `asUser()` suppression (`Restricted source` neutral node with no title/ID/hash/URL),
  role-adapted guided workflow step builder (Junior/Onboarding, Senior, Tech Lead,
  QA, PM), deterministic non-overlapping layered DAG layout, editorial SVG renderer,
  and strictly Forge-CSP-safe self-contained `.html` exporter (inline SVG, legend,
  `lastCheckedAt`, authorized evidence table, zero external scripts/fonts).
- Upgraded `CausalPanel.tsx` (`CausalTracer` + `SandboxPanel`) with editorial SVG
  styling (ADS-aligned palette, crisp strokes, no drop-shadows), node/edge selection
  side panel, Context Graph vs. Guided Workflow segmented toggle, and Export visual
  map button. Wired into `ContextPanel.tsx`.
- Added `context-intelligence/test/diagramExport.test.ts` (5 tests covering node
  classification, restricted boundary, non-overlapping layout, 5-role workflow steps,
  and CSP/XSS-safe HTML export).
- Live Atlassian browser verification of the updated UI: NOT VERIFIED.

## Not verified (real Atlassian)

- Live deploy/install state (owner reports Forge app v3 deployed in
  development; NOT confirmed here — no login).
- Real Jira/Confluence payloads, link literals, `parent` field,
  template/no-body pages, event delivery, `read:page:confluence` scope.
- These are Phase 0 gates for decisions D4, D5, D8. Phase B not authorised.
- Phase 0 (11 Dec 2026): inventory + docs evidence complete
  (PHASE_0_ATLASSIAN_EVIDENCE.md etc.); D4/D8 = Pending evidence,
  D5 = Rejected for now. Blocker: one owner capture run.

## Inferred

- Owner reports (182/182, builds OK, Jira+Confluence installed) match the
  local code state; live behaviour remains an inference until Phase 0.

Detail: `PROJECT_EVIDENCE.md`, `PROJECT_VALIDATION.md`. History:
`TASK_2_LOCAL_INFRASTRUCTURE_STATUS.md`, `TASK_2_PHASE_A_*_REPORT.md`.
