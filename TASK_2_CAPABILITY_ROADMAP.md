# Task 2 — Capability Roadmap: from readiness fix to context intelligence

Design only. No implementation. Companion to
`TASK_2_EXPANDED_CONTEXT_INTELLIGENCE_PLAN.md` (vision) and
`TASK_2_READINESS_CONTRACT_DECISIONS.md` (decisions D1–D8, N1–N8).

Date: 10 December 2026. Codegeist deadline: 22 Dec 2026, 12:00 PT.
Submit target: 21 Dec (`UPDATED_IMPLEMENTATION_ROADMAP.md`).

Legend: **EXISTS** = implemented and tested locally. **PARTIAL** =
implemented with a known hole. **TYPE ONLY** = declared in types, no
producer. **PROPOSED** = designed here, not built. **DEFERRED** = approved
spec explicitly postpones it (Task 3 / later).

---

## 1. Relationship to prior roadmaps

- `IMPLEMENTATION_ROADMAP.md` (Phase 0) is superseded by
  `UPDATED_IMPLEMENTATION_ROADMAP.md`, which remains the schedule truth
  for Task 2 steps 2.1–2.8. This roadmap does not move those steps.
- `TASK_2_STEP_2_7_DESIGN.md` (sweep/reconciliation) stays **design only**
  and is **not** absorbed here. Phase G below assumes its audit-count
  shape if it is ever built; it does not schedule it.
- `TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` is Phase A of this roadmap,
  kept verbatim as the historical contract document. Where this roadmap
  extends it, it says so (§7).

## 2. Capability inventory (evidence-based)

### Context Readiness

| Capability | Status | Evidence |
|---|---|---|
| Five deterministic gap rules | EXISTS | `src/core/rules.ts` (`RULE_IDS`); 13 rule tests |
| Assessment with `ready/gapsFound/unknown` + score | PARTIAL | `assess()` in `rules.ts` — false `ready` paths proven in audit D-01/D-02/D-05 |
| Detection/evaluation split | PROPOSED (Phase A) | Readiness plan §2; decision D1 |
| R19 (bodyUnavailable ⇒ no gap **and** unknown coverage) | PARTIAL | First half in `rules.ts` (`outdatedDocumentGap` excludes non-present); second half missing — page counts as read in `forgeContext.ts` coverage |
| Requirement derived from `ci:needs-spec` label | EXISTS | `missingDocument` rule; `policy.ts` label constant |
| Requirement rows / per-project policy | PROPOSED (Phase E) | `ContextRequirement` in `DATA_MODEL.md`; removed from slice by approved spec §8; decision N4 |
| Description/acceptance-criteria sufficiency | PROPOSED (policy-gated) | Description text is ingested (`ingest.ts`) but no rule reads it; `staleDescription` is TYPE ONLY |

### Context Quality

| Capability | Status | Evidence |
|---|---|---|
| Page body presence (`bodyState`) | PARTIAL | `bodyUnavailable` exists; storage-present-but-empty text still `present` (`ingest.ts`, page ingest) |
| Useful-content signal (`hasContent`) | PROPOSED (Phase B) | Decision D7 |
| Template/boilerplate detection | NOT PROPOSED | No reliable v2 signal verified; declared limit |
| Contradiction detection | DEFERRED indefinitely | `contradictionFlag` TYPE ONLY; decision N7 |
| Broken-link detection (confirmed 404) | EXISTS | `brokenLink` rule; 403/timeout correctly silent |

### Context Graph

| Capability | Status | Evidence |
|---|---|---|
| Nodes: work item, document | EXISTS | `ContextEntity.type` in `types.ts`; `graph.ts` builders |
| Nodes: person, decision, objective, team | TYPE ONLY (data model) | In `DATA_MODEL.md`; not in code types; decision N5 keeps them out |
| Edges `documentsWorkItem`, `dependsOn`, `blocks`, `linksTo` | EXISTS | `edgeFromIssueLink` + page loop in `graph.ts` (English substring mapping — unconfirmed against instance) |
| Edge `memberOf` (Epic/parent) | TYPE ONLY | Declared in `RelationshipType`; never produced; `parent` field not requested (`forgeContext.ts` fields list) |
| Edge `ownedBy` | PARTIAL | Assignee stored as attribute; a person node edge is not produced |
| Edge `supersedes` | TYPE ONLY | Declared; no producer; no reliable signal (see plan §3C) |
| Edge `mentions` | DEFERRED (Task 3) | Approved spec §8: text scanning deferred |
| Edge validity windows (`validFrom/validTo`) | EXISTS | `applyEdgeObservation`, `closeUnobservedEdges` |
| Edge provenance / confidence / state | PROPOSED (Phase C) | Decision N1; `evidenceSourceId` exists today |

