# Task 2 — Step 2.6 Report: Triggers, Propagation and Impact Report

Date: 10 Dec 2026. Scope: code review of 2.2–2.5, the 403/404 fix, the storage
confirmation, the cross-product investigation, and step 2.6.

Status is stated with the agreed labels only. No result is promoted between them.

## 1. Status summary

| Area | Status | Evidence |
|---|---|---|
| Local unit and integration tests | **VERIFIED LOCALLY** | `npm test` → 136 tests, 136 pass, 0 fail |
| Fixture-driven event, propagation and delivery tests | **VERIFIED WITH FIXTURES** | `pipeline.test.ts`, `propagation.test.ts`, `events.test.ts`, `impactDelivery.test.ts`, `panel.test.ts` |
| Strict TypeScript (backend + UI) | **VERIFIED LOCALLY** | `npm run typecheck` exit 0 |
| Backend build | **VERIFIED LOCALLY** | `npm run build:backend` exit 0 |
| Frontend build | **VERIFIED LOCALLY** | `panel.html`, `global.html`, 4 assets |
| Manifest structure | **VERIFIED LOCALLY** | parsed with `yaml`: 3 functions, 2 triggers, 5 events (3 Jira + 2 Confluence), 4 scopes |
| Read-only static check | **VERIFIED LOCALLY** | no `method:` option in `src/`; all 8 product calls are GET |
| `forge lint` | **BLOCKED** | "Not logged in" (no CLI login in this session) |
| Deploy / install in Jira | **NOT VERIFIED** | blocked by login; `app.id` unconfirmed |
| Deploy / install in Confluence | **NOT VERIFIED** | same |
| Live Jira issue event delivery | **NOT VERIFIED** | no site |
| Live Confluence page event delivery | **NOT VERIFIED** | no site; needs a Confluence install |
| Live KVS: atomic `FAIL_IF_EXISTS`, cursors | **NOT VERIFIED** | adapter tested against a fake client |
| Live page body read with `read:page:confluence` | **NOT VERIFIED** | no lint, no call |
| Live permission enforcement (two users) | **NOT VERIFIED** | fixtures only |
| Cross-product storage behaviour | **NOT VERIFIED** | documented in `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`; not observed |

## 2. Code review result

`TASK_2_CODE_REVIEW.md`. Two CRITICAL and ten HIGH findings. The CRITICAL and HIGH
items are fixed in code and covered by tests, except H3 (the `app.id` in the
manifest was already a real ARI id, which only the owner can confirm).

The most serious finding is C1: a page that returned 403 was reported as a broken
link, with its page id and URL. That was both a disclosure and a false claim.
A forbidden page now produces nothing at all.

## 3. 403 vs 404 policy, as implemented

| Situation | Upstream | Outcome | HTTP equivalent | User sees | Evidence |
|---|---|---|---|---|---|
| Issue readable | 200 | `ok` | 200 | the panel | yes |
| Page readable | 200 | `ok` | 200 | title, version, excerpt | yes |
| Page forbidden | 403/401 | `forbidden` | 403 | "A linked page is not available to you." No id, no title, no URL | no |
| Page missing | 404/410 | `notFound` | 404 | broken-link gap: page id only, issue cited as evidence | yes, issue only |
| Any other non-2xx, timeout | 5xx/0 | `unavailable` | 503 | "Confluence did not answer." | no |
| Issue forbidden | 403 | `forbidden` | 403 | "You do not have permission to view this issue." | none |
| Issue missing | 404 | `notFound` | 404 | "This issue was not found." | none |
| No tenant in context | — | own code `NO_CONTEXT` | 503 | "No cloud identifier…" | none |
| Storage failure | — | own code `STORAGE_UNAVAILABLE` | 200 | result shown, "not stored" note | yes, this request only |

Rules: an upstream 404 is never changed into 403, and the reverse is also true.
Our own codes are separate from upstream outcomes. Only a successful read can be
evidence, and an unverified evidence item is suppressed, never softened.

## 4. What was built

### A. Event ingestion (`src/core/events.ts`, `src/adapters/eventPipeline.ts`)

- Events: `avi:jira:{created,updated,deleted}:issue` and
  `avi:confluence:{created,updated}:page`. `avi:confluence:deleted:page` was
  removed on 10 Dec 2026: it needs `write:confluence-content`, outside the
  approved read-only set (`TASK_2_FORGE_LINT_INVESTIGATION.md`). A deleted page is
  reported on a later read as a broken link, not by an event.
