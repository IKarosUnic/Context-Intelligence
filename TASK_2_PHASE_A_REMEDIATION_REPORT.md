# TASK 2 — PHASE A FINDINGS REMEDIATION REPORT

Date: 11 December 2026. Scope: corrections to the Phase A closure-audit
findings only, as authorised. No Phase B, Phase 0, Task 2.7 or Task 3 work
was started. No manifest, scope, `app.id`, event or storage-model change.
No Atlassian contact. No deploy, no install. No LLM, no external service.

Base: `TASK_2_PHASE_A_CLOSURE_AUDIT.md` (PASS WITH FINDINGS: H-1, H-2,
M-1…M-7, L-1…L-5). The audit's original findings are preserved there; this
report records each correction, the files touched, the tests that pin it,
and the real verification results.

## Classification summary

| Finding | Classification |
|---|---|
| H-1 Legacy `ready` renders as Ready | FIXED |
| H-2 Tests hand-set their result | FIXED |
| M-1 Same-hash refresh not persisted | FIXED |
| M-2 `pagesNotChecked` always zero | FIXED |
| M-3 Parser accepts contradictions | FIXED |
| M-4 Dead coverage codes; forbidden merged | FIXED |
| M-5 Legacy page inconsistency | ACCEPTED |
| M-6 A-4 too narrow | FIXED |
| M-7 No parser test | FIXED |
| L-1…L-5 Low findings | ACCEPTED (one dead label removed) |

## H-1 — UI parser: `ready` without valid detection degrades to `unknown`

**Classification: FIXED.**

- `static/main-custom-ui/src/shared/context.ts`: `parseState` is now a raw
  claim only. New `parseAssessment` cross-checks the whole record:
  - `ready` passes only with `detection = no_gaps`, `score = 1` and zero
    coverage reasons. Anything else degrades to
    `unknown`/`incomplete`/`null`.
  - `needs_attention` passes only with `detection = gaps_found`
    (legacy `gapsFound` dual-reads to it, decision D2).
  - `unknown` passes only with `detection = incomplete`; a numeric score
    with incomplete detection is dropped to `null`.
  - Every other combination (legacy `ready` with no detection field,
    `ready` + `incomplete`, `needs_attention` + `no_gaps`, unknown state
    strings) degrades to `unknown`/`incomplete`/`null`. Inherited state
    strings are never treated as evidence of preparation.
- `CoverageView` gained `pagesForbidden`, `linksTruncated`,
  `pagesTruncated`.
- Tests: `test/uiParser.test.ts` (9 cases) drives the real parser module
  via a bridge stub (`test/support/forgeBridgeStub.ts` +
  `test/support/bridgeStubLoader.mjs`): legacy ready, ready+incomplete,
  ready with wrong score/reasons, valid ready passthrough, contradictory
  `needs_attention`, numeric score with incomplete detection, valid
  `needs_attention`, legacy `gapsFound`, unknown strings.

## H-2 — Tests hand-set the result they claim to prove

**Classification: FIXED.**

- New `src/core/pageReads.ts` holds the page-read loop previously inline
  in `adapters/forgeContext.ts`. The adapter now only injects the Forge
  reader (`asUser()` Confluence reads) and page ingest; the traversal,
  counters and placeholder logic are shared code, so tests exercise the
  real path.
- `test/pageReads.test.ts` (5 cases): traversal → `runRules` → panel
  response with nothing hand-set.
- Panel derivation tests in `test/panel.test.ts` (5 cases): only
  `needsSpec` is passed; `expectedEvidencePresent` is derived by
  `buildIssueContextResponse`.
- A-4 extended in `test/phaseA.test.ts` (see M-6).
- Existing independent-coverage tests were kept, not weakened.

## M-1 — Same-hash refresh is not persisted

**Classification: FIXED.**

- `src/core/versioning.ts`: `VersionResult` gained `refreshed`, true when
  the same-hash branch carries a differing `hasContent`, `bodyState`,
  `truncated`, `lastSeenAt` or `deleted`. `changed` still means "hash
  changed" only (no generation churn, no `previousHash`).
- `src/adapters/repositories.ts`: `sources.save` writes when
  `changed || refreshed`; a row with nothing new still skips the write.
  `SaveSourceResult` also reports `refreshed`.
