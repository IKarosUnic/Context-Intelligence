# Context Intelligence — Updated Implementation Roadmap

Supersedes `IMPLEMENTATION_ROADMAP.md` where they differ. Phase 0 and Phase 0.5
decisions are unchanged. This version accounts for two facts:

1. Task 1 is built and validated locally (tests, types, builds, manifest
   structure). Lint, deploy and install are still blocked by login.
2. Task 2 is a **vertical slice**, not an engine-by-engine build.

Submission window: Codegeist 2026 closes **22 Dec 2026, 12:00 PT**. Today is
10 Dec 2026. That leaves 11 working days. Submit on 21 Dec.

## 1. What changed from the Phase 0 roadmap

| Phase 0 plan | Now | Why |
|---|---|---|
| Phase 1 and 2 as separate phases | Merged into Task 2 as one slice, steps 2.1–2.8 | A slice proves the whole path early. Separate engines would leave nothing demonstrable until late. |
| Confluence CQL search for "documents linked from Jira" | Link discovery from remote links, issue links and ADF only. No search scope, no CQL. A 404 becomes `brokenLink`. | Less scope, fewer failure modes, better permission story. |
| Feedback capture in Phase 2 | Moved to Task 3 | Feedback is a write. The slice stays read-only. |
| `fiveMinute` sweep during the demo | `hour` sweep, measured before any change | No finding depends on speed. Five-minute costs 12× the invocations. |
| Dashboard in Phase 3 | Global page gets a minimal recent-impacts list in step 2.8 | Needed to show acceptance criterion 4 on a real surface. Full dashboard stays Task 3. |
| Rule set open-ended | Five named rules with fixed thresholds and guards | Testable, explainable, and provable without an LLM. |

Unchanged: Forge only, no external backend, no Graphiti / Cognee / ProactiveAgent,
Forge storage as source of truth, evidence on every finding, `asUser()` reads,
no writes without human approval, optional AI layer.

## 2. Schedule

| Day | Date | Work | Exit check |
|---|---|---|---|
| 0 | 10 Dec | Task 1 validation; Task 2 spec and test plan (this set) | Documents approved |
| 1 | 11 Dec | Human: login, register app, lint, deploy, install Task 1. Agent: step 2.1 storage/versioning/ADF | Task 1 live screenshots **or** Task 1 install still blocked and 2.1 done |
| 2 | 12 Dec | Step 2.2 Jira ingest + panel shows real issue | Panel shows a real issue as `unknown` |
| 3 | 13 Dec | Step 2.3 graph + step 2.4 page ingest | Linked page visible as evidence |
| 4 | 14 Dec | Step 2.5 rules + assessment + gap UI | AC3 on fixtures, then live |
| 5 | 15 Dec | Step 2.6 triggers + propagation + impact | AC4 live: page edit → affected issue |
| 6 | 16 Dec | Step 2.7 sweep + dead letters | Change found with triggers off |
| 7 | 17 Dec | Step 2.8 global page list, degraded/hidden states | AC1–AC7 checklist |
| 8 | 18 Dec | Permission adversarial tests (X1–X10) live | AC6 evidence |
| 9 | 19 Dec | Task 3 (if approved): one `rovo:agent`, read-only actions | Agent answer cites the same evidence |
| 10 | 20 Dec | Demo data seeder (real API-created data), demo rehearsal 1 | Rehearsal within 5 minutes |
| 11 | 21 Dec | Rehearsal 2, video record, submission text | **Submit** |
| — | 22 Dec | Buffer only. 12:00 PT hard stop | — |

Task 3 and the demo share days 9–11. If Task 2 slips, Task 3 is cut, not the
buffer.

## 3. Task 2 milestone definition

Task 2 is done when, on a real site:

1. A Jira issue is ingested and shown with its assessment (AC1).
2. A linked Confluence page is associated as context evidence (AC2).
3. An outdated or missing document produces a gap with evidence links (AC3).
4. A page edit produces an impact report that names the affected issue (AC4).
5. Every finding links to a real source record with a timestamp (AC5).
6. A user without page access sees no page data, only a count (AC6).
7. The package makes no LLM call, and the login-free tests pass (AC7).

Detail: `TASK_2_IMPLEMENTATION_SPEC.md`. Tests: `TASK_2_TEST_PLAN.md`.