- Payload checks, in order: size (1 MiB), record shape, event allow-list, source
  id pattern (`PROJ-42` / digits), installation id present and matching the
  function context.
- The payload is used for an id only. The source is re-read as the app, and the
  read supplies the content hash.
- Duplicate: idempotency key `{product}:{sourceId}:{contentHash}:{eventType}`,
  stored once by atomic insert. A replay is a no-op.
- Delayed event: the app compares current state, not the payload, so a stale copy
  of an unchanged source is a duplicate.

### B. Revalidation (`src/adapters/forgeContext.ts`, `impactDelivery.ts`)

- The panel re-reads everything as the requesting user on every open.
- Impact delivery re-reads the changed source and every affected work item as the
  user; unreadable items are removed and counted.
- No `asApp` fallback exists for user-visible data.

### C. Propagation (`src/core/propagation.ts`)

- Start at the changed source. A document follows `documentsWorkItem` to its work
  item. A work item follows incoming `dependsOn` edges to its dependents, and
  outgoing `blocks` edges to the work it blocks. Depth 2, node cap 200. A plain
  `linksTo` or a forward `dependsOn` is not impact.
- For each affected work item, `outdatedDocument` is recomputed from stored
  records and compared with the stored gaps: new gaps are written, gaps that no
  longer hold are resolved, unchanged gaps are left alone.
- A gap is resolved only when this run actually saw the document. A document that
  was not read is a coverage gap, not evidence of a fix.
- Gap ids stay deterministic, so a rebroadcast of the same state writes nothing.

### D. Impact report (`src/types.ts`, `propagation.ts`, `impactDelivery.ts`)

Fields: changed source, previous and current hash, affected work items,
relationship path per item, gaps created and resolved, suppressed evidence count,
`computedAt`, `lastCheckedAt`, `status`, `truncated`, `ruleVersion`.
Nothing in it states that Jira was changed. No write to Jira or Confluence exists.

### E. Reliability

- Bounded: payload size, 50 affected items, 50 paths, 10 delivery rechecks, 25
  sweep batch, 3 attempts before dead-letter.
- Partial failure: any thrown error is caught, the signal is saved with a code
  (`READ_FORBIDDEN`, `READ_NOT_FOUND`, `READ_UNAVAILABLE`, `STORAGE_UNAVAILABLE`,
  `INTERNAL`), and no impact is written.
- Concurrency: signals and reports use atomic insert. Tested with two concurrent
  deliveries of one event.
- Observability: audit row per processed event with ids only. No content in logs.
- The panel shows `lastCheckedAt` from the stored assessment.

### Files added or changed

| File | Change |
|---|---|
| `src/core/authz.ts` | new: outcome classification, denials, disclosure policy |
| `src/core/events.ts` | new: event validation, idempotency key, signal id |
| `src/core/propagation.ts` | new: affected walk, gap diff, impact plan |
| `src/adapters/eventPipeline.ts` | new: trigger pipeline |
| `src/adapters/impactDelivery.ts` | new: permission-aware report delivery |
| `src/adapters/forgeTrigger.ts` | new: the only `asApp` caller |
| `src/events/jira.ts`, `src/events/confluence.ts` | new: handlers |
| `src/resolvers/impact.ts` | new: `getImpactReport` |
| `src/core/types.ts` | `PageAccess`, `textOwnerAccountId`, signal/report fields |
| `src/core/ingest.ts` | owner id, site URL helper, missing/linked page record |
| `src/core/rules.ts` | typed page access; 404-only broken link; shared document gap |
| `src/core/panel.ts` | `lastCheckedAt`, suppressed count, `errorCode`, `httpStatus` |
| `src/adapters/store.ts` | truncation flag, atomic `putIfAbsent` |
| `src/adapters/kvsBackend.ts` | cursor paging, `FAIL_IF_EXISTS` |
| `src/adapters/repositories.ts` | edge scan, signals get/save, impacts `saveOnce` |
| `src/adapters/forgeContext.ts` | 403/404 policy, assessment saved |
| `manifest.yml` | 2 trigger modules, 2 functions, write scope removed |
| `static/.../context.ts`, `ContextPanel.tsx` | new fields, last-checked line |
| `test/*` | 5 new files, existing suites updated |

