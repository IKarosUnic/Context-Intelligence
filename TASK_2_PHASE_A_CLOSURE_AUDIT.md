# TASK 2 — PHASE A CLOSURE AUDIT

Date: 11 December 2026. Read-only local audit. No code, test, documentation, manifest, scope or `app.id` was changed by this audit. The only file created is this report. No Atlassian contact was made. No Phase B, Task 2.7 or Task 3 work was started.

---

## Remediation addendum (11 December 2026)

The findings below are the original audit text, preserved as history.
The owner authorised corrections only (no Phase B). Resolution, with
per-finding classification, files and real test results, is in
`TASK_2_PHASE_A_REMEDIATION_REPORT.md`. Summary:

| Finding | Resolution |
|---|---|
| H-1 | **FIXED** — parser cross-checks state × detection × score × reasons |
| H-2 | **FIXED** — traversal/panel/parser tests replace hand-set inputs |
| M-1 | **FIXED** — same-hash refresh persisted; unchanged rows skip writes |
| M-2 | **FIXED** — drops counted at ingest before slicing; reasons split |
| M-3 | **FIXED** — contradictory combinations degrade to `unknown` |
| M-4 | **FIXED** — `page_forbidden`/`page_not_found` produced; `issue_unreadable` removed |
| M-5 | **ACCEPTED** — transitional legacy behaviour, documented |
| M-6 | **FIXED** — A-4 extended with gap cases |
| M-7 | **FIXED** — direct parser tests |
| L-1…L-5 | **ACCEPTED** (dead `gapsFound` label removed; rest documented) |

Decision D6 owner interpretation recorded in
`TASK_2_PHASE_A_DECISION_LOG.md`. Verification after remediation:
182/182 tests, typecheck 0, both builds 0. Manifest untouched. Live
state remains NOT VERIFIED. No Phase B work was started.

---

## 1. General result

**PASS WITH FINDINGS**

The current backend does not return a false `ready` in the inspected panel path. The pure assessment function produces only valid state combinations. All 156 tests pass. Typecheck and both builds pass.

The result is not clean PASS. I found one HIGH compatibility defect in a mixed-version window, and several MEDIUM defects in persistence, adapter counters and test strength. Phase B should not start until the HIGH finding and the named Phase B conditions are resolved or explicitly accepted.

Live state remains **NOT VERIFIED**. This audit used files and local commands only.

## 2. Findings by severity

### CRITICAL

None found.

No current-version path was found that returns `ready` from the incomplete evidence cases tested. No scope, manifest or `app.id` change was found. No LLM import was found in `context-intelligence/src`.

### HIGH

#### H-1 — Legacy `ready` can still render as `Ready` in the new UI

- File: `context-intelligence/static/main-custom-ui/src/shared/context.ts`
- Function: `parseState`, lines 127–132; used at line 167.
- Code fact: `parseState` returns `ready` whenever the raw value is `ready`. It does not check `detection`.
- Separate fact: `parseDetection` returns `incomplete` when `detection` is absent or unknown.
- Result: the parser can produce `state: ready` with `detection: incomplete`.
- Conflicting claim: `TASK_2_PHASE_A_IMPLEMENTATION_REPORT.md` §1.7 says a legacy `ready` row without `detection` renders as `unknown`. The code does not do that.
- Comment conflict: the comment at lines 128–131 says a legacy `ready` should degrade unless the new contract confirms it. The next line returns `ready` without that check.
- Risk: in a mixed-version window, an old backend response with `state: ready` and no `detection` field shows “Ready — checked, no gaps found”. That is the false-ready failure Phase A was meant to remove.
- Limit: current backend responses always include the new `detection` field. The normal panel path recomputes the assessment on each request. The defect needs an old response or stored old row reaching the new parser.

#### H-2 — Several Phase A tests hand-set the result they claim to prove