### Change Propagation

| Capability | Status | Evidence |
|---|---|---|
| Document-change walk → affected items + paths | EXISTS | `walkAffected` in `propagation.ts` (depth 2, cap 200) |
| Document gap create/resolve/reopen on change | EXISTS (`diffDocumentGaps`) | Panel-owned rules untouched by propagation (documented) |
| Deleted Jira issue closes its document gaps | EXISTS | `planImpact` deleted branch (AC9 amendment) |
| Page deletion propagation | NOT POSSIBLE (approved limit) | Event removed (needs write scope); 404-on-read ⇒ `brokenLink` only |
| Status/assignee/label change classes | PARTIAL | Signals carry type; propagation reasons only about documents + deleted issues today |
| Confirmed vs potential impact classes | PROPOSED (Phase D) | Decision N6 |
| Re-check queue (`needs_recheck`) | PROPOSED (Phase D) | Impact reports exist; the state does not |

### Human Context

| Capability | Status | Evidence |
|---|---|---|
| User profile (role, domains, detail preference) | PROPOSED (Phase F) | Decision N8 constraints |
| Workload display to owner | PROPOSED (Phase F) | Derived from readable sources only |
| Feedback (`useful` / `notRelevant` / `wrong`) | DEFERRED (Task 3) | In `DATA_MODEL.md`; write action, out of read-only slice |

### Evidence and Confidence

| Capability | Status | Evidence |
|---|---|---|
| Evidence-required invariant (no gap without evidence) | EXISTS | `makeGap` returns null on empty evidence |
| P11 per-request verification at delivery | EXISTS | `panel.ts` visible/hidden split; `impactDelivery` revalidation |
| P5 no `asApp` text stored/shown | EXISTS | `ingest.ts` actor-gated text fields; null titles/excerpts for app reads |
| Evidence classes (`confirmed/inferred/...`) | PROPOSED (Phases A/C/D) | Decision N1 |
| Coverage reasons (closed codes) | PROPOSED (Phase A) | Decision N2 |
| Audit records | EXISTS | `ci-audit` entity; 8 entity types in `policy.ts` |

### Delivery surfaces

| Capability | Status | Evidence |
|---|---|---|
| Jira issue panel | EXISTS (locally; live NOT VERIFIED) | `jira:issuePanel` module; resolver `context.ts` |
| Jira global page (recent impacts) | EXISTS (locally; live NOT VERIFIED) | `jira:globalPage` module; resolver `impact.ts` |
| Rovo agent / actions | DEFERRED (Task 3) | No `rovo:agent` in manifest; `rovoAction` exists only as an `AuditActor` value |
| LLM summaries | NOT PROPOSED as dependency | No `@forge/llm` import in `src/`; optional layer only, separate approval |

## 3. Priorities (Codegeist)

| Priority | Items |
|---|---|
| **P0** — correctness/security/false results | Phase A complete (D1, D3, D6, D7, N2, N3; R19 second half; truncation + discovery + hidden-gap blocking; no false `ready`); D4 visibility fix **after** Phase 0 payload confirmation |
| **P1** — convincing demo | Phase B content signals in panel UI; Phase C `memberOf` if field confirmed; Phase D confirmed/potential wording on global page; vertical slice §5 run live twice |
| **P2** — important, not blocking | Phase E label + issue-type policies (no admin UI); requirement states UI-lite; Phase G audit-count display |
| **P3** — later | Phase F human context; Task 3 (Rovo, feedback, `mentions`); Task 2.7 sweep; any LLM layer; contradiction detection |

Deadline logic: Phases A+B are the minimum truthful demo. C and D deepen
it only if live login happens early (roadmap critical path:
`UPDATED_IMPLEMENTATION_ROADMAP.md` §4). If login slips past 12 Dec, the
fallback there applies: fixtures + local harness, live marked missing.

## 4. Phases A–G

Effort is relative: **S** = days, **M** = most of a week, **L** = more
than a week of focused work. All estimates assume one developer plus the
existing 136-test suite kept green. "Files" names modules in today's
layout (`src/core/*` pure, `src/adapters/*` Forge-bound, resolvers,
Custom UI under `static/`).

### Phase A — Contract fix and R19 completion (P0)

