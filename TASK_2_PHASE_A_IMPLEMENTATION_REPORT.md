# Task 2 — Phase A Implementation Report (local core infrastructure)

Date: 10 December 2026. Scope: local implementation only. No Forge login,
no Atlassian operation, no deploy, no install upgrade, no manifest or
scope change, no Task 2.7, no Task 3.

Base documents: `TASK_2_EXPANDED_CONTEXT_INTELLIGENCE_PLAN.md`,
`TASK_2_READINESS_CONTRACT_DECISIONS.md`,
`TASK_2_CAPABILITY_ROADMAP.md`, `TASK_2_EXPANDED_TEST_STRATEGY.md`,
`TASK_2_READINESS_CONTRACT_REVISION_PLAN.md`.

---

## 1. What was implemented

Phase A is the readiness contract fix plus R19 completion. The engine no
longer reports "ready" from incomplete evidence.

### 1.1 Detection and evaluation are separate (D1)

`Assessment` now carries two answers:

- `detection`: `gaps_found | no_gaps | incomplete` — what the engine did
  in this request.
- `state` (evaluation): `ready | needs_attention | unknown` — what the
  user should conclude.

Precedence, in `assessFrom` (`src/core/rules.ts`):

1. At least one verified visible gap ⇒ `needs_attention`,
   `detection = gaps_found`, even when other reads were incomplete.
   Coverage reasons are still reported. A proven gap is never hidden by
   an unrelated incomplete read.
2. No visible gap and complete detection ⇒ `ready`,
   `detection = no_gaps`, score 1.
3. Otherwise ⇒ `unknown`, `detection = incomplete`, score `null`.

### 1.2 `ready` now means proven-ready

`ready` requires all of: issue read; no truncated read; remote-link
discovery did not fail; no hidden gap; every referenced page either read
with useful content or confirmed absent (which is itself a gap); no
empty, body-unavailable, forbidden, errored or unchecked referenced
page; and, under `ci:needs-spec`, at least one page with useful content.
An empty description alone does not block `ready` and creates no gap
(D6). An open dependency creates no gap (D5 not created in Phase A).

### 1.3 R19 completed

A page with `bodyUnavailable` (200 response, no storage body) now:

- produces no `outdatedDocument` gap (first half, already true), and
- degrades coverage with reason `page_body_unavailable`, so `ready` is
  impossible (second half, now fixed).

`outdatedDocumentGap` also returns null for a present-but-empty page
(`hasContent === false`): an empty page has no content to be out of date
against. It is reported through coverage instead.

### 1.4 Coverage reasons (N2) and typed counters (N3)

`Assessment.coverageReasons: CoverageReason[]` is a closed code list:
`issue_not_read`, `issue_unreadable`, `discovery_remote_links_failed`,
`truncated_links`, `truncated_pages`, `page_body_unavailable`,
`page_empty`, `page_forbidden`, `page_unavailable`, `page_not_checked`,
`page_not_found`, `hidden_gaps_present`, `insufficient_evidence`.
A reason never carries an id, title or URL.

Remediation note (11 Dec 2026, audit M-4): `issue_unreadable` was removed
from this list — it had no producer and `issue_not_read` already covers
it. `page_forbidden` is now produced by a dedicated `pagesForbidden`
counter (a subset of `pagesUnreadable`), and `page_not_found` is emitted
whenever `pagesNotFound > 0`. Link truncation and page-cap truncation are
distinguished (`truncated_links` vs `truncated_pages`, finding M-2).

`AssessmentCoverage` replaced the aggregate `sourcesRead` /
`sourcesUnreadable` with per-type counters: `issueRead`,
`pagesWithContent`, `pagesEmpty`, `pagesBodyUnavailable`,
`pagesNotFound`, `pagesUnreadable`, `pagesNotChecked`, plus `truncated`.
The panel adapter (`forgeContext.ts`) fills them from the read outcomes,
including the previously silent remote-link failure and pages dropped by
the per-issue cap (`pagesNotChecked`).