## 5. Tests

136 tests, 136 pass.

| File | Tests | Covers |
|---|---|---|
| `status.test.ts` | 7 | Task 1 contract |
| `sha256.test.ts` | 3 | hash vectors |
| `versioning.test.ts` | 8 | content versioning, P5 text rule |
| `adf.test.ts` | 7 | ADF text and page links |
| `ingest.test.ts` | 9 | issue/page normalisation, P5 |
| `graph.test.ts` | 8 | nodes, edges, windows, bounded walk |
| `rules.test.ts` | 13 | rules, forbidden page, 404-only broken link |
| `authz.test.ts` | 6 | 403/404/5xx mapping, no id in messages |
| `events.test.ts` | 10 | event validation, tenant mismatch, idempotency |
| `propagation.test.ts` | 10 | affected walk, gap diff, deterministic plan |
| `pipeline.test.ts` | 16 | Jira/page events, duplicate, delayed, concurrent, dead-letter, issue delete, rejected page delete, dependents, partial failure |
| `impactDelivery.test.ts` | 7 | per-user revalidation, suppression, bound, no stored text |
| `panel.test.ts` | 11 | P11, P5, 403, 404, revocation, suppression |
| `repositories.test.ts` | 6 | versioned writes, edge history, gap lifecycle, tenant |
| `store.test.ts` | 11 | limits, tenant, audit, failure |
| `kvsBackend.test.ts` | 4 | call shape, prefix query, paging flag |

Freshness is NOT a test result: the live checklist in section 8 is still open.

## 6. Changes to earlier results

- `TASK_2_STEPS_2_2_TO_2_5_REPORT.md` claim "403 is not a broken link" was false.
  Corrected there and fixed here (C1).
- Test count moved from 81 to 135 at step 2.6, then to 136 after the approved Confluence delete-event removal (pipeline test replaced plus one rejection test).
- The manifest gained triggers and a real `app.id`, and lost one unapproved write
  scope.
- `degradedResponse` now takes a code and an HTTP equivalent.

## 7. Deviations and open points

| # | Point | Why | Effect |
|---|---|---|---|
| D8 | A Jira-side trigger cannot see Confluence install storage | document it; the panel re-derives at read time | Correctness holds; no cross-product push |
| D9 | Trigger reads use `asApp`, so stored text is null | P5 is absolute | Gaps from a trigger carry no page title until a user opens the panel |
| D10 | Impact report for a Confluence-side event lives in the Confluence install | storage partitioning | Reachable only from a Confluence surface; none exists yet |
| D11 | `pending` signals are not retried yet | sweep is step 2.7 | Dead-letter cap is enforced, retry is not |
| D12 | Gap reopen overwrites its resolved row | deterministic ids | One history row, plus audit |
| D13 | `getImpactReport` was not wired into the panel UI | 2.8 owns the impact list | Resolver exists and is tested; no UI claim |

## 8. Live checklist (all open)

1. Confirm `app.id`. Then `forge login`, `forge lint --non-interactive`; record any
   error verbatim, especially for `read:page:confluence` and the Confluence
   trigger events.
2. `forge deploy`. Install in Jira **and** in Confluence on one site.
3. Edit a linked page. Expect a signal row and an impact row in the Confluence
   install, and the panel gap on the next open in Jira. If the page event does not
   arrive, record the manifest and the install state; do not work around it.
4. Edit the issue. Expect the gap to clear on the next open.
5. Delete the page. There is no delete event, so expect no deletion impact row
   and no change to the stored page row. Open the issue panel: expect a
   `brokenLink` gap and no page title, excerpt or URL. Expect the panel to hide
   the old gap rather than show stale page evidence.
6. User A and user B: B must see no page title, id, URL, version or excerpt, and
   no work item that B cannot read.
7. Confirm `req.context.cloudId` and the trigger `context` shape. Record both
   verbatim.
8. Confirm KVS: `FAIL_IF_EXISTS` really blocks a second write, and `nextCursor`
   pages past 100 rows. Record the observed shapes.
9. Replay one event. Expect `duplicate`, no new rows.
10. Uninstall and reinstall. Confirm no stale rows are shown.

## 9. Next step

Step 2.7 (hourly sweep, retention, signal retry) is not started. Step 2.8 (global
impact list) is not started. Task 3 stays closed. Approval is needed before 2.7.
