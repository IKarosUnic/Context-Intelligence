# Task 2 — Expanded Context Intelligence Evolution Plan

Design and analysis only. **No code, tests, manifest, scopes or data are
changed by this document.** No deploy. No Task 2.7 implementation. No Task 3.

Base documents: `TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` (kept as
historical reference, see §9), `TASK_2_READINESS_AUDIT.md`,
`TASK_2_APPROVED_SPEC.md`, `DATA_MODEL.md`, `PRODUCT_SPECIFICATION.md`,
`TECHNICAL_ARCHITECTURE.md`, `UPDATED_IMPLEMENTATION_ROADMAP.md`,
`TASK_2_STEP_2_7_DESIGN.md`, and the code in `context-intelligence/src/`.

Date: 10 December 2026.

Companion deliverables in this set:

- `TASK_2_READINESS_CONTRACT_DECISIONS.md` — the eight original decisions,
  resolved with reasons, plus new decisions this plan adds.
- `TASK_2_CAPABILITY_ROADMAP.md` — what exists, what is partial, what is
  proposed; phases A–G; Codegeist priorities P0–P3; vertical slice.
- `TASK_2_EXPANDED_TEST_STRATEGY.md` — how each evolution is proven.

---

## 1. Governing principle

Context Intelligence must never claim more certainty than the evidence
supports. Every statement it makes falls in one of six classes, and the
class must be visible in the data model, not only in prose:

| Class | Meaning | Example in CI-1 terms |
|---|---|---|
| **Confirmed fact** | Read as the user in this request, with evidence id | "Page 12345 was read; its version is 4" |
| **Detected finding** | A deterministic rule fired and every evidence item was verified (P11) | `outdatedDocument` with evidence `[page, issue]` |
| **Verified relation** | A typed edge whose source payload was read this request | `dependsOn` from an `issuelink` in the issue payload |
| **Inference** | Derived from confirmed facts but not directly stated by a source | "This work item is likely affected" (a propagation step) |
| **Incomplete / unavailable** | A required read failed, was truncated, or was never discovered | Remote links failed; a referenced page is 403 |
| **Contradictory / needs human validation** | Two confirmed sources disagree, or a rule cannot decide fairly | Issue says X, linked page says Y (no rule exists today) |

The current engine has only the first three classes in practice, and it
collapses "incomplete" into silence in several paths (audit D-01 to D-08).
The evolution makes all six explicit types, so the UI can never present
"no finding" as "proven sufficient".

**Certainty rule:** the communicated level of certainty is capped by the
worst required evidence class. One unavailable required source caps the
whole assessment at `unknown`, even when a confirmed gap exists elsewhere
(the gap still shows; the assessment does not say `ready`). This is the
precedence already proposed in the readiness plan §2.3, retained here.

## 2. What exists today, stated plainly

Evidence from code, not from intent. Full inventory in the roadmap (§2).

- **Deterministic core, Forge only.** Pure modules with no HTTP or storage
  imports: ingest (`ingest.ts`, `adf.ts`, `xhtml.ts`), graph (`graph.ts`),
  five rules + `assess` (`rules.ts`), panel assembly (`panel.ts`),
  propagation (`propagation.ts`), versioning (`versioning.ts`),
  policy (`policy.ts`). Adapters are the only Forge-touching code
  (`forgeContext.ts`, `repositories.ts`, `kvsBackend.ts`, event pipeline).
- **Five rules:** `outdatedDocument`, `missingDocument`, `brokenLink`,
  `closedDependency`, `noOwner` (`rules.ts`, `RULE_IDS`). A gap with no
  evidence is never created (`makeGap` returns null).
- **Graph:** nodes are work items and documents only
  (`ContextEntity.type: "workItem" | "document"`, `types.ts`). Edges:
  `dependsOn`, `blocks`, `linksTo`, `ownedBy`, `memberOf`,
  `documentsWorkItem`, `supersedes` are declared, but only `dependsOn`,
  `blocks`, `linksTo`, `documentsWorkItem` are produced today
  (`graph.ts:50-72`). `memberOf` is declared and never produced.
  `mentions` is deferred to Task 3 by approved spec.