- File: `context-intelligence/test/phaseA.test.ts`
- Examples:
  - RC-4 builds coverage by hand with `pagesEmpty: 1`. It does not run the adapter counter code.
  - RC-6 builds a panel response with `pages: []`, `gaps: []` and `pagesUnreadable: 1`. The forbidden page fixture is not passed through the adapter. The no-leak assertion is weak because the secret page data was never in the input records.
  - RC-7 computes `gaps` from rules, then passes a hard-coded `gaps: []` to `assessFrom`.
  - RC-2 filters the rule output to only `missingDocument` before assessment. The same fixture also creates a `noOwner` gap. The real panel input would contain both gaps.
  - B-2 filters out `noOwner` by hand and passes `expectedEvidencePresent: false` by hand. It does not test the derivation in `panel.ts`.
  - A-1 asserts only rule output. Its comment says coverage blocks `ready`, but the test never calls `assessFrom` or the panel builder.
- Risk: a break in counter wiring, panel derivation or adapter read handling can stay green. Finding M-2 below is an example of a wiring defect that the current test shape did not catch.

### MEDIUM

#### M-1 — Same-hash refresh of `hasContent` is not persisted

- Files:
  - `context-intelligence/src/core/versioning.ts`, `applySourceVersion`, same-hash branch at line 97.
  - `context-intelligence/src/adapters/repositories.ts`, `sources.save`, lines 73–82.
- Fact: `applySourceVersion` returns a refreshed record with new `bodyState`, `hasContent`, `truncated` and `lastSeenAt`.
- Fact: `sources.save` returns early when `changed` is false. It does not call `store.put`.
- Result: a stored legacy page without `hasContent` keeps the old stored row after a same-hash re-read.
- Conflicting claim: the implementation report §1.5 says a legacy row is corrected on the next read. The current panel response is corrected because it uses the fresh ingest. The stored row is not corrected.
- Risk: stored-row consumers, mainly trigger propagation, can still see `hasContent === undefined` after re-read. See M-5.

#### M-2 — `pagesNotChecked` from the page cap is always zero in the real adapter path

- Files:
  - `context-intelligence/src/core/ingest.ts`: `truncated` is set at line 262 when `pageRefs.length > POLICY_V1.maxPagesPerIssue`; the returned `pageRefs` are already sliced at line 272.
  - `context-intelligence/src/adapters/forgeContext.ts`, lines 164–165 and 220.
- Fact: the adapter slices `issueIngest.pageRefs` again and computes `pagesNotChecked` from that already-sliced list.
- Result: pages dropped by the cap do not increase `pagesNotChecked` in the real path. Only `record.truncated` carries the signal.
- Effect: `ready` is still blocked, because `truncated` adds `truncated_links`. The reason name is wrong for dropped pages, and the counter claim in the implementation report §1.4 is not true for this path.
- Test gap: the `page_not_checked` test calls `assessFrom` directly with a hand-set counter. No adapter-level test covers the cap.

#### M-3 — The UI parser accepts contradictory field combinations

- File: `context-intelligence/static/main-custom-ui/src/shared/context.ts`
- Functions: `parseState` lines 127–132, `parseDetection` lines 134–140, assessment assembly lines 167–181.
- Fact: `state`, `detection`, `score` and `coverageReasons` are parsed independently. No cross-field check exists.
- Possible parser outputs include:
  - `ready` + `detection: incomplete` (see H-1).
  - `ready` + `score: null`, if the payload says so.
  - `needs_attention` + `detection: no_gaps`.
  - `unknown` + numeric `score`, because line 174 keeps any numeric score.
- Effect today: `ContextPanel.tsx` renders the label from `state` only. It does not render `score`. The visible risk is mainly the `ready` case.
- Risk: a future consumer that trusts `detection` or `score` can disagree with the label.

#### M-4 — Three coverage codes exist but have no producer; forbidden is merged into unavailable

- Files:
  - `context-intelligence/src/core/types.ts`, `CoverageReason` lines 136–149.
  - `context-intelligence/src/core/rules.ts`, `REASON_ORDER` lines 332–343 and `assessFrom` lines 409–446.
  - `context-intelligence/src/adapters/forgeContext.ts`, read loop lines 168–218.
- Facts:
  - `issue_unreadable` is never added in `assessFrom`.
  - `page_forbidden` is never added. The adapter merges forbidden into `pagesUnreadable`, and `assessFrom` maps that counter only to `page_unavailable`.
  - `page_not_found` is never added. The `pagesNotFound` counter is produced, but `assessFrom` ignores it when building reasons.