- Tests: versioning M-1 case (legacy row gains `hasContent: true`,
  `truncated` and new `lastSeenAt`; identical row reports
  `refreshed: false`) and a repository round-trip proving the stored row
  is rewritten exactly once on refresh and not at all on an identical
  re-save (`backend.writes` counted).

## M-2 — Page-cap counter always zero; truncation reasons conflated

**Classification: FIXED.**

- `src/core/ingest.ts`: `IssueIngest` now exposes `pagesDropped`
  (referenced pages beyond the cap, computed **before** the slice that
  discards them) and `linksTruncated`.
- `src/core/pageReads.ts`: `pagesNotChecked = pagesDropped`;
  `pagesTruncated` when > 0; `linksTruncated` from the ingest link cap
  (legacy single-flag rows only fall back to `truncated_links` when no
  split is present).
- `src/core/types.ts`: `AssessmentCoverage` gained `pagesForbidden`,
  `linksTruncated`, `pagesTruncated` (and keeps aggregate `truncated`
  for stored-row compatibility). `normaliseCoverage` defaults missing
  fields to 0/false, so legacy rows cannot become a complete check.
- Tests: `test/pageReads.test.ts` drives an issue with cap+3 page refs
  through the traversal: exactly cap reads happen, `pagesNotChecked = 3`,
  verdict `unknown`, reason `truncated_pages` present and
  `truncated_links` absent. Link-truncation distinctness is pinned in the
  same file.

## M-3 — Parser accepts contradictory combinations

**Classification: FIXED.** Covered by the `parseAssessment` cross-check
above and the M-3 cases in `test/uiParser.test.ts` (needs_attention +
no_gaps degrades; numeric score with incomplete detection dropped;
valid combinations pass unchanged).

## M-4 — Coverage reasons without producers

**Classification: FIXED.**

- `page_forbidden` — produced. The traversal records forbidden reads in a
  new `pagesForbidden` counter (subset of `pagesUnreadable`);
  `assessFrom` emits `page_forbidden`. No record is built for a forbidden
  page: no id, title or URL can leak (asserted in tests).
- `page_not_found` — produced. `assessFrom` emits it whenever
  `pagesNotFound > 0`, including direct calls with no visible gap, so a
  confirmed absent page can never yield `ready` from the pure function.
  Pinned by a direct `assessFrom` test and by the traversal 404 case
  (`needs_attention` with the `brokenLink` gap).
- `issue_unreadable` — removed from the contract. It had no producer and
  duplicated `issue_not_read` (an unreadable issue produces a degraded
  response with no assessment at all). Removed from `CoverageReason`,
  `REASON_ORDER` and the UI labels; verified zero occurrences in
  `src/`, UI source and tests.
- `truncated_pages` — now produced (M-2). `truncated_links` represents
  link-cap truncation only.
- Tests: traversal forbidden (no leak of id/title/excerpt in the
  serialised response), traversal 404, direct `assessFrom` cases for
  `pagesNotFound` and `pagesForbidden`.

## M-5 — Legacy pages treated inconsistently by two rules

**Classification: ACCEPTED.** Documented transitional behaviour, unchanged:
`hasUsefulContent` requires `hasContent === true` while
`outdatedDocumentGap` keeps firing for legacy rows (`hasContent` absent)
until re-read. The same-hash persistence fix (M-1) shortens the window:
the stored row now gains `hasContent` on the next re-read. No further
change in this remediation.

## M-6 — A-4 too narrow

**Classification: FIXED.** `test/phaseA.test.ts` gained A-4-extended
cases: visible gap with complete coverage (`needs_attention`, numeric
score < 1, no reasons, `confirmed`), visible gap with incomplete
coverage (reasons kept, `incomplete`), and a score/null ⇔ incomplete
property sweep across gap and no-gap cases including `pagesNotFound`
and `pagesForbidden`.

## M-7 — No automated test for the browser parser

**Classification: FIXED.** `test/uiParser.test.ts` imports the real
parser module (bridge stubbed) and covers H-1/M-3/D2 combinations.

## L-1…L-5 — Low findings

**Classification: ACCEPTED**, with one cleanup: the dead `gapsFound`
label entry was removed from `ContextPanel.tsx` (the parser already maps
it). `closedDependency` evidence class (L-1), the always-false
`descriptionUnavailable` input (L-2), reserved vocabulary (L-3),
redundant tests (L-4) and the test-only `assess` wrapper (L-5) are
unchanged and remain documented limits; none was in the authorised
correction list.

