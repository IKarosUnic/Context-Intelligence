# Task 2 — Phase A Decision Log

Date: 10 December 2026. Records which recommendations from
`TASK_2_READINESS_CONTRACT_DECISIONS.md` (D1–D8, N1–N8) were applied in
the local Phase A implementation, which were deferred and why, and
which remain owner decisions. No decision here changes scopes,
manifest, permissions or product policy beyond the authorised Phase A
contract fix.

---

## Applied in Phase A

| ID | Decision | How applied | Justification |
|---|---|---|---|
| D1 | Separate detection from evaluation, verified gap wins | `Assessment.detection` + `state`; precedence in `assessFrom` (`rules.ts`) | Only structure that prevents false `ready` without hiding proven gaps. Core of the audit fix |
| D2 | Rename `gapsFound` → `needs_attention`, dual read | Backend writes only `needs_attention`; UI parser accepts both; legacy rows overwritten on next request | Vocabulary must not collide once D1 exists; dual read keeps old rows safe |
| D3 | `score: number \| null`, null when incomplete | `assessFrom`; property test A-4 | A number from partial detection asserts a measurement that does not exist |
| D6 | Empty description: no gap, no block, unless policy requires | `descriptionEmpty` state fact at ingest; no rule reads it; no coverage effect in Phase A | "Empty field" is not universally a defect; inventing a universal requirement repeats the false-ready error in reverse |
| D7 | Minimum content = converted text non-empty | `hasContent` at ingest; `page_empty` blocks `ready`; template-with-text counts as content (RC-20) | No magic length; template detection has no reliable signal |
| N1 (part) | Evidence classes on gaps + assessment | Closed `EvidenceClass` enum; gaps `confirmed`; assessment class capped by completeness. Edges/impact deferred to C/D | Cheap now, expensive to retrofit; `contradictory` reserved with no producer |
| N2 | Coverage reasons as closed codes, no ids | `CoverageReason` enum; serialisation tests (RC-6, RC-21/A-3) | Only way to show incompleteness under P5/P11 without leaking the source |
| N3 | Separate typed counters, remove aggregate | `AssessmentCoverage` per-type counters in types, adapter, panel, UI parser | `sourcesRead` mixed issue, 404s and unread pages; per-type counts diagnose honestly |

## Deferred by design (not Phase A)

| ID | Decision | Status | Reason |
|---|---|---|---|
| D4 | `closedDependency` evidence Option A (`[issue]`) | **Deferred to Phase 0 gate** | Needs owner payloads confirming the instance link payload carries target status/updated. Without them the gap stays hidden-but-counted, exactly as the decisions document prescribes |
| D5 | Open-dependency rule | **Not created** | Owner instruction for this task; also the decisions document says decide after Phase 0. Current behaviour (no gap for open links) is preserved and tested (RC-12 family) |
| D8 | `parent` → `memberOf` | **Deferred to Phase 0 gate** | Needs confirmation the field travels under `read:jira-work`. No field requested, no scope touched |
| N1 (edges/impact) | Evidence class on edges and impact steps | Deferred to Phases C/D | Phase A scope per decisions document gate table |
| N4 | Requirement rows (Phase E) | Deferred | Phase E only; label policy unchanged in Phase A |
| N5 | No person/decision/objective nodes in A–D | Honoured | No node types added |
| N6 | Confirmed vs potential impact | Deferred to Phase D | Propagation unchanged |
| N7 | No contradiction detection in A–E | Honoured | `contradictory` enum value exists; no producer in code; `contradictionFlag` remains TYPE ONLY |
| N8 | Human-context constraints (opt-in, presentation-only) | Recorded, nothing built | Phase F, separate approval |

## Technical resolutions (no product-policy change)

These were resolvable inside the approved Phase A contract and needed
no owner decision:

1. **Empty linked page + `ci:needs-spec`.** Phase A blocks `ready`
   (coverage `page_empty` + expected evidence absent) but does **not**
   emit `missingDocument`, because the page is linked and "no page is
   linked" would be false. A useful-content requirement gap citing
   issue + policy belongs to Phase B/E. Recorded here because the
   expanded test strategy's B-2 expectation ("requirement unmet") is
   satisfied at the verdict level in Phase A, not yet at the gap level.
2. **Empty page + `outdatedDocument`.** `outdatedDocumentGap` returns
   null when `hasContent === false`. Rationale: there is no content to
   be stale against; coverage reports the page instead. Legacy pages
   (`hasContent` absent) keep prior behaviour until re-read.