- Effect: no false `ready` results from this in the current panel path. A 404 normally creates a visible `brokenLink` gap, so the verdict becomes `needs_attention`. A forbidden page still blocks `ready` with `page_unavailable`.
- Risk: diagnostics are less precise than the contract suggests. A direct `assessFrom` caller can pass `pagesNotFound > 0` with no gaps and no other reason and receive `ready`. The panel path does not do that today because the gap exists.

#### M-5 — Legacy pages without `hasContent` are treated inconsistently by two rules

- File: `context-intelligence/src/core/rules.ts`
- Facts:
  - `hasUsefulContent` lines 160–162 requires `hasContent === true`. Unknown content is not useful content.
  - `outdatedDocumentGap` lines 127–130 returns null only when `hasContent === false`. When `hasContent` is `undefined`, the old outdated behaviour remains.
- Result: for a legacy stored page under `ci:needs-spec`, the page does not satisfy the document requirement, but it can still produce an `outdatedDocument` gap.
- Assessment: the decision log records this as a deliberate transitional choice. The panel path re-reads pages as the user, so fresh records have `hasContent`. The exposure is stored-row propagation.
- Risk: MEDIUM, not HIGH, because the current panel verdict does not rely on the stored legacy value.

#### M-6 — A-4 does not test the full score/detection property

- File: `context-intelligence/test/phaseA.test.ts`, test A-4.
- Fact: all five cases pass `gaps: []`. The property is checked only for no-gap inputs.
- Missing cases: visible gap with complete coverage, visible gap with incomplete coverage, and `needs_attention` with a numeric score.
- Partial cover: RC-15 checks that a gap case has a non-null score. RC-2 and the older S1–S5 test check gap states. The named property test itself is narrower than its title.

#### M-7 — No automated test covers the browser parser

- Files:
  - `context-intelligence/static/main-custom-ui/src/shared/context.ts`
  - No test file imports `parseIssueContext` or `parseState`.
- Effect: H-1 and M-3 have no regression test. Strategy case A-2 (resolver shape v2 and old-parser degradation) has no direct automated proof in the current suite.

### LOW

#### L-1 — `closedDependency` gaps carry `evidenceClass: confirmed` while hidden

- File: `context-intelligence/src/core/rules.ts`, `makeGap` line 84 and `closedDependencyGaps` lines 225–252 approx.
- Fact: every rule gap is created with `evidenceClass: confirmed`. `closedDependency` cites `jira:<linked key>`, which the panel adapter does not verify and therefore hides.
- Mitigation: panel delivery hides the gap. The class is not shown in `ContextPanel.tsx`.
- Risk: LOW today. A future consumer of stored gaps could misread the class as delivery proof. D4 remains deferred by design.

#### L-2 — `descriptionUnavailable` is wired but always false

- Files: `context-intelligence/src/core/panel.ts` input definition; `context-intelligence/src/adapters/forgeContext.ts` line 316 passes `false`.
- Fact: the description rides in the issue read. There is no separate failure outcome in the adapter today.
- Effect: the `insufficient_evidence` path for this input is dead in production. The implementation report §5.4 already states this limit.

#### L-3 — Dead or reserved vocabulary is larger than the producer set

- Facts:
  - Evidence classes `inferred`, `unavailable`, `contradictory` and `requires_human_validation` have no Phase A producer in gaps or assessments.
  - Coverage codes `issue_unreadable`, `page_forbidden`, `page_not_found` and `truncated_pages` have labels in the UI but no backend producer.
- Assessment: reserved vocabulary is acceptable when documented. `truncated_pages` and the dead-input limit are already recorded in the implementation report §5. The other three reason codes are not called out as unproduced.

#### L-4 — Redundant tests

- Facts:
  - RC-13, RC-14, RC-16 and A-4 overlap on the same `assessFrom` reason paths.
  - RC-6 and RC-14 both exercise `pagesUnreadable: 1` → `page_unavailable`.
  - Older S1–S5 in `test/rules.test.ts` overlaps RC-1, RC-2, RC-3 and RC-15.