## 4. Dependency chain

```text
Task 1 install (blocked on human login)
  -> step 2.2 panel data (needs install)
  -> 2.3 graph -> 2.4 page ingest -> 2.5 rules
  -> 2.6 triggers -> 2.7 sweep -> 2.8 global page
  -> Task 3 Rovo agent (wraps 2.5/2.6 outputs)
  -> Task 4 optional LLM layer (independent, cut first)
```

Critical path is the install on 11 Dec. If install is not possible by 12 Dec,
fall back to: build 2.1–2.5 with fixtures and a local harness, and record that
live evidence is missing. Do not fake a demo against synthetic data in
production code.

## 5. Testing strategy

Unchanged in shape, narrower in scope:

- Unit tests for every pure function: 55+ cases listed in the test plan.
- Contract tests for both resolvers and all three handlers, with fake Forge
  adapters.
- Permission adversarial cases X1–X10, run as tests and twice on the live site
  with two real users.
- Live script of 12 steps, run at least twice: once after 2.6, once before
  submission.
- `forge lint` before every deploy. No exceptions.
- No broad end-to-end suite. The slice is the end-to-end check.

## 6. Cut order

Cut in this order, stop when time is short:

1. Task 3 Rovo agent (bonus, not required by Codegeist).
2. Step 2.7 sweep (keep the code, ship without the module if it misbehaves —
   then say so in the submission).
3. Global page recent-impacts list (keep the panel; acceptance criterion 4 then
   needs the panel to show the impact).
4. `brokenLink` rule.
5. `closedDependency` rule (keep the other four).

Never cut: evidence links, permission re-check at delivery, deterministic core,
`unknown` state honesty, the install-from-link test, submission buffer.

## 7. Acceptance criteria status

| # | Criterion | Built? | Proven? |
|---|---|---|---|
| 1 | Jira issue ingested | No | No |
| 2 | Confluence page associated | No | No |
| 3 | Missing or outdated requirement found | No | No |
| 4 | Source change identifies affected issues | No | No |
| 5 | Evidence on every finding | No | No |
| 6 | No cross-permission exposure | No | No |
| 7 | Core works without an LLM | Shape only (Task 1) | Partly: determinism test |

Status after Task 2 build must be filled in from live results, not from intent.

## 8. Risks

| Risk | Impact | Response |
|---|---|---|
| No Atlassian login on 11 Dec | No live evidence, no demo | Human does login/registration first; agent builds 2.1–2.5 meanwhile |
| Confluence body scope unknown | Page text unavailable | Confirm with one live call; add the narrowest scope; record it |
| Trigger delay or loss | Demo shows nothing on cue | Rehearse with the 3-minute wait; sweep as backstop; allow 4 minutes in the script |
| Storage limits on wide graphs | Failed writes | Caps in `POLICY_V1`; sweep cursor; 240 KiB value guard |
| Scope creep (dashboard, Rovo, AI) | Slice unfinished | Cut order is fixed; slice first |
| Two-user permission demo is fiddly | AC6 unproven | Prepare users A and B on day 8, test the exact steps |
| Submission day lost to a bug | Missed deadline | Submit 21 Dec, buffer on 22 Dec |

## 9. Manual tenant setup (do early, by a human)

1. Jira Cloud site with a test project (`PROJ`), one issue `PROJ-42`. Install the app for **both** products: `forge install --product Jira` and `forge install --product Confluence`. A Jira-only install does not get Confluence data.
2. Confluence space with page `P-100`, linked to `PROJ-42` by a web link.
3. User A: can read `PROJ-42` and `P-100`, can edit the issue.
4. User B: can read `PROJ-42`, **cannot** read `P-100`.
5. Site admin: you, for install and scope grants.
6. Rovo enabled (for Task 3 only).

## 10. Approval gate

This roadmap and the two Task 2 documents are for review. No Task 2 code is
written until you approve:

1. The scope set in spec Section 3.
2. Candidate findings re-verified at delivery (spec Section 18, item 2).
3. Hourly sweep (item 3).
4. Label-only document requirement in the slice (item 4).
5. No "mark reviewed" action in the slice (item 5).

On approval, start at step 2.1. Do not start at the UI.
