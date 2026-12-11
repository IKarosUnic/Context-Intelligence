# Task 2 — Local Core Infrastructure Status

Date: 10 December 2026. Local only: no Forge login, no Atlassian
operation, no deploy, no install, no manifest or scope change.

This file states what the local deterministic core is after Phase A,
what interfaces exist for later phases, and what is still missing.
States: EXISTS (implemented + tested locally), PARTIAL, TYPE ONLY,
PROPOSED, DEFERRED. Live verification is NOT VERIFIED throughout.

---

## 1. Core modules after Phase A

| Module | Status | Role in the new contract |
|---|---|---|
| `src/core/types.ts` | EXISTS | `EvidenceClass`, `CoverageReason`, `DetectionResult`, typed `AssessmentCoverage`, `SourceRecord.hasContent?`, `IssueIngest.descriptionEmpty` (in ingest) |
| `src/core/rules.ts` | EXISTS | 5 rules; `hasUsefulContent`; `assessFrom` (detection/evaluation split, precedence, `score: number \| null`); `normaliseCoverage`; legacy-safe `assess` wrapper |
| `src/core/panel.ts` | EXISTS | P11 delivery; hidden gaps now block `ready` via `hidden_gaps_present`; discovery/description/needsSpec inputs |
| `src/core/ingest.ts` | EXISTS | `hasContent` from converted text; `descriptionEmpty` state fact; 404 placeholder `hasContent: false` |
| `src/core/versioning.ts` | EXISTS | Same-hash re-read refreshes `bodyState`/`hasContent`/`truncated` and reports `refreshed` so the repository persists it (M-1) |
| `src/adapters/forgeContext.ts` | EXISTS | Forge binding only (asUser reads, persistence, response). The page traversal and counters now live in `core/pageReads.ts`, shared with tests |
| `src/core/pageReads.ts` | EXISTS | Pure page-read loop with injected reader: per-type counters incl. `pagesForbidden`, cap drops from ingest, `truncated_pages`/`truncated_links` split |
| `src/core/graph.ts` | EXISTS (unchanged) | Edge mapping unchanged; `memberOf` still TYPE ONLY (D8/Phase 0) |
| `src/core/propagation.ts` | EXISTS (unchanged) | Document-gap diffing unchanged; confirmed/potential classes are Phase D |
| `static/.../shared/context.ts` | EXISTS | Parser v2 with dual read (`gapsFound` → `needs_attention`) |
| `static/.../ContextPanel.tsx` | EXISTS | Labels + plain-language reasons + per-type coverage note |

## 2. Contracts a later phase can build on

- **Assessment v2** (`detection`, `state`, `score: number | null`,
  `coverageReasons`, typed `coverage`, `evidenceClass`) is the single
  verdict shape. Phase B adds quality signals into the same counters;
  Phase E adds requirement states beside it. No consumer needs a second
  assessment type.
- **`AssessInput`** is the extension point: hidden gaps, discovery
  failure, description availability and expected evidence are explicit
  inputs, so a new incompleteness source becomes one new input plus one
  reason code, not a new code path through the panel.
- **`CoverageReason`** is a closed enum. `truncated_pages` is now emitted
  distinctly from `truncated_links`; `page_forbidden` and `page_not_found`
  have real producers; `issue_unreadable` was removed (no producer).
  Phase C may add codes only by extending the enum and the UI label map
  together.
- **`evidenceClass`** exists on gaps and assessments. Phases C/D add it
  to edges and impact steps reusing the same enum (`types.ts`).
- **`hasContent`** is stored on the source row and refreshed (and now
  persisted) on re-read. Phase B builds content-quality signals on it
  without a schema change.
- **Dual-read tolerance** in `normaliseCoverage` and the UI parser means
  stored v1 rows degrade to `unknown`-safe values and are overwritten
  on next use. No migration job exists or is needed.

## 3. What Phase A did not build

| Phase | State after this task |
|---|---|
| B Quality & sufficiency | PARTIAL slice only: `hasContent`, `page_empty`/`page_body_unavailable` blocking, empty page does not satisfy `ci:needs-spec` for `ready`. No requirement states, no `description_empty` coverage effect, no quality scores. Remediation (11 Dec) added precise coverage reasons (`page_forbidden`, `page_not_found`, `truncated_pages`) — still not Phase B quality signals |
| C Relations & dependencies | Not started. `memberOf` TYPE ONLY; `closedDependency` still hidden (D4, Phase 0 gate); no edge provenance/class |
| D Propagation | Not started. No confirmed/potential split, no `needs_recheck`, no new change classes |
| E Per-project policies | Not started. `ci:needs-spec` label remains the only policy; no requirement rows |
| F Human context | Not started. No profiles, no personalisation (N8 constraints recorded only) |
| G Observability | Not started. Coverage counters/reasons exist in responses; no audit-count surface |

Also unchanged and out of scope: Task 2.7 (sweep, design only, no
`scheduledTrigger`), Task 3 (Rovo, feedback, `mentions` — none present),
any LLM layer (no `@forge/llm` import added), page-deletion handling
(approved limit), deploy/install state (NOT VERIFIED, login blocked).

## 4. Verification state

- LOCAL: `npm test` 182/182 pass; typecheck exit 0; backend build
  exit 0; frontend build exit 0. Manifest untouched by remediation
  (not modified since 10 Dec; `app.id` and the 4 scopes unchanged;
  the backup copy cited by the audit is not present in this workspace,
  so the diff is by content and modification time).
- LIVE: NOT VERIFIED. No command contacted Atlassian. `forge lint`,
  deploy list and install list remain blocked by the missing Forge
  login from the earlier preparation task.

## 5. Next gate

Phase B requires separate owner authorisation. Before Phase C, Phase 0
(owner-provided real payloads: link literals, `parent` field, template
page, no-body page) remains a hard gate for D4, D5 and D8.