- **Objective:** `ready` can no longer be produced from incomplete
  evidence; detection and evaluation report separately.
- **Problem solved:** audit D-01, D-02, D-04, D-05, D-06 (visibility
  half), D-07. CI-1 stops reading as ready-and-fine.
- **New capabilities:** `detection` field; coverage reasons (closed
  codes); typed coverage counters; `score: number | null`; `needs_attention`
  state with dual read; R19 completed; truncated/discovery-failed/
  hidden-gap states block `ready`.
- **Files/modules:** `core/types.ts`, `core/rules.ts` (`assess`),
  `core/panel.ts`, `core/ingest.ts` (coverage inputs),
  `adapters/forgeContext.ts` (counters, remote-links outcome),
  `static/.../shared/context.ts` parser, `ContextPanel.tsx` labels.
- **Dependencies:** Decisions D1–D3, D6, D7, N1–N3. D4 needs Phase 0.
- **Tests:** RC-1…RC-21 from the readiness plan (§7 there), carried into
  `TASK_2_EXPANDED_TEST_STRATEGY.md`; full suite + typecheck + both builds.
- **Acceptance:** the 10 criteria in readiness plan §11, re-stated in the
  test strategy §6. No new scopes; manifest unchanged.
- **Risks:** more `unknown` outcomes on real issues (honest, but a UX
  change — mitigate with plain-language reasons); contract consumers
  beyond the panel do not exist yet, so dual-read is cheap insurance.
- **Effort:** M.
- **Out of scope:** new rules (D5), `memberOf` (D8), policies (Phase E),
  any LLM, Task 2.7, Task 3.

### Phase B — Quality and sufficiency signals (P0/P1)

- **Objective:** distinguish "a page exists" from "a page contributes
  content"; make sufficiency a policy question, not a global claim.
- **Problem solved:** audit D-02 content half; CI-1 template page counts
  as evidence today.
- **New capabilities:** `hasContent` at ingest; `page_empty` /
  `page_body_unavailable` coverage reasons wired from ingest; empty
  pages do not satisfy `ci:needs-spec`; `description_empty` state fact
  available to policies (stored as state, never text).
- **Files/modules:** `core/ingest.ts`, `core/versioning.ts`
  (`applySourceVersion` must not treat legacy rows as with-content),
  `core/rules.ts` (missing-document satisfaction), `core/types.ts`
  (`SourceRecord.hasContent?`), panel coverage passthrough.
- **Dependencies:** Phase A coverage machinery; decision D7.
- **Tests:** empty-storage fixture, template-with-text fixture,
  body-unavailable regression (full R19), legacy-row-without-`hasContent`
  case. See test strategy §3.
- **Acceptance:** referenced empty page ⇒ `unknown` + `page_empty`,
  never `ready`; `ci:needs-spec` with only an empty page ⇒ requirement
  unmet; template-with-text behaves as content (declared limit).
- **Risks:** conversion edge cases (text extraction returns "" for
  genuinely visual content) — mitigate by treating conversion failure as
  `unavailable`, not `empty`, where distinguishable.
- **Effort:** S–M.
- **Out of scope:** semantic quality scoring, template fingerprinting,
  contradiction detection.

### Phase C — Relations and dependencies, provenanced (P1)

- **Objective:** the graph says where every relation came from and how
  sure it is; Epic membership becomes visible; closed dependencies
  become visible in the panel.
- **Problem solved:** audit D-03 (`memberOf` never produced), D-06
  (`closedDependency` permanently hidden), unconfirmed English-substring
  link mapping.
- **New capabilities:** `parent` requested under existing
  `read:jira-work`; `memberOf` edges (structural only); edge
  `provenance` + `state` + producer-derived confidence; D4 Option A
  evidence for `closedDependency`; link-type mapping confirmed against
  real instance literals ( administrator-provided payloads).
- **Files/modules:** `adapters/forgeContext.ts` (fields list),
  `core/ingest.ts` (`parentRef`, link literals), `core/graph.ts`
  (`memberOf` mapping, provenance), `core/rules.ts` (D4 evidence),
  `core/types.ts` (edge fields).
- **Dependencies:** **Phase 0 payload capture is a hard gate.** Decisions
  D4, D5, D8. If `parent` does not travel under the current scope,
  `memberOf` is dropped — no new scope without separate approval.
- **Tests:** real-payload fixtures (owner-provided, sanitised), link-type
  literal table test, `memberOf` never grounds a blocking gap,
  `closedDependency` visible in panel (reverses today's P11 test
  expectation deliberately, with D4 approval).