- **Propagation:** bounded reverse walk (depth 2, 200 nodes) from a changed
  source; confirmed impact is separated from potential impact only by the
  `truncated` flag and path evidence. Impact reports store ids and hashes
  only. Document gaps are diffed (create/resolve/reopen); other rules are
  owned by the panel path.
- **Storage:** Forge KVS per installation (two installations, Jira and
  Confluence, do not share rows). 8 entity types; 12 of 20 free. 240 KiB
  per value. No full bodies stored; excerpts capped at 500 chars.
- **Permissions:** read-only. Four scopes. All product reads in the panel
  path are `asUser()`; trigger reads are `asApp()` and store no text (P5).
  P11: a stored gap shows only if every evidence item was verified in this
  request.
- **Surfaces:** issue panel + global page (Custom UI). No Rovo agent, no
  `@forge/llm` import anywhere in `src/` (verified by search). Feedback
  entity exists in `DATA_MODEL.md` but is not implemented.
- **Tests:** 136 tests in 16 files (`node:test`, fixtures, fake Forge
  adapters). Live verification is NOT VERIFIED (login blocked).

What does **not** exist, although types suggest it: `staleDescription` and
`contradictionFlag` are declared `GapType` values with no rule
(`types.ts:98,101`); `memberOf`/`supersedes` edges are declared with no
producer; `ContextRequirement` was removed from the slice by the approved
spec amendment (requirement is derived from the `ci:needs-spec` label at
rule time). The expanded plan must not present these as implemented.

## 3. The six dimensions, evolved

### A. Context Readiness → sufficiency under policy

Today: `ready` means "no visible gap" (audit D-02). Evolution:

1. Keep the detection/evaluation split from the readiness plan.
2. Replace the single global notion of "ready" with **policy-scoped
   sufficiency**: a work item is evaluated against the requirements its
   project and work type declare. Requirements are data (from labels,
   issue type, project config in Forge storage), not hardcoded rules and
   not an LLM judgement.
3. Requirement states are exactly: `satisfied`, `missing`, `stale`,
   `unknown` — reusing the `ContextRequirement` shape from `DATA_MODEL.md`
   which the slice dropped. This is a deliberate reversal of that removal,
   justified in the decisions document (N4): once policies vary per
   project, deriving the requirement from one label is not enough.
4. No universal mandatory requirement is invented. A project with no
   declared policy gets the v1 behaviour (only the explicit
   `ci:needs-spec` label demands a document), and `ready` still requires
   complete detection.

### B. Context Quality → "present" is not "useful"

Today: a page with storage present counts as read even if the converted
text is empty (audit D-02; `ingest.ts` sets `bodyState: "present"` when
the storage value is non-null). Evolution, all deterministic:

1. `hasContent`: converted text non-empty after normalisation. No minimum
   length, no semantic score, no LLM. A template full of boilerplate text
   still counts as content — that limit is declared, not hidden.
2. Quality signals that are **facts**, not scores: `page_empty`,
   `page_body_unavailable`, `page_forbidden`, `description_empty`
   (state only, text never stored), `page_older_than_issue` (already the
   `outdatedDocument` rule), `broken_link` (already a rule).
3. Contradiction: **out of scope for deterministic v2 rules.** Two sources
   disagreeing requires semantic comparison. The plan classifies it as
   `requires_human_validation`, surfaced only when a future, separately
   approved capability can cite both evidence items. No contradiction gap
   is emitted by heuristics or an LLM in Phases A–E. (Decision N7.)
4. Staleness stays time-based and source-timestamp-based (R18/R19 keep
   their meaning; R19 gains its missing second half).

### C. Context Graph → typed, provenanced, confidence-labelled relations

Every edge gains four fields it does not fully have today:
`provenance` (where it was seen: issue payload, page body, remote links,
parent field), `evidenceSourceId` (already present), `state`
(confirmed / inferred / stale-closed), and `confidence` derived from
provenance only — never from text guesses.