Remediation note (M-2): the cap count is now computed at ingest, before
the refs are sliced (`IssueIngest.pagesDropped`), and the page loop lives
in `core/pageReads.ts`, shared by the adapter and the tests. The previous
computation (`pageRefs.length - refs.length` after two slicings) was
always zero in the real path.

### 1.5 Useful content (D7)

`SourceRecord.hasContent?: boolean` is set at ingest: converted text
non-empty after normalisation. No length threshold, no semantic score,
no LLM. `false` for 404 placeholders. Absence on a legacy row means
"content unknown", never "with content". `applySourceVersion` takes the
incoming `hasContent`/`bodyState`/`truncated` on a same-hash re-read, so
a legacy row is corrected on the next read. `hasUsefulContent()` is the
single predicate rules and panel use.

Remediation note (M-1): the same-hash refresh is now also *persisted*.
`applySourceVersion` reports `refreshed` when any of those fields differ,
and `sources.save` writes the row in that case (still no new generation,
no `previousHash` churn). A row with nothing new still skips the write.

`missingDocument` still fires only when no page is linked at all. A
linked page without useful content does not produce that gap (the page
*is* linked; "no page" would be false). It blocks `ready` through
coverage and the `ci:needs-spec` expected-evidence input. A
useful-content requirement gap is Phase B/E policy work (see decision
log).

### 1.6 Score (D3) and evidence class (N1, Phase A scope)

`score: number | null`. Null exactly when `detection` is `incomplete`
(property test A-4). `1` only on `ready`. Severity penalties unchanged
on `needs_attention`.

`evidenceClass` was added to gaps and assessments (closed enum:
`confirmed`, `inferred`, `unavailable`, `incomplete`, `contradictory`,
`requires_human_validation`). Rule-produced gaps are `confirmed`.
Assessments are `confirmed` only when detection is complete; an
incomplete detection is `incomplete` even beside a confirmed gap.
`contradictory` has no producer in Phase A (N7). Edge and impact-step
classes are Phase C/D work and were not added.

### 1.7 UI and resolver compatibility (D2)

- Backend writes only `needs_attention`. The UI parser accepts both
  `needs_attention` and legacy `gapsFound` (dual read) and maps unknown
  values to `unknown`, never to `ready`.
- A legacy assessment without a `detection` field parses as
  `detection: "incomplete"`. A legacy coverage row (v1 counters only)
  normalises to zeros and can never yield `ready`.

Remediation note (H-1/M-3): the parser now cross-checks the whole
assessment. Only the three valid v2 combinations pass
(`needs_attention`/`gaps_found`, `ready`/`no_gaps` with score 1 and no
reasons, `unknown`/`incomplete` with score null). Every other
combination — including a legacy `ready` with no detection field —
degrades to `unknown`. Direct parser tests live in `test/uiParser.test.ts`.
- Panel labels: `Ready — checked, no gaps found`; `Needs attention`;
  `Not enough evidence to check`. Coverage reasons render as plain
  language, never as raw codes presented as sources. The note line shows
  per-type counts instead of the removed aggregate.
- Resolver response is additive (`detection`, `coverageReasons`,
  `evidenceClass`, typed counters). The request contract is unchanged.

## 2. Files modified

