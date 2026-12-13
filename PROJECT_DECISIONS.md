# PROJECT_DECISIONS.md — Context Intelligence

Single index. Detail remains in the `TASK_2_*` reports; this file points
to them and records status. Labels: Approved / Deferred / Pending owner.

## Approved and applied (Phase A)

Source: `TASK_2_PHASE_A_DECISION_LOG.md`.
D1 detection/evaluation split · D2 `needs_attention` + dual read ·
D3 `score: number|null` · D6 owner interpretation 11 Dec (empty
description = fact, not defect; `ci:needs-spec` needs document evidence;
empty page blocks Ready, no invented gap) · D7 minimum content =
non-empty converted text · N1 evidence classes on gaps/assessment ·
N2 closed coverage-reason codes · N3 per-type counters.
Remediation H-1/M-1/M-2/M-3/M-4/M-6/M-7 applied 11 Dec 2026.

## Deferred by design (gates)

- D4 `closedDependency` visibility — Phase 0 gate (real payload must
  confirm target status/updated on the link instance). Gap stays
  hidden-but-counted until then. Phase 0 (11 Dec 2026): still Pending
  evidence; code can never show it today (blocker never P11-verified) -
  see PHASE_0_DECISION_RESOLUTION.md (R2 options a/b).
- D5 open-dependency rule — not created; decide after Phase 0, if ever.
  Phase 0: Rejected for now (needs literal evidence + owner policy).
- D8 `parent` → `memberOf` — Phase 0 gate (field under `read:jira-work`).
  Phase 0: Pending evidence; field id is site-specific, capture required.
- N1 on edges/impact (Phases C/D) · N4 requirement rows (Phase E) ·
  N6 confirmed vs potential impact (Phase D) · N7 no contradiction
  detection in A–E (`contradictory` reserved, no producer) ·
  N8 human-context constraints recorded only (Phase F) · N5 no
  person/decision/objective nodes in A–D.
- Task 2.7 sweep: design only, no `scheduledTrigger`. Retention values
  exist in `POLICY_V1` but no sweep enforces them yet.
- Task 3 (Rovo, feedback, `mentions`): not present, TYPE ONLY where noted.

## Pending owner answers

- Phase 0 real payloads (link literals, `parent`, template page,
  no-body page) — blocks D4/D5/D8 and Phase C.
- Authorisation for Phase B (and later phase gates B–G).
- Whether a future policy requires non-empty description/useful content
  as a *gap* (Phase B/E) and with what wording. Rule version stays `v1`
  unless the owner asks for `v2`.

## Rejected / out of scope for now

- Graphiti, Cognee, external databases/queues: rejected until cost,
  complexity and proven benefit justify them (see
  `GRAPH_ENGINE_COMPARISON.md`).
- Graphify Cloud for this repo: rejected (private code, local only).
- Page-deletion event: rejected (needs `write:confluence-content`,
  outside approved read-only scopes).
