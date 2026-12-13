# PHASE_0_IMPLEMENTATION_REQUIREMENTS.md

Requirements that the *evidence* (code now, live capture next) imposes on the
next implementation block. **Nothing here is implemented in Phase 0.** Each
item names its evidence trigger so the next block is driven by facts.

## R1 — Link literal contract (blocks D4/D5) — trigger: capture link examples
Replace substring mapping in `edgeFromIssueLink`/`closedDependencyGaps` with
an exact literal table from this site: `{name, inward, outward}` triples for
Blocks/Depends/Relates (+ Duplicate/Clones mapping decision). Unknown
literals → `linksTo` or dropped, logged as coverage reason candidate.
Acceptance: fixture tests per literal, both directions; `relates to` never
produces `dependsOn`/`blocks`.

## R2 — Closed-dependency visibility (D4) — trigger: embedded-fields shape
If capture shows embedded `statusCategory`+`updated` reliably: keep rule,
but make panel visibility honest — either (a) optional asUser re-read of
the blocker only when a candidate fires (bounded, cached per request), then
P11 may pass; or (b) keep hidden-but-counted and set evidenceClass≠confirmed.
If embeds lack status/updated: rule must require the separate read (a) or
be retired. Acceptance: panel test shows gap only with verified blocker read.

## R3 — Parent/Epic (D8) — trigger: site field ids from capture
Add requested fields (`parent`, site Epic-Link `customfield_*` id) to panel +
trigger reads; ingest → `memberOf` edges only from those fields; expose in
graph with provenance. Never infer from issuetype text. Acceptance: subtask
and Epic-child fixtures (real-anonymised) produce exactly one `memberOf`.

## R4 — Confluence `status` + `subtype` — trigger: capture page objects
Read `status` (current/archived/trashed/deleted/draft) and `subtype` at
ingest; map trashed/deleted → notFound-class outcome or explicit coverage;
template subtype → coverage reason (no gap invented) until policy decides.
Acceptance: fixtures per status; deleted page via link → brokenLink only on
confirmed absence.

## R5 — 403-vs-404 honesty — trigger: capture statuses
If restricted pages return 404 here: stop naming page ids in brokenLink for
pages never readable (needs a "seen readable before" or owner-session fact);
adjust `classifyStatus` use, not the classifier's purity. Acceptance: test
with captured status semantics both ways.

## R6 — Event completeness (optional, needs approval) — trigger: live delivery proof
Consider subscribing `avi:jira:created/deleted:issuelink` (same scope) so
link changes propagate without waiting for issue updates. Manifest change =
Antigravity/owner approval; not a Phase 0 action. Confluence delete event
stays rejected (write scope).

## R7 — Requested-fields hygiene
Panel/trigger field lists must stay identical in intent; add new fields in
both paths together, with ingest null-safety (absent field = unknown, never
empty). `descriptionUnavailable` should be derived from actual absence, not
hard-coded false, once capture shows whether absent-vs-empty is observable.

## R8 — Fixture & evidence discipline
Real-anonymised fixtures (procedure in `PHASE_0_TEST_FIXTURES.md`) replace
synthetic ones case by case; synthetic fixtures that contradict capture are
deleted or relabelled. Every new rule ships with the capture file it rests on.

## Sequencing for the next block (single integrated block, per brief)

1. Owner capture run (script provided) → review/redact → fixtures.
2. R1+R2 (link contract + D4 decision) — smallest, highest risk reduction.
3. R3 (D8) and R4/R5 (Confluence honesty) in parallel-safe files.
4. Re-run full local validation (182+ tests, typecheck, builds), then
   Antigravity integration review. Phase B rules remain gated separately.