| File | Change |
|---|---|
| `context-intelligence/src/core/types.ts` | `EvidenceClass`, `CoverageReason`, `DetectionResult`; `AssessmentState` v2; typed `AssessmentCoverage`; `Assessment.detection`, `evidenceClass`, `score: number \| null`, `coverageReasons`; `SourceRecord.hasContent?`; `ContextGap.evidenceClass?` |
| `context-intelligence/src/core/rules.ts` | `makeGap` sets `evidenceClass: "confirmed"`; `hasUsefulContent`; empty page excluded from `outdatedDocumentGap`; `missingDocument` no longer satisfied by contentless pages and no longer invented for linked page; `assessFrom`/`AssessInput` with precedence; `normaliseCoverage`; legacy-safe `assess` wrapper |
| `context-intelligence/src/core/panel.ts` | Uses `assessFrom` with hidden-gap, discovery, description and `needsSpec` inputs; `evidenceClass` passthrough to `PanelGap`; degraded coverage in new shape |
| `context-intelligence/src/core/ingest.ts` | `hasContent` at page ingest; `descriptionEmpty` state fact on `IssueIngest`; `hasContent: false` on 404 placeholder |
| `context-intelligence/src/core/versioning.ts` | Same-hash re-read refreshes `bodyState`, `hasContent`, `truncated` |
| `context-intelligence/src/adapters/forgeContext.ts` | Per-type counters; `pagesNotChecked` from the cap; `discoveryFailed` from the remote-link outcome; `needsSpec` input. No new reads, no new scopes |
| `context-intelligence/static/main-custom-ui/src/shared/context.ts` | Parser v2: dual-read state, `detection`, typed coverage, `score: number \| null`, `coverageReasons` |
| `context-intelligence/static/main-custom-ui/src/shared/ContextPanel.tsx` | New labels, plain-language reasons, per-type coverage note |

Tests and fixtures:

| File | Change |
|---|---|
| `context-intelligence/test/phaseA.test.ts` | New. RC-1…RC-7, RC-13…RC-21 (Phase A slice), A-1, A-3, A-4, plus N1 and `page_not_checked` cases |
| `context-intelligence/test/fixtures/page-empty-storage.json` | New. Storage present, converted text empty |
| `context-intelligence/test/fixtures/page-template-text.json` | New. Template structure with real text (counts as content, RC-20) |
| `context-intelligence/test/rules.test.ts` | S1–S5 updated to contract v2; legacy-row case added |
| `context-intelligence/test/panel.test.ts` | Helper emits typed counters; state assertions updated to `needs_attention` |
| `context-intelligence/test/repositories.test.ts` | Assessment fixture in v2 shape |

Not modified: `manifest.yml` (verified byte-identical to the pre-deploy
backup), scopes, events, `app.id`, storage entities, propagation,
pipeline, graph mapping. D4 (`closedDependency` evidence) and D8
(`parent` → `memberOf`) were deliberately **not** implemented: both are
gated on Phase 0 real payloads, which this task did not have.

## 3. Decisions applied

See `TASK_2_PHASE_A_DECISION_LOG.md` for the full record. Applied:
D1, D2 (dual read), D3, D6, D7, N1 (gaps/assessments only), N2, N3.
Deferred by design: D4 and D8 (Phase 0 gate), D5 (no open-dependency
rule), N4 (Phase E), N5 (no new node types), N6 (Phase D), N7 (no
contradiction producer), N8 (Phase F constraints only).

## 4. Verification (local only)

All four commands were run from `context-intelligence/` after the last
code change:

| Command | Result |
|---|---|
| `npm test` | 156 tests, 156 pass, 0 fail, exit 0 (642 ms). 136 prior tests kept; 4 updated only where the approved contract changed (state name, counters, score); 20 new Phase A tests added |
| `npm run typecheck` | exit 0 (backend + frontend) |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 (`✓ built in 1.38s`) |

Manifest check: `diff` against
`../backups/context-intelligence-pre-deployment-20261210-144946/context-intelligence/manifest.yml`
reported no difference. Scopes remain exactly `read:jira-work`,
`read:confluence-content.summary`, `read:page:confluence`,
`storage:app`. Events remain the 5 approved. `app.id` unchanged.

**Live claims: NOT VERIFIED.** No Forge login was used, no Atlassian
site was contacted, nothing was deployed or installed. Fixtures prove
behaviour of the pure core and the panel builder; they do not prove the
tenant.

Localisation note: `npm test` prints Node `MODULE_TYPELESS_PACKAGE_JSON`
warnings for several test files. They existed before this change and do
not affect results.