- Assessment: redundancy is not a defect by itself. It does add maintenance cost. No test was found that asserts a false expected value against current behaviour.

#### L-5 — `assess` wrapper is test-only in practice

- File: `context-intelligence/src/core/rules.ts`, `assess` lines 514–539.
- Fact: the only callers found are in `test/rules.test.ts`. Production panel code uses `assessFrom`.
- Risk: LOW. The wrapper keeps a legacy path alive with `discoveryFailed: false` hard-coded. If a future caller uses it for a live verdict, discovery failure cannot be expressed.

## 3. State matrix and precedence

### 3.1 Combinations produced by `assessFrom`

Source: `context-intelligence/src/core/rules.ts`, `assessFrom` lines 409–506.

| Visible gaps | Reasons set | detection | state | score | assessment evidenceClass |
|---|---|---:|---|---:|---|
| ≥1 | empty | `gaps_found` | `needs_attention` | numeric, severity penalties, floor 0 | `confirmed` |
| ≥1 | non-empty | `gaps_found` | `needs_attention` | numeric, severity penalties, floor 0 | `incomplete` |
| 0 | empty | `no_gaps` | `ready` | 1 | `confirmed` |
| 0 | non-empty | `incomplete` | `unknown` | `null` | `incomplete` |

Produced combinations are only three of the nine possible pairs:

- `gaps_found` + `needs_attention`
- `no_gaps` + `ready`
- `incomplete` + `unknown`

No impossible pair is produced by `assessFrom`. In particular, `ready` never occurs with `incomplete`, and `unknown` never occurs with `gaps_found`.

Score rule holds in `assessFrom`: `score` is `null` exactly when `detection` is `incomplete`. `score` is 1 only on `ready`.

### 3.2 Combinations the UI parser can represent

Source: `context-intelligence/static/main-custom-ui/src/shared/context.ts` lines 127–181.

The parser does not enforce the matrix above. It can represent pairs that `assessFrom` cannot produce, including `ready` + `incomplete` (H-1, M-3). The backend is the source of the normal response. The risk window is old, mixed or malformed payloads.

### 3.3 Precedence checks

| Case | Expected contract | Code path | Verdict |
|---|---|---|---|
| Confirmed visible gap + incomplete coverage | `needs_attention` / `gaps_found`, reasons kept | `assessFrom` gaps branch runs before the complete check; reasons are attached | Correct |
| No gaps + complete coverage | `ready` / `no_gaps`, score 1 | `assessFrom` complete branch | Correct |
| No gaps + incomplete coverage | `unknown` / `incomplete`, score null | `assessFrom` final branch | Correct |
| Hidden gap only | blocks `ready`, reason `hidden_gaps_present` | `panel.ts` passes `hasHiddenGaps` to `assessFrom` | Correct in panel path |
| Expected evidence absent, no gap invented | blocks `ready`, reason `insufficient_evidence` | `panel.ts` lines 141–144 derive `expectedEvidencePresent` from `needsSpec` and `hasUsefulContent` | Correct for missing page, empty page and legacy unknown-content page |
| Empty page, no `ci:needs-spec` | `unknown`, `page_empty`, no outdated gap | `outdatedDocumentGap` returns null for `hasContent === false`; counter adds reason | Correct |
| Body-unavailable page | `unknown`, `page_body_unavailable`, no outdated gap | `bodyState !== present` guard plus counter reason | Correct. R19 second half is present |
| Forbidden or unavailable page | blocks `ready`, no gap, no source identity in reasons | Adapter creates no record for forbidden; counter maps to `page_unavailable` | Correct verdict; reason is less precise than the vocabulary (M-4) |
| Remote-link discovery failure | blocks `ready`, reason `discovery_remote_links_failed` | Adapter sets `discoveryFailed` from the remote-link outcome; panel passes it through | Correct |
| Truncation | blocks `ready` | `truncated` counter adds `truncated_links` | Correct verdict; reason granularity is wrong for page-cap drops (M-2) |
| Page cap drops pages | counter should show unchecked pages | Adapter computes zero after double slice (M-2) | Counter defect; verdict still blocked by `truncated` |
| Empty description, no policy | no gap; `ready` possible | No rule reads `descriptionEmpty`; RC-1 passes | Correct under D6 as implemented |
| Empty description under `ci:needs-spec` | Decision D6 text can be read as blocking | Panel `needsSpec` checks page content only, not description | Open interpretation. See §7 condition C-5 |
| Open dependency | no gap in Phase A | No open-dependency rule exists; RC-18 checks the generic-link case | Correct under the Phase A instruction |
| Confirmed 404 page | visible `brokenLink` gap citing the issue | `brokenLinkGaps` requires a `notFound` placeholder and a matching ref | Correct. `page_not_found` reason itself is never emitted (M-4) |