- **Acceptance:** every edge carries provenance + evidence + state;
  inferred edges (none in this phase) cannot ground gaps; Epic membership
  displays without implying blockage.
- **Risks:** instance link names differ by language/configuration —
  mapping must key on observed literals, with unknown types degrading to
  `linksTo`-free nothing-plus-coverage-reason, never a guess.
- **Effort:** M (mostly Phase 0 + fixtures).
- **Out of scope:** open-dependency rule unless D5 approved after Phase 0;
  person/decision nodes (N5); `mentions` (Task 3).

### Phase D — Change propagation, confirmed vs potential (P1)

- **Objective:** impact reporting that never overstates. Confirmed
  impact is a gap decision; potential impact is a labelled maybe.
- **Problem solved:** today every reached work item is presented alike;
  status/assignee/label changes have no propagation class.
- **New capabilities:** two impact classes with distinct wording;
  `needs_recheck` state per reached work item; change classes: document
  edit (exists), dependency status change, assignee change,
  `ci:needs-spec` label add/remove, issue edit clearing
  `outdatedDocument` (R18 mirror via propagation); paths keep evidence
  per hop.
- **Files/modules:** `core/propagation.ts`, `core/types.ts`
  (`ImpactReport` classes), `adapters/eventPipeline.ts`,
  `adapters/impactDelivery.ts`, global-page UI list.
- **Dependencies:** Phase A (assessment semantics), Phase C edge
  provenance (impact over inferred edges is forbidden).
- **Tests:** propagation fixtures per change class; potential-impact
  creates no gap; truncation downgrades confirmed⇒potential wording;
  deleted-issue behaviour unchanged (AC9).
- **Acceptance:** no potential-impact item is worded as affected; every
  confirmed item cites a created/resolved gap; replays stay idempotent.
- **Risks:** trigger latency (up to ~3 min) vs panel immediacy — the
  panel path already re-reads as user; propagation wording must not
  promise real-time cross-installation push (it does not exist).
- **Effort:** M.
- **Out of scope:** notifications/channels; cross-installation push;
  page-deletion events (approved limit stands).

### Phase E — Configurable policies per project and work type (P2)

- **Objective:** sufficiency requirements become data an admin declares,
  instead of one global label.
- **Problem solved:** dimension A — universities of work differ; a Story,
  a Bug and an Epic do not need the same evidence.
- **New capabilities:** requirement rows (`ci-requirement`, 9th entity
  type) with provenance = policy; policy keyed by project + issue type;
  requirement types: linked document with content, description/
  acceptance-criteria presence (state facts), current dependency check,
  owner assigned; states `satisfied | missing | stale | unknown`;
  label `ci:needs-spec` remains as the zero-config default policy.
- **Files/modules:** `core/policy.ts` (policy types/constants),
  new `core/requirements.ts`, `adapters/repositories.ts` (new row type),
  `core/rules.ts` (requirement evaluation), panel/global-page display.
- **Dependencies:** Phase B sufficiency signals; decisions N4, D6.
  Policy *content* is an owner/product decision per project — the engine
  ships the mechanism with the single existing label policy.
- **Tests:** policy fixtures (two projects, two issue types, different
  requirements); unknown-state requirements block `ready` but create no
  gap; policy change re-evaluates without code deploy (data-only).
- **Acceptance:** same issue under two policies can differ, and the UI
  says which policy decided; removing a policy returns to label default.
- **Risks:** policy sprawl and unexplainable verdicts — mitigate:
  requirement explanations cite policy id + version; policy rows are
  admin-writable only through a future approved UI (read-only until then).
- **Effort:** L.
- **Out of scope:** policy admin UI; LLM-suggested policies; automatic
  requirement inference from issue text.

### Phase F — Human context and personalised delivery (P3)

- **Objective:** presentation adapts to a person's *declared*
  preferences; nothing is inferred about people.
- **Problem solved:** dimension E — the same findings land differently
  for the author of a page vs its reviewer. No detection change.
- **New capabilities:** self-declared profile (role label, domains,
  detail level, preferred surface) stored per account per installation;
  ordering/grouping/detail of findings in panel + global page; owner-only
  workload summary ("your open items with gaps: n") computed from sources
  the owner can read.
- **Files/modules:** new profile row type (Forge storage, account-keyed),
  resolver additions, Custom UI preferences. Core rules untouched.
