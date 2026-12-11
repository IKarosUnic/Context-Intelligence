# Task 2 — Readiness Contract Decisions

Design only. No implementation. This document resolves the eight blocking
decisions from `TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` §10 with a
recommendation and reasons, and adds eight new decisions (N1–N8) raised by
the expanded plan. "Recommended" means: the plan in
`TASK_2_EXPANDED_CONTEXT_INTELLIGENCE_PLAN.md` is written as if approved.
The owner may choose otherwise; each entry states the cost of the
alternative. Nothing here authorises implementation.

Status key: **Approve** = needed before Phase A code. **Approve after
Phase 0** = needed, but the owner should decide with real payloads in hand.

---

## Part 1 — The original eight (readiness plan §10)

### D1. Separate detection from evaluation, with the stated precedence

**Recommendation: Approve.**
`Assessment` gains `detection: gaps_found | no_gaps | incomplete`;
evaluation stays `ready | needs_attention | unknown`. Precedence:
verified visible gap ⇒ `needs_attention` regardless of incompleteness;
else complete detection + expected evidence ⇒ `ready`; else `unknown`
with coverage reasons.

*Why:* it is the only structure that simultaneously prevents false
`ready` and prevents confirmed gaps from being hidden by unrelated
incompleteness. Keeping one mixed state is what produced CI-1.
*Cost of the alternative:* one state must encode two questions; every
consumer (panel today, Rovo/global page later) re-derives the wrong
meaning, as audit D-02 shows.

### D2. Rename `gapsFound` → `needs_attention`

**Recommendation: Approve, with dual read.**
Write only the new value; the UI parser accepts both. Stored rows are
overwritten per panel request, so there is no batch migration.

*Why:* `gapsFound` describes detection; `needs_attention` describes the
user-facing evaluation. With D1 the two vocabularies must not collide.
*Cost of the alternative:* keeping the internal value and changing only
the label works but leaves a permanent translation layer in every future
consumer. Acceptable if the owner prefers zero contract churn — it is
the cheapest safe fallback, and D1 does not depend on D2.

### D3. `score: number | null` (null when detection is incomplete)

**Recommendation: Approve.**
A number computed from partial detection asserts a measurement that does
not exist. `null` + coverage reasons is the honest value. When detection
is `gaps_found`, the existing severity penalty applies unchanged; `1`
only on `ready`.

*Cost of the alternative:* keep a number but document that it is
meaningless when incomplete — every consumer must remember the footnote.
The UI already renders state, not score, so breakage risk is low.

### D4. Evidence for `closedDependency`: Option A (this issue only)

**Recommendation: Approve Option A, after Phase 0.**
Evidence becomes `[issue]` — the issue payload the user just read already
contains the link, the target key, its status category and its updated
time. The explanation cites the linked key because that key travelled
inside the verified payload.

*Why:* Option B (reading the linked issue separately) adds requests, a
second permission surface, and a new failure mode, to prove a fact the
panel payload already proves. Option A makes the gap visible (today it
is permanently hidden by P11, audit D-06) with no new reads.

*Condition:* Phase 0 must confirm the instance's link payload actually
carries target status/updated fields as the fixtures assume. If it does
not, `closedDependency` stays hidden-but-counted and D4 returns to the
owner. *Cost of B:* more latency and failure modes for the same verdict.

### D5. Open-dependency rule ("this issue is blocked by an open issue")

**Recommendation: Do not create it in Phase A. Decide after Phase 0.**
If created at all: a separate rule, only for a confirmed incoming
blocking link (`dependsOn` incoming, or `blocks` inward), target not
`done`, this issue not `done`. Never for `linksTo`, `memberOf`,
priority, or kinship. Severity and wording ("still waiting on X") must
not imply the target is at fault.

*Why:* it is a product rule, not a correctness fix. The current code is
*behaving as approved* (audit: comportamiento previsto). Creating it
before seeing real link-type literals risks inventing semantics the
instance does not have — the exact failure the audit warns about.

### D6. Empty description

**Recommendation: No gap, no block — unless a declared policy requires
content.** An empty description is recorded as a state fact
(`description_empty` coverage signal available to policies), never stored
as text, never a gap on its own. Under `ci:needs-spec` (today) or a
Phase E policy requiring a description/acceptance criteria, absence
blocks `ready` and the requirement is reported missing citing
issue + policy.

*Why:* "empty field" is not universally a defect; many issue types are
legitimately terse. Making it a universal gap invents a requirement — the
same error as false `ready`, in the opposite direction.

### D7. Minimum useful content for a page

**Recommendation: Converted text non-empty after normalisation. No
length threshold, no semantic scoring, no LLM.**
A storage-present page whose converted text is empty is `page_empty`:
it blocks `ready` (when referenced) and does not satisfy a document
requirement. A template page with real text counts as content; that is a
declared limit (no reliable template signal exists in the v2 API without
live verification).

*Cost of a length threshold:* a magic number nobody can justify, which
will misfire on short-but-real pages (decision records, checklists).

### D8. Ingest `parent` as `memberOf`