## 4. Evidence and security audit

### 4.1 Evidence classes

- `EvidenceClass` is a closed enum in `context-intelligence/src/core/types.ts` lines 118–125.
- `makeGap` sets `confirmed` for every rule-produced gap (`rules.ts` line 84).
- Assessment class is capped correctly in `assessFrom`: `ready` is `confirmed`; `unknown` is `incomplete`; `needs_attention` is `confirmed` only when the reasons set is empty.
- `contradictory` has no producer. This matches decision N7.
- Gap-level caveat: see L-1 for `closedDependency`.

### 4.2 Provenance of each gap

| Rule | Evidence IDs | Delivery check | Audit result |
|---|---|---|---|
| `outdatedDocument` | `[page, issue]` | Both must be verified in the request | Correct. Empty page excluded when `hasContent === false` |
| `missingDocument` | `[issue]` | Issue verified | Correct. Fires only when no page and no ref exist |
| `brokenLink` | `[issue]` | Issue verified. Explanation names the page ID from the issue payload | Correct under P11. The ID came from the verified issue |
| `closedDependency` | `[issue, jira:<key>]` | Target is not in the adapter verified set, so the gap stays hidden | Correct delivery. Class caveat at L-1 |
| `noOwner` | `[issue]` | Issue verified | Correct |

Panel rule in `panel.ts` lines 118–139: a gap is visible only if every evidence ID is verified and every evidence record is present. Hidden gaps are counted. Suppressed evidence is counted. No partial evidence is shown.

### 4.3 Coverage reasons and counters

- Reasons are closed codes. No reason string is built from an ID, title or URL.
- `orderedReasons` in `rules.ts` emits codes in a fixed order. Output is deterministic for the same input.
- Counters carry counts only. A `pagesNotFound` count refers to a page ref already present in the verified issue. A forbidden count refers to the same class of refs. No new source identity is disclosed by a counter.
- Assessment `gapIds` in the panel response contain visible gaps only, because `panel.ts` passes the filtered visible list to `assessFrom`.
- Reason precision defects are recorded at M-2 and M-4. They affect diagnosis quality, not identity disclosure.

### 4.4 No inference-to-fact conversion

- No `@forge/llm` import exists under `context-intelligence/src`.
- `memberOf` is still declared in types but `graph.ts` produces only `documentsWorkItem`, `dependsOn`, `blocks` and `linksTo` edges. No `parent` read was added.
- `contradictionFlag` remains a declared gap type with no rule.
- Open links create no gap.
- Empty description creates no gap.
- Empty linked page under `ci:needs-spec` creates no `missingDocument` gap. It blocks `ready` through coverage. This matches the decision-log resolution, at verdict level.

### 4.5 `hasContent` consistency

- Fresh page ingest sets `hasContent` from converted text (`ingest.ts` line 333).
- 404 placeholder sets `hasContent: false` (`ingest.ts` line 125).
- Issue records do not set `hasContent`. Page-only meaning is documented in `types.ts` lines 59–65.
- Panel fresh-read path is consistent.
- Stored legacy rows and same-hash persistence are inconsistent. See M-1 and M-5.

## 5. Compatibility audit

### 5.1 Issue panel

- Entry: `static/main-custom-ui/src/panel/App.tsx` renders `ContextPanel`.
- `ContextPanel.tsx` labels come from `STATE_LABEL` lines 15–20. It includes a legacy `gapsFound` label entry, but `parseState` already maps `gapsFound` to `needs_attention`, so the raw entry is unreachable in normal flow. Harmless dead entry.
- Reasons render through `REASON_LABEL`. Unknown codes fall back to a generic sentence. Raw codes are not presented as sources.
- The panel does not render `score`, `detection` or gap `evidenceClass`. Display risk from M-3 is therefore limited today, except for the state label itself (H-1).