## Decision D6 (owner interpretation, recorded in the decision log)

- Empty description: no gap, no block.
- `ci:needs-spec` requires document evidence; an empty page does not
  satisfy it; insufficient evidence blocks `ready`.
- No description gap invented without an explicit policy.

Recorded in `TASK_2_PHASE_A_DECISION_LOG.md` (§ "Remediation decisions")
and applied by the existing panel derivation — now pinned by panel-level
tests. No new rule was created.

## Files changed

| File | Change |
|---|---|
| `src/core/types.ts` | `CoverageReason` minus `issue_unreadable`; `AssessmentCoverage` + `pagesForbidden`, `linksTruncated`, `pagesTruncated` |
| `src/core/ingest.ts` | `IssueIngest.pagesDropped`, `linksTruncated` (pre-slice counts) |
| `src/core/pageReads.ts` | New: pure page-read traversal shared by adapter and tests |
| `src/adapters/forgeContext.ts` | Binding only: injects reader + ingest into `readReferencedPages` |
| `src/core/rules.ts` | `REASON_ORDER` updated; `page_forbidden`/`page_not_found` producers; split truncation reasons; `normaliseCoverage` for new fields |
| `src/core/panel.ts` | Degraded coverage gains the new fields |
| `src/core/versioning.ts` | `VersionResult.refreshed` |
| `src/adapters/repositories.ts` | Persist same-hash refreshes; skip truly unchanged rows |
| `static/.../shared/context.ts` | `parseAssessment` cross-check; `CoverageView` fields |
| `static/.../shared/ContextPanel.tsx` | Removed dead `issue_unreadable` label and dead `gapsFound` entry |
| `test/uiParser.test.ts`, `test/support/forgeBridgeStub.ts`, `test/support/bridgeStubLoader.mjs` | New parser tests with stubbed bridge |
| `test/pageReads.test.ts` | New traversal tests |
| `test/phaseA.test.ts`, `test/panel.test.ts`, `test/versioning.test.ts`, `test/repositories.test.ts`, `test/rules.test.ts` | New M-1/M-4/M-6/panel-derivation cases; coverage literals updated |

Not modified: `manifest.yml`, scopes, events, `app.id`, storage entities,
propagation, pipeline, graph mapping. D4/D8 untouched (Phase 0 gate). No
open-dependency rule. No new reads or scopes.

## Verification (real results, local only)

Run from `context-intelligence/` after the last code change:

| Command | Result |
|---|---|
| `npm test` | 182 tests, 182 pass, 0 fail, exit 0 (156 prior + 26 new/updated) |
| `npm run typecheck` | exit 0 (backend + frontend) |
| `npm run build:backend` | exit 0 |
| `npm --prefix static/main-custom-ui run build` | exit 0 (`✓ built in 1.20s`) |

Manifest review:

- `manifest.yml` was not edited in this remediation (modification time
  2026-12-10 12:40, predating this work; 3335 bytes).
- `app.id` remains `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406`.
- Scopes remain exactly `read:jira-work`,
  `read:confluence-content.summary`, `read:page:confluence`,
  `storage:app`.
- Events remain the 5 approved; no deleted-page event.
- Note: the pre-deployment backup cited by earlier reports
  (`../backups/context-intelligence-pre-deployment-20261210-144946/`) is
  **not present in this workspace**, so a byte diff against it could not
  be re-run. The check above is by content and modification time.

State compatibility: the three valid backend combinations and the legacy
`gapsFound` dual-read are pinned by `test/uiParser.test.ts`; backend
`assessFrom` combinations are pinned by A-4-extended.

**Live claims: NOT VERIFIED.** No Forge login, no Atlassian contact,
nothing deployed or installed. The traversal tests prove the shared core
loop with fixture outcomes; the Forge binding in `forgeContext.ts` (the
`asUser()` request calls themselves) cannot run under Node and was not
executed.

Documentation updated: `TASK_2_PHASE_A_IMPLEMENTATION_REPORT.md` (§1.4,
§1.5, §1.7 notes + §7 remediation summary),
`TASK_2_LOCAL_INFRASTRUCTURE_STATUS.md`,
`TASK_2_PHASE_A_DECISION_LOG.md` (remediation decisions incl. D6),
`TASK_2_PHASE_A_CLOSURE_AUDIT.md` (addendum; original findings preserved).

## Stop point

Remediation ends here. Phase B was **not** started and requires separate
explicit authorisation.