**Recommendation: Approve, after Phase 0 confirms the field travels
under `read:jira-work`.**
`memberOf` is structural/navigational only: graph display and future
grouping. It never grounds a blocking gap, never counts as a dependency,
and an open Epic never blocks its members.

*Cost if the field does not travel:* drop `memberOf` entirely; do not add
a scope. The Epic-visibility gap from the audit (D-03) is then recorded
as a known limitation, not patched over.

---

## Part 2 — New decisions raised by the expanded plan

### N1. Evidence-class model on gaps, edges and impact steps

**Recommendation: Approve for Phase A (gaps + assessment), Phase C
(edges), Phase D (impact steps).**
Classes: `confirmed`, `inferred`, `unavailable`, `incomplete`,
`contradictory` (reserved), `requires_human_validation`.

*Why:* without a class field, "inferred" relations will eventually be
read as confirmed — by the UI, by Rovo, or by a future LLM summariser.
The field is cheap now (closed enum, set by the producer) and expensive
to retrofit. *Constraint:* `contradictory` has no producer in Phases A–E;
it exists so the class is never silently reused for a weaker meaning.

### N2. Coverage reasons as closed codes without source ids

**Recommendation: Approve.**
Reasons (`page_empty`, `page_forbidden`, `truncated_links`,
`discovery_remote_links_failed`, `hidden_gaps_present`,
`insufficient_evidence`, …) carry no id, title or URL. This is what
allows incompleteness to be visible under P5/P11: the user learns *that*
something could not be checked, never *what* it was.

*Cost of the alternative:* naming the unreadable source would leak
exactly what P5 forbids. There is no safe richer option.

### N3. Separate coverage counters by source type

**Recommendation: Approve.**
Replace the aggregate `sourcesRead` (which today counts the issue, 404s
and body-unavailable pages as "read", audit D-07) with typed counters:
`issueRead`, `pagesWithContent`, `pagesEmpty`, `pagesBodyUnavailable`,
`pagesNotFound`, `pagesUnreadable`, `pagesNotChecked`. The aggregate is
removed from the contract; the UI label "Sources read" is replaced by
plain-language coverage text.

### N4. Reintroduce requirement rows (Phase E reversal)

**Recommendation: Approve for Phase E only; not for Phase A.**
The approved slice removed `ci-requirement` and derives the document
requirement from the `ci:needs-spec` label at rule time. Per-project /
per-work-type policies (dimension A) cannot be expressed by one label.
Phase E reintroduces requirement rows with provenance = policy source,
states `satisfied | missing | stale | unknown`, citing issue + policy.

*Why this is not scope creep:* it is the minimum data shape for "policy
varies by project". *Guard:* until Phase E is approved, the label remains
the only policy, exactly as today. Entity budget allows it (9th of 20).

### N5. No `person` / `decision` / `objective` graph nodes in Phases A–D

**Recommendation: Approve.**
Deterministic extraction of decisions does not exist; person nodes add
privacy surface (who-knows-what) with no deciding consumer. Assignee
stays an attribute (`ownerAccountId`). Revisit only with a named use
case and a provenance rule.

### N6. Confirmed vs potential impact wording and gap creation

**Recommendation: Approve for Phase D.**
"Confirmed affected" = a gap was created/resolved for that work item by
this change. Everything else reached is "may need re-checking" and
creates no gap. Potential impact is a presentation class over the same
walk; it is not stored as a gap and never upgrades itself.

### N7. No contradiction detection in Phases A–E

**Recommendation: Approve.**
Contradiction needs semantic comparison of two texts. Deterministic
heuristics would manufacture false contradictions; an LLM would need a
separate approval, a paid/Forge-LLM decision, and evidence-citation
guards. Until then, possible contradictions are
`requires_human_validation` at most — and in practice, not surfaced.

### N8. Human-context profiles: explicit opt-in, presentation-only (Phase F)

**Recommendation: Approve the constraints now; build nothing until
Phase F is separately approved.**
Self-declared, editable, per-account; never inferred from seniority,
title or assignment history; affects ordering/detail/grouping only —
never detection, gaps, scores or visibility. Workload information is
shown to its owner only and never ranks other people.

*Why decide now:* these constraints are architectural (what may be
stored, who may read it). Deciding them after building the profile store
would be too late.

---

## Decision gate summary

| Phase | Decisions that must be approved first |
|---|---|
| Phase 0 (evidence capture, no code) | Owner provides real payloads; confirms link literals, `parent`, page-body behaviour |
| Phase A | D1, D2, D3, D6, D7, N1 (gaps/assessment), N2, N3; D4 after Phase 0 |
| Phase B | D6, D7 applied; N4 deferred to E |
| Phase C | D5 (only after Phase 0), D8 (only if field confirmed), N1 (edges) |
| Phase D | N1 (impact), N6 |
| Phase E | N4, per-policy requirement set defined by owner |
| Phase F | N8, plus a privacy review of the profile store |
| Phase G | Owner accepts metric/audit surface; depends on 2.7 if built |

No phase is authorised by this document. Each needs explicit owner
approval.