### 5.2 Global page

- Entry: `static/main-custom-ui/src/global/App.tsx` renders `HealthCard` only.
- It does not consume assessments, gaps or coverage. No Phase A compatibility risk was found there.

### 5.3 Resolvers

- `src/resolvers/context.ts` defines `getIssueContext`. It validates the issue key, catches failures and returns a degraded response on error. Request shape is unchanged.
- Response additions are additive: `detection`, `coverageReasons`, `evidenceClass`, typed counters, nullable `score`.
- `src/resolvers/impact.ts` is unchanged by Phase A contract items. It does not read assessments.
- No consumer of `state` other than the panel UI was found in `src` or the custom UI source.

### 5.4 Persistence and old data

- Assessments are stored raw through `repositories.ts` lines 152–164 with type casts and no runtime validation.
- `forgeContext.ts` reads the previous assessment only for `computedAt`. It does not deliver the stored state.
- Each panel request recomputes a fresh assessment and saves it after the response is built. Stored v1 rows are therefore overwritten in the normal path.
- `normaliseCoverage` in `rules.ts` lines 395–407 zeroes missing counters. A legacy coverage object cannot become a complete check through `assess`.
- Residual risks:
  - Same-hash source refresh is not persisted (M-1).
  - UI parser can misrepresent an old `ready` payload (H-1).
  - No validation rejects a malformed stored assessment if a future consumer starts trusting stored `state`.

### 5.5 Remaining `gapsFound` consumers

Search covered `context-intelligence/src` and `static/main-custom-ui/src`. Remaining hits:

- `static/main-custom-ui/src/shared/context.ts` line 130: dual-read mapping to `needs_attention`. Correct.
- `static/main-custom-ui/src/shared/ContextPanel.tsx` line 18: dead label entry. Harmless.
- Comments in `src/core/rules.ts` line 374 and `types.ts` line 207. Documentation only.
- Test fixture in `test/rules.test.ts` line 244 uses old counter names to prove legacy coverage cannot yield `ready`. Correct purpose.

No backend code writes `gapsFound`. No backend consumer compares against `gapsFound`.

## 6. Test audit and executed checks

### 6.1 Suite shape

- 17 test files. `grep -c` counts sum to 156 tests.
- `test/phaseA.test.ts` has 20 tests.
- Older suites remain in place, including rules, panel, pipeline, propagation, repositories and versioning tests.

### 6.2 Mapping to the required Phase A cases

Present by name or direct equivalent in `phaseA.test.ts`:

- RC-1, RC-2, RC-3, RC-4, RC-5, RC-6/RC-17, RC-7, RC-13, RC-14, RC-15, RC-16, RC-18, RC-19, RC-20, RC-21/A-3.
- A-1, A-4, plus N1 and `page_not_checked` cases.

Not present by name in `phaseA.test.ts`:

- RC-8, RC-9, RC-10, RC-11, RC-12.
- Some behaviour in that range is covered by older R-series tests in `test/rules.test.ts` (for example outdated firing, forbidden silence and dependency direction cases). The trace is not one-to-one. The implementation report claims only the RC-1…7 and RC-13…21 slice for the new file, which is accurate.
- A-2 has no direct automated test (M-7).

### 6.3 Weak or redundant tests

Weak tests are listed at H-2. The main pattern is hand-set counters and hand-filtered gap lists. These tests prove `assessFrom` logic. They do not prove adapter wiring.

Redundant tests are listed at L-4. No test assertion was found that contradicts current behaviour. All assertions match the code that produces them.

Missing adversarial or wiring cases:

1. Browser parser with legacy `ready`, legacy `gapsFound`, contradictory fields and numeric score with incomplete detection.
2. Adapter-level page-cap case proving `pagesNotChecked` and the emitted reason.
3. Adapter-level forbidden case proving no record is built and the counter/reason pair is correct.
4. Panel-level `needsSpec` derivation test without hand-passed `expectedEvidencePresent`.
5. Same-hash re-read proving the stored row gains `hasContent` (or an explicit test that persistence is intentionally deferred).
6. A-4 cases with visible gaps, complete and incomplete.
7. Direct `assessFrom` case for `pagesNotFound > 0` with no gaps, to pin the intended contract (M-4).

### 6.4 Commands executed in this audit

Run from the project root. No files were edited by the commands, apart from normal build output directories already used by the project.

| Command | Result |
|---|---|
| `npm --prefix context-intelligence test` | 156 tests, 156 pass, 0 fail, exit 0 |
| `npm --prefix context-intelligence run typecheck` | exit 0 |
| `npm --prefix context-intelligence run build:backend` | exit 0 |
| `npm --prefix context-intelligence/static/main-custom-ui run build` | exit 0 |

Manifest check:

- `diff` against `../backups/context-intelligence-pre-deployment-20261210-144946/context-intelligence/manifest.yml` reported no difference.
- `app.id` remains `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406` at `manifest.yml` line 13.
- Scopes remain `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app`.
- Events remain the five approved events. No deleted-page event is present.

## 7. Recommended corrections (not applied)

Priority order:

1. **Fix H-1 in the UI parser.** Return `ready` only when the payload confirms the new contract: valid `detection: no_gaps` and no incomplete markers that the parser can see. Add parser tests for legacy `ready`, legacy `gapsFound`, and contradictory combinations. This is a Phase A closure fix, not Phase B work.
2. **Persist same-hash content refresh, or correct the claim.** Either make `sources.save` write the refreshed record when content facts change, or amend the report and decision log to state that legacy `hasContent` persists until the hash changes. A repository test should pin the chosen behaviour.
3. **Fix the page-cap counter.** Compute unchecked pages before the ingest slice hides them, or carry the dropped count from ingest explicitly. Add an adapter-level test. Emit `truncated_pages` for this case if the vocabulary is kept.
4. **Decide the dead reason codes.** Either emit `page_forbidden`, `page_not_found` and `issue_unreadable` from real paths, or remove them from the enum, UI labels and reports. Do not carry three unproduced codes into Phase B without a note.
5. **Pin the `pagesNotFound` contract in `assessFrom`.** State whether a confirmed absent page with no visible gap can ever be `ready`. The panel path prevents it through `brokenLink`. The pure function should either encode that or document the caller obligation.
6. **Strengthen weak tests.** Replace hand-set counters with adapter-derived counters where the claim is about wiring. Stop filtering gaps by hand where the claim is about panel output. Extend A-4 to gap cases.
7. **Resolve the D6 wording for `ci:needs-spec`.** Confirm whether an empty description under that label must block `ready`. Current code checks page content only. Record the answer in the decision log.
8. **Clean dead surface.** Remove or use the dead `gapsFound` label entry, the always-false `descriptionUnavailable` adapter input, and the test-only `assess` wrapper, or mark each with a removal condition.

## 8. Conditions to authorise Phase B

Phase B may start when all of the following are true:

1. H-1 is fixed and covered by a parser regression test.
2. M-1 is fixed, or the owner accepts the stored-row limit in writing and the reports are corrected.
3. M-2 is fixed, or the owner accepts `truncated_links` as the only cap signal for Phase B with the counter claim corrected.
4. M-4 is decided: produce the three missing reason codes or remove them from the contract vocabulary.
5. At least one adapter-level Phase A integration test proves counters and panel derivation without hand-set inputs.
6. C-5 in §7 (empty description under `ci:needs-spec`) has an explicit owner answer.
7. The four local commands still pass after the fixes, and the manifest diff still shows no change.
8. Phase 0 remains a separate gate for D4, D5 and D8. Phase B authorisation does not imply Phase C approval.

## 9. Stop point

This audit recommends **PASS WITH FINDINGS**. The Phase A core contract is sound in the current backend path. The HIGH parser defect and the MEDIUM wiring defects should be closed before Phase B builds on the same counters and parser.

No correction was applied in this audit. No Phase B work was started. Awaiting explicit owner authorisation.