## 5. Limitations and technical debt

1. **D4 deferred.** `closedDependency` still cites `jira:<linked key>`
   and therefore stays hidden in the panel (P11). Making it visible with
   evidence `[issue]` needs Phase 0 confirmation that the instance's
   link payload carries target status/updated. No new read was added.
2. **D8 deferred.** `parent` is not requested; `memberOf` remains
   declared but unproduced. Phase 0 gate, Phase C work.
3. **Truncation reason granularity.** `assessFrom` maps the single
   `truncated` flag to `truncated_links`. The adapter sets the flag for
   link truncation, cap drops and unchecked pages; the reason list is
   honest (something was cut) but does not yet distinguish links vs
   pages. `truncated_pages` is in the vocabulary for when the adapter
   splits the flag (Phase B).
4. **`descriptionUnavailable` is wired but always false in the adapter.**
   The description is requested in the same issue read; there is no
   separate outcome to fail. The input exists for a future split read.
   `descriptionEmpty` is recorded on ingest only and is not yet carried
   into coverage (D6: no effect without a policy).
5. **Legacy `score` in stored rows.** Old assessments with a numeric
   score and `gapsFound` state remain readable (dual read) and are
   overwritten on the next panel request. No batch migration. A legacy
   `ready` row without `detection` renders as `unknown` in the new UI
   parser, which is the safe direction.
6. **`void pagesUnavailable` / `void forbidden` in `forgeContext.ts`.**
   Pre-existing pattern kept: counts exist for the audit trail; the
   `pagesUnreadable` counter already carries the verdict effect.
7. **Template pages with text count as content** (declared limit, RC-20).
   No template detection was invented.
8. **No contract types for edges/impact classes yet** (N1 Phases C/D).
   The enum exists in `types.ts` so those phases add fields, not a new
   vocabulary.

## 6. Stop point

Phase A ends here. Phase B (quality/sufficiency signals beyond the
Phase A slice, requirement states) was **not** started. No Phase B–G
functionality was implemented. Awaiting owner authorisation before
Phase B.

---

## 7. Remediation of the closure-audit findings (11 December 2026)

The closure audit (`TASK_2_PHASE_A_CLOSURE_AUDIT.md`) returned
**PASS WITH FINDINGS**: H-1, H-2, M-1…M-7, L-1…L-5. The owner authorised
corrections only. Full detail, files and test results are in
`TASK_2_PHASE_A_REMEDIATION_REPORT.md`; the audit keeps its original
findings as history. Summary:

| Finding | Resolution |
|---|---|
| H-1 | FIXED — parser cross-checks state/detection/score/reasons; legacy `ready` degrades to `unknown`; direct parser tests |
| H-2 | FIXED — traversal tests (`pageReads.test.ts`), panel derivation tests, extended A-4 |
| M-1 | FIXED — same-hash refresh persisted via `VersionResult.refreshed`; unchanged rows still skip writes |
| M-2 | FIXED — `pagesDropped` computed at ingest before slicing; `truncated_pages` vs `truncated_links` distinguished |
| M-3 | FIXED — contradictory combinations degrade; score sanitised |
| M-4 | FIXED — `page_forbidden` and `page_not_found` produced; `issue_unreadable` removed from contract and UI |
| M-5 | ACCEPTED — legacy unknown-content pages keep outdated behaviour until re-read (documented transitional choice) |
| M-6 | FIXED — A-4 extended with visible-gap cases, complete and incomplete |
| M-7 | FIXED — `test/uiParser.test.ts` drives the real parser module |
| L-1…L-5 | ACCEPTED / partially cleaned (dead `gapsFound` label removed; the rest documented) |

Verification after remediation: `npm test` 182/182 pass; typecheck exit
0; backend build exit 0; frontend build exit 0 (`✓ built in 1.20s`).
Manifest untouched (see the remediation report for the note on the
missing backup copy). Live state remains **NOT VERIFIED**.
