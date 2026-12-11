# Task 2 Code Review — Steps 2.2 to 2.5, and the changes made for 2.6

Date: 10 Dec 2026. Reviewer: the agent. Scope reviewed: everything under
`context-intelligence/` as it stood before step 2.6, plus the report
`TASK_2_STEPS_2_2_TO_2_5_REPORT.md`.

Method: every file listed in section 2 was read in full. The report was compared
with the code, not trusted. Each finding below names the file that proves it.
Fixes for CRITICAL and HIGH findings are in this task; MEDIUM and LOW items are
either fixed or explicitly carried.

## 1. Report versus code

| Report claim | Code | Result |
|---|---|---|
| 81 tests pass | Now 135 at review time, then 136 after the approved event removal; the 81 were real at the time | Matches, count changed by this task |
| Every product read is `asUser()` in the panel path | `forgeContext.ts` uses `api.asUser()` only | Matches |
| A missing body becomes `bodyUnavailable` | `ingest.ts` | Matches |
| No app-identity text is stored | `ingest.ts` sets `title`/`excerpt` only for `actor: "user"` | Matches |
| Gap ids are deterministic | `rules.ts` `gapId()` | Matches |
| P11 suppresses unverified evidence | `panel.ts` | Matches |
| "403 is not a broken link" (Section 2, step 2.4) | **False.** A 403 page produced a `brokenLink` gap with its id and URL | Fixed, C1 |
| "Last checked" is shown | **False.** `assessments.save` was never called, and the response had no previous check time | Fixed, H4 |
| Manifest has the approved four scopes | **False at review time.** A fifth scope, `write:confluence-content`, was present | Fixed, H2 |
| Manifest `app.id` is a placeholder | **False at review time.** A real ARI id was in the file | Reported, H3 |
| KVS listing is complete | **False.** A query stopped at 100 rows and said nothing | Fixed, H8 |

No claim in the report is treated as evidence of live behaviour. All live rows
stay NOT VERIFIED.

## 2. Files inspected

Manifest and build: `manifest.yml`, `package.json`, `tsconfig.json`.
Core: `types.ts`, `policy.ts`, `hooks.ts`, `versioning.ts`, `ingest.ts`, `graph.ts`,
`rules.ts`, `panel.ts`, `audit.ts`, `text.ts`, `adf.ts`, `xhtml.ts`, `sha256.ts`.
Adapters: `store.ts`, `kvsBackend.ts`, `repositories.ts`, `forgeContext.ts`.
Resolvers: `health.ts`, `context.ts`, `index.ts`. Entry: `index.ts`.
UI: `context.ts`, `ContextPanel.tsx`, `App.tsx` (panel and global), `health.ts`.
Tests: all files under `test/`, including `support/fakeStorage.ts` and the five
fixtures.

## 3. Findings

Severity is about security, permission or correctness impact on this slice.

### CRITICAL

**C1. A forbidden page was published as a broken link, with its id and URL.**
`forgeContext.ts` skipped every non-OK page read, then `rules.ts` treated any
unread page ref as `brokenLink` and wrote the page id and URL into the
explanation. A user with no page access therefore saw that the page exists, its
id, and its link. It also turned a permission denial into a content claim.
Fix: `types.ts` adds `PageAccess` (`readable | notFound | forbidden |
unavailable`). `forgeContext.ts` classifies every read with `classifyStatus`
from `authz.ts`. `rules.ts` produces `brokenLink` only for `notFound`, cites the
issue alone, and adds no URL. A forbidden page produces no gap and no record.
Tests: `authz.test.ts`, `rules.test.ts` (R8, R9), `panel.test.ts` (forbidden page
leaves no id).

**C2. Propagation did not exist, and its dedupe would have raced.**
Steps 2.2–2.5 had no triggers, no signal, no propagation and no impact report.
The only dedupe primitive was `putIfAbsent`, implemented as get-then-put, which
two concurrent invocations can both win.
Fix: triggers, `events.ts`, `propagation.ts`, `eventPipeline.ts`,
`impactDelivery.ts` and a resolver were added. Dedupe now uses the documented
`kvs.set(..., { keyPolicy: "FAIL_IF_EXISTS" })` through
`StorageBackend.putIfAbsent`. Impact rows use `saveOnce`. Tests:
`pipeline.test.ts` (duplicate, delayed, concurrent), `events.test.ts`.

### HIGH

**H1. Upstream 403 and 404 were collapsed into one message.**
`loadIssueContext` returned "This issue is not readable for you." for both, and a
network error for everything else. Our own refusals (no cloudId, bad key) were
indistinguishable from Atlassian's.
Fix: `authz.ts` keeps the upstream outcome and gives each one a code and an HTTP
equivalent (403, 404, 503). The panel response gains `errorCode` and
`httpStatus`. A 404 is never reported as 403 and the reverse is also true.

**H2. An unapproved write scope was in the manifest.**
`permissions.scopes` contained `write:confluence-content`. The approved set is
four read/storage scopes, and this app must be read-only (AC12).
Fix: the scope is removed. `manifest.yml` now has exactly the four approved
scopes. Reported here because a write scope on a read-only app is a review
blocker, not a typo.

**H3. `app.id` was no longer a placeholder, and nothing recorded it.**
The file held `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406`.
This session did not create it, and no deploy or lint was run. It may belong to
another app.
Fix: none in code. The manifest comment now states that the id is unconfirmed.
Live check: confirm the id, or replace it.

**H4. The assessment was never stored, so "last checked" could not exist.**
`forgeContext.ts` wrote sources, entities, edges, gaps and audit rows, but not
`ci-assessment`. The UI showed only the current request time.
Fix: the assessment is saved after the response is built, and the panel response
carries `lastCheckedAt` from the stored assessment. `ContextPanel.tsx` shows it
when it differs from the current check.