| Edge | Today | Proposed | Class |
|---|---|---|---|
| `documentsWorkItem` | Produced | Unchanged | Confirmed |
| `dependsOn` / `blocks` | Produced from English substring match | Same, but mapping table confirmed against real instance payloads (Phase 0 gate) | Confirmed |
| `linksTo` | Produced | Unchanged; never impact, never a blocking gap | Confirmed (weak) |
| `memberOf` | Declared, never produced | Produced from `parent` field if Phase 0 confirms it travels under `read:jira-work`; navigational only, never blocking | Confirmed (structure) |
| `ownedBy` | Declared, produced only via assignee→entity field | Keep; owner is a fact, not a gap by itself | Confirmed |
| `supersedes` | Declared, never produced | **Not produced** until a reliable signal exists (page version chain is not supersession of one page by another). Declared-but-unused is removed from claims. | — |
| `mentions` | Deferred (Task 3) | Still deferred; text scanning for issue keys is Task 3 scope | Inferred if ever built |
| Requirement edges (`requires`) | Removed in slice | Reintroduced in Phase E as policy data, with provenance = policy source | Confirmed (policy) |

Node types stay `workItem` and `document` in Phases A–D. `person`,
`decision`, `objective` nodes from `DATA_MODEL.md` are **not** added:
there is no reliable deterministic extraction for decisions, and a person
node adds privacy surface without a deciding use case. Assignee stays an
attribute (`ownerAccountId`), which is all `noOwner` needs. (Decision N5.)

Inferred relations are never written as confirmed edges. If a future phase
derives a relation (for example `mentions`), it is stored with
`state: "inferred"` and can never ground a gap alone.

### D. Change Propagation → confirmed vs potential impact

Today: `planImpact` walks depth 2 and creates/resolves document gaps;
the walk result is "affected" with paths. Evolution:

1. **Confirmed impact:** a work item whose document gap was created or
   resolved by this change, with both evidence items verified. Only this
   class may be worded "affected".
2. **Potential impact:** every other reached work item (reached through a
   path but no gap decision, or reached past a truncation). Wording:
   "may need re-checking". Potential impact never creates a gap.
3. Change classes beyond document edits: status change of a dependency
   (already `closedDependency` at panel time; propagation adds the
   push-side signal), assignee change (reopens ownership context),
   description edit (clears `outdatedDocument` by R18 — propagation must
   mirror that), label change adding/removing `ci:needs-spec`.
   Each is a signal type; each hop keeps path + evidence.
4. Re-evaluation is explicit: an impact report lists work items in
   `needs_recheck` state until the panel path re-reads them as a user.
   Stored impact never asserts a user's assessment (existing P11 rule,
   kept).

### E. Human Context → explicit, opt-in, never inferred from seniority

No part of this exists today. It is a Phase F design, not a Phase A–E
feature. Design constraints, decided now so later phases do not violate
them:

1. A person's profile is **self-declared and editable**: role they choose,
   responsibilities they list, domains they claim, preferred detail level,
   preferred surface. Stored per installation, per account, readable only
   by that account (and never by `asApp` reads for delivery to others).
2. Workload/context-now (open items count) is computed from sources the
   user can read, shown to the user, never used to rank other people.
3. **Forbidden inferences:** no detail level derived from seniority,
   tenure, or title; no expertise assumed from past assignments; no
   personalisation applied silently. The system shows "customised for
   your declared preferences" and lets the user turn it off.
4. Personalisation affects **presentation only** (ordering, detail,
   grouping of findings). It never affects detection, gaps, scores, or
   evidence visibility.

### F. Evidence and Confidence → one model for every finding

Proposed `EvidenceClass` on gaps, edges and impact steps:

```text
confirmed            read as the user this request; evidence verified (P11)
inferred             derived from confirmed facts; cites its inputs
unavailable          a required read failed or was forbidden; code only, no id
incomplete           detection ran partially (truncated / discovery failed)
contradictory        two confirmed sources disagree (reserved; no producer in A–E)
requires_human_validation   a rule or policy cannot decide fairly
```

Rules for the model:

- A gap requires at least one `confirmed` evidence item (existing
  invariant, kept and strengthened).
- `inferred` can explain, never ground, a gap.
- `unavailable` and `incomplete` cap the assessment (see §1) but never
  create or hide a confirmed gap.
- Every finding carries: rule/policy id + version, evidence ids,
  `detectedAt`, provenance channel, and the evidence class. Explanations
  are generated from these fields by code; an optional future LLM layer
  may reword an explanation but may not add facts (existing product
  principle, kept).
- Coverage reasons are closed codes (`page_empty`, `page_forbidden`,
  `truncated_links`, …) with no source ids, titles or URLs — as proposed
  in the readiness plan §2.4. This is what makes incompleteness visible
  without leaking a forbidden source.

## 4. Readiness contract, revised (summary)

Full contract in `TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` §2–3, amended
by `TASK_2_READINESS_CONTRACT_DECISIONS.md`. The invariant core:

1. Detection (`gaps_found` / `no_gaps` / `incomplete`) is reported
   separately from evaluation (`ready` / `needs_attention` / `unknown`).
2. `ready` requires all five: complete detection; zero visible gaps;
   zero expected sources without useful content; zero truncation;
   expected evidence present under the applicable policy.
3. A verified visible gap gives `needs_attention` even if detection is
   otherwise incomplete (precedence rule 1). Incompleteness is still
   reported via coverage reasons.
4. No false `ready`: empty page, body-unavailable page, forbidden page,
   unchecked reference, truncated result, failed discovery, or hidden
   gaps each block `ready`.
5. No invented gaps: missing information is `unknown` with reasons,
   never a confirmed gap, unless a declared policy makes that evidence
   required (then the gap cites the issue + policy as evidence).
6. R19 is completed: `bodyUnavailable` ⇒ no `outdatedDocument` **and**
   degraded coverage. (Approved spec already says this; code does not.)

## 5. Phases

Detail per phase (objective, problem, capabilities, files, dependencies,
tests, acceptance, risks, effort, out of scope) is in
`TASK_2_CAPABILITY_ROADMAP.md` §4. Summary:

| Phase | Name | One-line objective |
|---|---|---|
| A | Contract fix + R19 | No false `ready`; detection/evaluation split |
| B | Quality & sufficiency | Useful-content signals; requirement states |
| C | Relations & dependencies | `memberOf`, visible `closedDependency`, confirmed link semantics |
| D | Propagation | Confirmed vs potential impact; more change classes |
| E | Per-project policies | Requirements as policy data per project / work type |
| F | Human context | Explicit, opt-in presentation personalisation |
| G | Evaluation & observability | Metrics, audit views, continuous validation on live payloads |

Phases are ordered by dependency, not by ambition. B depends on A (content
signals feed sufficiency). C depends on the Phase 0 payload capture. E
depends on B's requirement states. F depends on E being stable (profiles
attach to policies, not to rules).

## 6. Prioritisation for Codegeist (deadline 22 Dec 2026, 12:00 PT)

As of 10 Dec: 11 working days remain; submit 21 Dec
(`UPDATED_IMPLEMENTATION_ROADMAP.md` §2). Login/deploy is still blocked,
which gates all live verification.

- **P0 (security/integrity/false results):** Phase A in full; R19
  completion; content-signal blocking of `ready`; truncation and
  discovery-failure blocking; hidden-gap blocking. Nothing ships that
  can still say `ready` on incomplete evidence.
- **P1 (convincing demo):** Phase B content signals in the panel;
  Phase C `memberOf` (if Phase 0 confirms the field) and visible
  `closedDependency`; Phase D confirmed-vs-potential wording in the
  impact list. The vertical slice (§7) is the demo.
