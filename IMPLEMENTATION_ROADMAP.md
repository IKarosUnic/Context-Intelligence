# Context Intelligence — Implementation Roadmap

Phase 0 output. Code starts only after this document set is reviewed. Hard constraint: Codegeist 2026 submission closes **22 Dec 2026, 12:00 PT** — 12 days from 10 Dec. The plan below fits that window and degrades gracefully: every phase leaves a submittable app.

## 1. Phases and priorities

### Phase 1 — Skeleton + deterministic core (Days 1–3) · P0

- Forge app scaffold: TypeScript strict, `manifest.yml` with issuePanel, globalPage, triggers, scheduledTrigger, function modules, storage entities, minimum scopes.
- Storage access layer (Custom Entity Store + KVS) with injected interfaces for tests.
- Jira ingestion: fetch issue + links by key (`requestJira`, REST v3), ADF to text.
- Panel resolver returns an Assessment (starts as `unknown`, then rule-based).
- Unit tests for ingestion normalisation with synthetic fixtures only.

Exit check: `forge lint` passes; app installs on the sandbox site; panel renders on a real test issue.

### Phase 2 — Graph, gaps, propagation (Days 4–6) · P0

- Confluence ingestion: page fetch (v2), CQL search (v1) for documents linked from Jira.
- Relationship building: issue links, document links, owner assignee.
- Gap rules v1 (deterministic): missing linked document, document newer than issue description edit, dependency in terminal state with no linked current criteria, no assignee.
- Triggers: Jira issue created/updated, Confluence page created/updated → signal → propagate → update assessments.
- Scheduled reconciliation sweep (hourly default; five-minute only if demo measurement needs it).
- Feedback capture (useful / not relevant / wrong) in the panel.

Exit check: edit a linked Confluence page on the test tenant; affected issue shows outdated gap with evidence link within ~3 minutes plus sweep.

### Phase 3 — Dashboard + Rovo actions (Days 7–9) · P0/P1

- Global page: project-scoped list of gap findings, grouped by issue, with evidence links and last-checked time.
- Rovo: one `rovo:agent` + read-only `action` modules (`getIssueContext`, `listGaps`, `explainGap`, `listAffectedWork`). Validate inputs in code; cite evidence IDs in output.
- `rovo:mcp` over the same actions only if the panel, dashboard, and agent already work (Preview bonus, not a dependency).

Exit check: ask the Rovo agent about a test issue; answer matches panel findings and cites the same sources.

### Phase 4 — Optional AI layer (Days 10–11) · P1, cut first

- Forge LLMs API summarise/explain steps with strict output schema check.
- Kill switch: one config flag disables the layer; rule-generated text remains.
- Budget guard: cap calls per assessment; cache summaries in storage.

### Phase 5 — Demo, video, submission (Day 12, 21–22 Dec) · P0

- Demo seeder script creates deterministic test issues/pages on the judge-installable tenant path (real API-created data, no hardcoded logic).
- Record the under-5-minute public YouTube demo; write submission text; select category "Apps for Software Teams" plus Rovo/MCP bonuses only if working.
- Submit before 22 Dec 12:00 PT with buffer. Target: submit on 21 Dec.

### Post-hackathon Phase 6 — enterprise hardening

Bitbucket ingestion, Teamwork Graph adapter behind a successful allowlist test, approved write actions with human confirmation, Marketplace listing, multi-product configuration review.

## 2. Dependencies

```text
Manifest + storage layer
  -> ingestion (Jira) -> panel in unknown/ready state
  -> ingestion (Confluence) -> graph + gap rules
  -> triggers + sweep -> propagation
  -> dashboard (reads same assessments)
  -> Rovo actions (wrap delivery functions)
  -> rovo:mcp (optional) ; Forge LLMs layer (optional, independent)
```

External dependencies to secure early (Day 1): Forge CLI access, a sandbox Atlassian site with Jira + Confluence + Rovo enabled, site admin rights for install and scope grants, YouTube account for the demo. Teamwork Graph allowlist is **not** a project dependency.

## 3. Testing strategy

- **Unit tests** (node test runner or Vitest, matching scaffold): gap rules, scoring, propagation walk, idempotency, ADF conversion, AI output schema rejection. Fixtures are synthetic records in `test/fixtures/`; no production code reads them.
- **Contract checks:** every resolver/action validates input shape; trigger handlers tested with recorded-shape synthetic events.
- **Manual tenant tests:** scripted checklist on the sandbox site — install, panel on real issue, page edit propagation, feedback effect, Rovo answer, uninstall/reinstall.
- **Lint gate:** `forge lint` must pass before every install; REST paths limited to documented v3 (Jira) and documented v2/v1 (Confluence) endpoints.
- No broad end-to-end suite in the hackathon window; judged demo path is tested manually end to end at least twice.

## 4. MVP acceptance criteria

1. Panel shows Ready / Gaps found / Unknown for a real Jira issue, with evidence links on every gap. ✔/✘
2. Editing a linked Confluence page marks the linked issue outdated within trigger+sweep time, with the page as evidence. ✔/✘
3. Dashboard lists the same findings across a project. ✔/✘
4. Rovo agent answers from the same findings and never states a write as done. ✔/✘
5. Feedback lowers/raises future ranking visibly and never changes evidence. ✔/✘
6. App installs from the submission link on a fresh site by a site admin, with no developer-held secrets or keys. ✔/✘
7. With the AI layer disabled, criteria 1–6 still pass. ✔/✘

## 5. Hackathon delivery priorities (cut order)

Cut first: Forge LLMs layer → `rovo:mcp` → dashboard polish → contradiction gap type.
Never cut: evidence links, permission checks, the deterministic core, install-from-link test, submission buffer.

## 6. Risks tracked daily

- Trigger delay breaks the demo narrative → rehearse with the wait built in; sweep covers misses.
- Scope or cross-product grant stalls install → request minimum scopes on Day 1; test install early.
- Rovo module behaviour differs from docs → build actions as plain functions first; manifest wiring is one small step.
- LLM credits unavailable → already assumed; AI layer is optional by design.

## 7. Exact next development task

**Task 1 (Day 1):** Scaffold the Forge app — `forge create` with Custom UI template, TypeScript strict — commit `manifest.yml` containing only the P0 modules and scopes from ATLASSIAN_FEASIBILITY.md, run `forge lint`, deploy to the sandbox site, and open the issue panel on one real test issue. No ingestion logic yet. This proves install, scopes, and the panel path before any feature code exists.