3. **Legacy coverage rows.** `normaliseCoverage` zeroes missing
   counters; the `assess` wrapper blocks `ready` for any row without
   counters. Old rows can never be read as a complete check.
4. **Truncation reason.** The single `truncated` flag maps to
   `truncated_links` in Phase A. Splitting links/pages is Phase B
   adapter work; `truncated_pages` is already in the enum.
5. **`descriptionUnavailable` adapter input is always false.** The
   description rides in the issue read, so there is no separate failure
   outcome today. The code path exists for a future split read.
6. **Rule version stays `v1`.** `POLICY_V1.ruleVersion` was not changed:
   the five rules' criteria did not change in Phase A (only assessment
   semantics and two exclusion edges did), and changing the version
   string would churn gap ids for no evidence benefit. If the owner
   prefers `v2` for the contract, it is a one-line follow-up.

## Pending owner decisions (unchanged)

- D4 and D8 after Phase 0 payloads; D5 (open-dependency rule) after
  Phase 0, if ever.
- Whether a future policy should require a non-empty description or
  useful page content as a *gap* (Phase B/E), and with what wording.
- The N4/N6/N8 phase gates and any Phase B–G authorisation.

## Remediation decisions (11 December 2026 — Phase A closure audit)

Applied after `TASK_2_PHASE_A_CLOSURE_AUDIT.md`. Original findings are
preserved there as history; this section records their resolution.

| ID | Decision | How applied | Justification |
|---|---|---|---|
| D6 (owner interpretation, 11 Dec 2026) | Empty description: no gap. `ci:needs-spec` requires document evidence. An empty page does not satisfy it. Insufficient evidence blocks `Ready`. No description gap without an explicit policy | Recorded here verbatim as the owner interpretation. Panel derivation (`needsSpec` + useful page content) blocks `ready` with `insufficient_evidence`; no rule reads `descriptionEmpty`; no description gap was invented | Resolves audit condition C-5. An empty description is a fact, not a defect; `ci:needs-spec` is the explicit policy that requires *document* evidence, and only linked page content can satisfy it |
| H-1/M-3 | UI parser cross-checks `state` × `detection` × `score` × reasons; only the three valid v2 combinations pass; `ready` requires `detection=no_gaps`, `score=1`, no reasons | `parseAssessment` in `static/.../shared/context.ts`; contradictory or legacy payloads degrade to `unknown`/`incomplete`/`null`; `gapsFound` dual-read kept | A raw state string is a claim, not proof. Inherited/legacy states must never render "Ready" |
| M-1 | Same-hash refresh persists `hasContent`, `bodyState`, `truncated`, `lastSeenAt` (and `deleted`); unchanged rows skip the write | `VersionResult.refreshed` in `versioning.ts`; `sources.save` writes when `changed || refreshed` | Same hash means no new generation, not "nothing to store": content facts describe the latest observation |
| M-2 | Page-cap drops counted at ingest, before slicing (`pagesDropped`); link vs page truncation distinguished | `IssueIngest.pagesDropped`/`linksTruncated`; `readReferencedPages` in `core/pageReads.ts`; `truncated_pages` emitted for cap drops, `truncated_links` for link caps | A counter computed after slicing is always zero; two different cuts need two different reasons |
| M-4 | `page_forbidden` and `page_not_found` produced with real producers; `issue_unreadable` removed from the contract | New `pagesForbidden` counter (subset of `pagesUnreadable`); adapter records forbidden distinctly; `assessFrom` emits `page_not_found` for `pagesNotFound > 0`; `issue_unreadable` deleted from `CoverageReason`, reason order and UI labels | A forbidden page and a confirmed absent page are different outcomes with different user meaning; an unreadable issue is already covered by `issue_not_read` (the degraded response carries no assessment), so the dead code was removed rather than kept as vocabulary |
| H-2/M-6/M-7 | Tests drive the real traversal and panel derivation; A-4 extended to gap cases; direct `pagesNotFound` pin | `test/pageReads.test.ts` (traversal → rules → panel), `test/uiParser.test.ts` (direct parser), panel derivation tests in `test/panel.test.ts`, A-4 extension in `test/phaseA.test.ts` | Hand-set counters proved `assessFrom` in isolation but not the wiring where M-2/M-4 lived |

Explicitly **not** decided here: D4 and D8 remain gated on Phase 0 real
payloads; no open-dependency rule was created (D5); no scope, manifest,
event or storage-model change was made.

## Stop point

Phase A is complete locally. No Phase B work was started. Awaiting
owner authorisation before Phase B.