- **P2 (important, not blocking):** Phase E policy storage/UI-lite
  (labels + issue-type policies only, no admin UI); Phase G audit counts
  view; requirement states beyond the label-derived one.
- **P3 (later):** Phase F human context; contradiction detection;
  Rovo/agent surfaces (Task 3, separate approval); sweep/Task 2.7
  (separate approval, design exists); any LLM explanation layer.

Cut order if time collapses (extends the existing cut order, never cuts
P0): Phase F → contradiction (already out) → Phase E beyond labels →
`memberOf` → global-page impact list enhancements. Never cut: evidence,
P5/P11, `unknown` honesty, the panel.

## 7. Vertical slice (the demonstrable path)

One scenario, real data, Jira + Confluence, no LLM:

1. Developer opens Jira issue `PROJ-42` (labelled `ci:needs-spec`, linked
   to Confluence page `P-100`, blocked-by link to `PROJ-40`).
2. Panel shows: detection result, evaluation, and either a confirmed gap
   with evidence links (`outdatedDocument`: "P-100 v5 changed after
   PROJ-42 was last edited") or an honest `unknown` with plain-language
   reasons ("One linked page could not be read, so this check is
   incomplete") — never a bare `ready` on partial evidence.
3. A second user who cannot read `P-100` opens the same issue: no page
   id, title, URL or gap from that page; only a coverage reason code and
   a hidden count.
4. Someone edits `P-100`; within minutes the panel for `PROJ-42` shows
   the confirmed impact; the global page lists it as confirmed, and any
   depth-2 dependent as "may need re-checking".
5. `PROJ-40` completes; `PROJ-42` now shows the closed-dependency gap
   visibly, citing the link it read from `PROJ-42`'s own payload.

Every step cites real evidence; every uncertainty is labelled. That is
the product story: trustworthy context intelligence, not more features.

## 8. Technical constraints (unchanged, restated as binding)

- Forge is the integration layer. No external backend, database or paid
  model dependency. The deterministic core runs with no LLM.
- Read-only scope set stays as approved (4 scopes). `parent` is requested
  in the same Jira read under `read:jira-work`; if Phase 0 shows it does
  not travel, `memberOf` is dropped, **not** fixed with a new scope.
- Storage stays per-installation Forge KVS/CE. Entity-type budget: 8 used,
  12 free; Phase E requirement rows fit inside the existing budget
  (`ci-requirement` would be the 9th). No cross-installation reads for
  user-visible data; triggers store ids/hashes only (P5).
- No `asApp` fallback for anything a user sees. No new events. The removed
  `avi:confluence:deleted:page` event stays removed.
- Real payloads are provided manually by the owner (Phase 0). No agent
  access to the Atlassian tenant is assumed. Live claims stay
  `NOT VERIFIED` until run.
- Task 2.7 (sweep) and Task 3 (Rovo/feedback) remain separate approvals.
  This plan neither starts nor blocks them, except that Phase G assumes
  the sweep design's audit counts if 2.7 is ever built.

## 9. Relation to the original readiness plan

`TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` remains the historical record
of the contract fix. This plan **keeps** its detection/evaluation split,
precedence, coverage reasons, content rule and file-level changes for
Phase A. It **extends** it with: evidence classes (§3F), per-policy
sufficiency (Phase E), graph provenance/confidence (Phase C), confirmed
vs potential impact (Phase D), human context constraints (Phase F), and
the Phase 0 payload gate. It **replaces** two recommendations: the
`hasContent` minimum stays "non-empty text" (kept, not replaced) — see the
decisions document for the one genuine replacement, reintroducing
requirement rows in Phase E, which the original plan did not propose.
Nothing in the original plan is silently dropped; each of its §10 items
gets a resolution in `TASK_2_READINESS_CONTRACT_DECISIONS.md`.

## 10. Owner decisions required before implementation

Decisions D1–D8 (original §10, resolved with recommendations in the
decisions document) and N1–N8 (new). Implementation of any phase requires
explicit owner approval of that phase's decisions. No approval is implied
by approving this document set.