- **Dependencies:** decisions N8 + a privacy review; Phase E stability
  (profiles attach to policies/presentation, not rules).
- **Tests:** profile never changes gap set or scores (property test:
  same inputs, two profiles ⇒ same gaps, different order only); another
  account cannot read a profile; profile off ⇒ default presentation.
- **Acceptance:** personalisation is visible ("showing your preferences"),
  editable, removable; zero effect on detection/evaluation.
- **Risks:** privacy surface — mitigated by account-keyed storage, no
  `asApp` reads of profiles for others' delivery, retention via Phase G
  rules if 2.7 is built. Seniority inference is a hard non-goal.
- **Effort:** M–L.
- **Out of scope:** expertise inference, workload ranking of others,
  notifications, Slack/email delivery.

### Phase G — Evaluation, observability, continuous validation (P2/P3)

- **Objective:** prove the engine stays honest on real data over time.
- **Problem solved:** today all verification is fixtures + one blocked
  live path. Drift (link literals, API shapes) is invisible.
- **New capabilities:** audit-count reporting (runs, coverage-reason
  histogram, hidden-gap counts, dead letters) using the `ci-audit` shape;
  a payload-drift check comparing observed link literals/fields against
  the Phase C mapping table; periodic owner-run live script (existing
  12-step script) re-run per release; metrics stay inside Forge storage
  (counts only, no text, no new egress).
- **Files/modules:** `core/audit.ts`, resolvers (counts view),
  global-page admin section (future), live-script docs.
- **Dependencies:** Phase A coverage reasons (the histogram needs them);
  Task 2.7 sweep counts if/when 2.7 is approved — not required.
- **Tests:** count correctness on fixtures; drift detector fails loudly
  on an unknown link literal; no text ever enters a count row.
- **Acceptance:** an operator can answer "how often is detection
  incomplete, and why" from stored counts alone.
- **Risks:** metric creep into surveillance of individuals — counts are
  per-installation aggregates; no per-person reporting in this phase.
- **Effort:** S–M.
- **Out of scope:** external analytics, telemetry egress, per-user
  performance scoring.

## 5. Vertical slice (Codegeist demo)

As in the expanded plan §7: one issue, one linked page, one closed
dependency, two users with different page access, one page edit, one
dependency completion. Pass criteria:

1. Panel never shows false `ready` (incl. the CI-1 shape: empty
   description + template page + open Epic ⇒ `unknown` with reasons, or
   `needs_attention` if a policy gap is proven — never mute `ready`).
2. Every shown finding links to real evidence with timestamps.
3. The restricted user sees counts/reasons only — no id, title, URL,
   excerpt, or derived gap text from the forbidden page.
4. Page edit produces confirmed impact on the linked issue within
   trigger latency; depth-2 dependents read "may need re-checking".
5. Dependency completion surfaces the closed-dependency gap visibly.
6. Re-running the whole script twice gives identical verdicts
   (determinism), and replaying an event changes nothing (idempotency).

## 6. Phase 0 — evidence gate (before C, informs A/D4)

No code. Owner provides, manually, sanitised real payloads:

1. One issue payload showing link types + direction phrases as stored in
   the instance (language included), target status/updated fields.
2. The `parent`/Epic field shape under the current `read:jira-work`
   scope (or a statement that it is absent).
3. One template page body response and one body-missing (200, no storage)
   response, as the v2 API returns them.
4. Remote-links payload for an issue with a Confluence web link.

Outcomes feed: link mapping table (Phase C), D4/D5/D8 final wording,
`hasContent` edge cases (Phase B). Until Phase 0 lands, C-phase rules
stay unimplemented and live status stays NOT VERIFIED.

## 7. What this roadmap changes vs the readiness plan

| Readiness plan item | Here |
|---|---|
| §4 steps 0–8 | Step 0 → Phase 0 gate; steps 1–4 → Phase A; step 5 → Phase C (D4); step 6 → Phase C (`memberOf`); steps 7–8 → decisions D5/D6, no rule by default |
| RC-1…RC-21 tests | Carried into Phase A/B acceptance; expanded in test strategy |
| §10 decisions 1–8 | Resolved in decisions doc Part 1 (D1–D8) |
| (absent) | Evidence classes, graph provenance, impact classes, policies, human context, observability — Phases B–G, decisions N1–N8 |

Nothing from the readiness plan is dropped. Two items are promoted from
"future decision" to gated phases (D5 → Phase C, only with Phase 0 data;
requirements → Phase E, decision N4).