**H5. Page-to-issue links were never created by a trigger, so nothing could propagate.**
`buildGraph` makes `documentsWorkItem` edges from page records. The trigger path
passed `pages: []`, so a Jira event created no document edge and a later page
event had nothing to walk.
Fix: `eventPipeline.ts` builds placeholder page nodes from the issue's page
references (`linkedPageRecord`). The edge records the relationship the issue
states; it does not claim the body was read.

**H6. Impact rows could be written twice under concurrency.**
The pipeline read the report, then wrote it. Two invocations could both see
`null`.
Fix: `impacts.saveOnce` uses atomic insert-if-absent. Test:
`pipeline.test.ts` (two concurrent deliveries, one report).

**H7. Impact delivery could name a work item the user cannot read.**
A stored report lists issue keys from an app read. Returning it unchanged would
disclose work items outside the user's permission, and would deliver stored text
if any existed.
Fix: `impactDelivery.ts` re-reads the changed source and every affected work item
as the requesting user. Unreadable items are removed and counted; the changed
source id becomes `null` when the user cannot read it. No stored title or excerpt
is ever returned. Tests: `impactDelivery.test.ts`.

**H8. Listing stopped at 100 rows and reported a complete list.**
`kvsBackend.list` issued one query. The documented maximum is 100 per call with a
`nextCursor`, so a wide graph would be silently cut.
Fix: the adapter follows `nextCursor`, bounded by `maxListPages`, and the port
returns `{ rows, truncated }`. `store.listWithMeta` propagates the flag, and the
impact report records `truncated`. Tests: `kvsBackend.test.ts`.

**H9. A 404 placeholder counted as a successful read.**
`brokenLinkGaps` built its `fetched` set from every entry in `pages`, including
the placeholder it had just created, so the rule could never fire.
Fix: `fetched` counts only `access: "readable"`. Test: `rules.test.ts` R8.

**H10. Storage isolation across products was assumed, and it is false.**
The design read stored state as if one install covered Jira and Confluence.
Atlassian documents the opposite. See
`TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`.
Fix: architecture decision recorded; no code can bridge it in this task; the
panel path is already correct because it re-reads as the user.

### MEDIUM

**M1. Text was stored without an owner.** A source row could hold user A's title
and excerpt, and nothing said whose. Fixed partially: `textOwnerAccountId` is
stored, and delivery never uses stored text. Residual: the text still exists in
the row. See M5.
**M2. Non-atomic fallback.** If a backend has no `putIfAbsent`, the store falls
back to get-then-put. The Forge adapter always provides the atomic path.
**M3. Reopening a gap overwrites its resolved row.** Gap ids are deterministic,
so a gap that returns writes over the same row and clears `resolvedAt`. History
is one row plus audit, not two rows. Documented; acceptable for the MVP.
**M4. Dead-letter rows are written but not retried yet.** `pending` and
`failedDeadLetter` signals wait for the sweep in step 2.7.
**M5. `hiddenGapCount` reveals that hidden findings exist.** The approved AC6
design asks for a count. It reveals a number, not a title, id or relationship.
Carried, with the decision recorded.
**M6. Confluence trigger delivery and the page-body scope are unverified.**

### LOW

**L1. `noOwner` can be noisy** on issues that are intentionally unassigned.
**L2. `closedDependency` stays hidden** until dependent issues are ingested
(report deviation D5).
**L3. Audit ids use `crypto.randomUUID`.** Collision is negligible; a duplicate
id throws by design.
**L4. Dead local `void forbidden;`** in `forgeContext.ts`. It documents why the
counter exists; harmless.

## 4. Area-by-area answers

- **Authentication/authorization.** Resolver calls run as the user. No app-level
  read in the panel path. `getImpactReport` re-verifies every id as the user.
- **403/404.** Fixed by C1/H1. Upstream outcomes are classified once, in
  `authz.ts`. Our codes (`NO_CONTEXT`, `INVALID_INPUT`, `STORAGE_UNAVAILABLE`,
  `INTERNAL`) are separate.
- **Tenant isolation.** `createEntityStore` binds `cloudId`; a row from another
  installation is invisible, and a write with a different `cloudId` throws. The
  trigger rejects events whose installation does not match the function context.
- **Permission enforcement.** Jira: the `asUser` read is the check. Confluence:
  the `asUser` page read is the check; `authorize().canRead` remains optional and
  is not used.
- **Evidence provenance.** Gaps cite ids; delivery needs this request's proof;
  suppressed counts are explicit.
- **Storage consistency and versioning.** Same hash means no write; edges keep
  windows; gaps are resolved, not deleted; reports are written once.
- **Race conditions and idempotency.** Atomic insert for signals and reports;
  content-hash keys; a delayed event re-reads current state and becomes a
  duplicate.
- **Trigger security.** Payload size cap, event allow-list, id pattern, tenant
  match, no text from the payload, coded failures only.
- **Retention and deletion.** TTL is documented but not applied; the sweep is
  2.7. A deleted source keeps its row and is marked deleted.
- **Error handling and leakage.** No message contains a title, id, URL or body.
  Logs carry ids only.
- **Test coverage and false-positive risks.** 135 local tests at review time (136 now). False positives
  remain possible for `outdatedDocument` (a page edit that only fixes a typo) and
  `closedDependency`. Both are advisory, and both need human review.

## 5. Gate

CRITICAL and HIGH findings are fixed in code and covered by tests. H3 is a
configuration fact that only the owner can confirm. No live claim is made.
