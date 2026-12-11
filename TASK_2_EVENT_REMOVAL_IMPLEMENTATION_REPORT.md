# Task 2 — Event Removal Implementation Report

Date: 10 Dec 2026
Scope: remove `avi:confluence:deleted:page`, keep the approved read-only scope
set, keep Jira issue deletion. Local work only. No deploy, no install, no
upgrade, no Task 2.7, no Task 3.

## 0. Result

The Confluence delete event is gone from the manifest, the allow-list and the
tests. Jira issue deletion still works: it resolves document gaps, keeps the
rows, marks the source deleted and writes an audit row.

The app still declares exactly four scopes and no write scope.

Local result: **136 tests, 136 pass, 0 fail, exit 0**; typecheck, backend build
and frontend build all exit 0. `forge lint` could not run: the CLI in this shell
is not logged in. That item is open, not passed.

## 1. Files changed

| File | Change |
|---|---|
| `context-intelligence/manifest.yml` | event removed; trigger comment explains why (6 lines) |
| `context-intelligence/src/core/events.ts` | allow-list, `signalTypeOf`, page `deleted` flag |
| `context-intelligence/src/events/confluence.ts` | header comment |
| `context-intelligence/src/adapters/eventPipeline.ts` | comments only: the delete branch is Jira-only |
| `context-intelligence/src/core/propagation.ts` | a deleted work item closes its open document gaps |
| `context-intelligence/test/pipeline.test.ts` | deleted-page test replaced; new rejection test |
| `context-intelligence/test/events.test.ts` | rejection of the removed event added to the existing test |
| `context-intelligence/README.md` | trigger list, limitation section, test count |
| `TASK_2_APPROVED_SPEC.md` | AC9 amended, limitation note |
| `TASK_2_TEST_PLAN.md` | P9 amended, pipeline row |
| `TASK_2_STEP_2_6_REPORT.md` | event list, test count, live checklist step 5 |
| `DATA_MODEL.md` | invariant 4 wording |
| `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` | propagation guarantee 5 |
| `TECHNICAL_ARCHITECTURE.md` | section 9.9 table row |
| `TASK_2_SECURITY_REVIEW.md` | page deletion scope note |
| `TASK_2_FORGE_LINT_INVESTIGATION.md` | not changed; it is the record of the decision |
| `TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md` | new, this file |

Rebuilt output: `context-intelligence/dist/**` (from `npm run build:backend`).

Not changed: `app.id`, module list, functions, resources, installs, scopes,
Task 2.7 design and code.

## 2. Manifest diff

```diff
@@ trigger comment block @@
   # Product events. Delivery requires the app to be installed in that product:
   # Jira events need a Jira install, page events need a Confluence install.
   # Unverified live: see TASK_2_STEP_2_6_REPORT.md.
+  #
+  # avi:confluence:deleted:page is intentionally absent. The platform requires
+  # write:confluence-content for that event, which is outside the approved
+  # read-only scope set (TASK_2_FORGE_LINT_INVESTIGATION.md). A page deletion is
+  # found on a later page read as a broken link (404), not by an event.
   trigger:
@@ ci-confluence-events @@
       events:
         - avi:confluence:created:page
         - avi:confluence:updated:page
-        - avi:confluence:deleted:page
```

Verified from the parsed file, not by eye:

| Check | Result |
|---|---|
| Scopes | exactly four: `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app` |
| Jira events | three: `created`, `updated`, `deleted` issue |
| Confluence events | two: `created`, `updated` page |
| `avi:confluence:deleted:page` | absent |
| Modules | `jira:issuePanel`, `jira:globalPage`, `function` (3), `trigger` (2) — unchanged |
| `app.id` | unchanged |

## 3. Event-handling changes

### `src/core/events.ts`

- `CONFLUENCE_EVENT_TYPES` now holds two events. The removed event is not in the
  allow-list, so `isTriggerEventType` rejects it and `parseTriggerEvent` returns
  `{ ok: false, reason: "UNSUPPORTED_EVENT" }`. This is a rejection before any
  read or write.
- `signalTypeOf` no longer maps `:deleted:page` to `deleted`; the Jira
  `:deleted:issue` mapping stays.
- The Confluence branch now sets `deleted: false` with a comment, because no
  accepted Confluence event can mark a page deleted.
- `JIRA_EVENT_TYPES` is unchanged.

### `src/core/propagation.ts` (one new branch in `planImpact`)

Without this, a deleted Jira issue would keep its document gap open: the page
still exists, so the document rule recomputed the same gap and nothing resolved.
The Confluence delete path used to resolve it because the page itself was marked
deleted. That path is now gone, so the deletion branch carries the rule:

```ts
// A deleted work item gets no new document gaps, and its open document
// gaps close. The issue rows and the audit history stay.
if (input.changed.deleted && input.changed.id === workItemId) {
  for (const gap of input.existingGaps.get(workItemId) ?? []) {
    if (gap.resolvedAt === undefined && gap.supersededById === undefined &&
        isDocumentRule(gap.ruleId)) {
      gapsToResolve.push({ workItemId, gapId: gap.id });
    }
  }
  continue;
}
```

This branch runs only for a deleted record that is itself the work item, which
is only the Jira issue case. A page deletion cannot reach it.

### `src/adapters/eventPipeline.ts`

`deletedRecord()` and the `if (event.deleted)` branch stay, unchanged in
behavior. They now carry a comment that they are Jira-only.

No `asApp` call and no write call was added. Every product call in `src/` is
still a GET.

## 4. Tests

| File | Before | After | Change |
|---|---|---|---|
| `pipeline.test.ts` | 15 | 16 | deleted-page test → deleted-issue test, plus one rejection test |
| `events.test.ts` | 10 | 10 | the removed event added to the existing unsupported-event test |
| All other suites | 110 | 110 | unchanged |
| **Total** | **135** | **136** | +1 |

The count is 136, not 135, because the replacement kept one test and the required
proof that the removed event is rejected added one more. No coverage was deleted
to protect a number.

The new deleted-issue test asserts:

- status `processed`, `gapsResolved === 1`;
- the source row is still present and `deleted === true`;
- title and excerpt are `null`;
- the gap row is kept and has `resolvedAt`;
- the impact report has `triggerTitle === null`;
- 3 audit rows and 3 signal rows remain;
- the linked page row is untouched (`deleted === false`).

The removed-event test asserts `rejected` with `UNSUPPORTED_EVENT`, an unchanged
storage row count, and no `page:12345` source row.

## 5. Validation results

| Command | Exit | Result |
|---|---|---|
| `npm test` | 0 | 136 tests, 136 pass, 0 fail, 0 skipped, 714.99 ms |
| `npm run typecheck` | 0 | no `error TS` |
| `npm run build:backend` | 0 | `tsc -p tsconfig.json` |
| `npm --prefix static/main-custom-ui run build` | 0 | built in 1.25 s |
| `forge lint --non-interactive` | 1 | `Error: Not logged in. Run forge login...` |

### Forge Lint

Not verified. The CLI in this shell is not authenticated, and I did not log in
or ask for credentials. The scope error should be gone, because the only event
that needed `write:confluence-content` is removed. That is an expectation, not a
result.

**Major version: still expected.** The earlier lint run reported
`MAJOR_VERSION_RULE` — "Change due to scope modification" — before this change.
That rule compares the local manifest with deployed version 2, so a scope
difference exists between them. Removing an event does not change a scope, so
the major-version requirement, if it is real, stays. Do not bypass it; a deploy,
when approved, must go through the major-version path and the site admin
approval on both products.

To close this item, run locally:

```bash
cd "C:/GIT HUB/code/context-intelligence"
forge login
forge lint --non-interactive          # expect exit 0, no scope error
```

Record the full output. If `read:page:confluence` is rejected, stop and report
it; do not change the scope without approval.

## 6. Documentation amendments

| Point to document | Where |
|---|---|
| 1. No deletion-event impact report for a page | `README.md` limitation list, `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` §9.5, `TECHNICAL_ARCHITECTURE.md` §9.9, `TASK_2_APPROVED_SPEC.md` AC9 note |
| 2. The stored page row is not marked deleted at once | same four places |
| 3. A 404 read can produce a broken-link finding | same four, `DATA_MODEL.md` invariant 4, `TASK_2_TEST_PLAN.md` P9 |
| 4. No id, title, URL or derived gap for an inaccessible page | AC9 note, README list, security review |
| 5. No scheduled `asApp` read is added | AC9 note, README list, cross-product §9.5 |
| 6. Deliberate MVP limitation, not real-time deletion | `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` §9.5, `TECHNICAL_ARCHITECTURE.md` §9.9 |

AC9 now reads "A deleted Jira issue closes its gaps and keeps its rows". P9 now
covers the deleted Jira issue and the rejected page delete event.

## 7. What the 404 path does and does not do

It does: the panel read turns a 404 into a `brokenLink` / `missingDocument` gap
(`src/core/rules.ts`), with no page title or excerpt.

It does not: mark the stored page row `deleted`, close stored gaps, or write a
deletion impact report. A stored `outdatedDocument` gap for that page stays open
in storage and is hidden at delivery, because its page evidence is not verified
(`src/core/panel.ts`). Do not describe this as resolution.

## 8. Remaining limitations and open items

1. `forge lint` is not verified on this machine (no login).
2. The deployed version 2 manifest and its scopes are still unknown.
3. Live delivery of the two page events and three Jira events is not verified.
4. Page deletion detection depends on a later user read; no event, no sweep.
5. The four scopes are not confirmed as granted on the live installs.
6. Event payload access from a site admin is not verified.

## 9. Deployment status

No deployment, installation or upgrade was run. No `forge deploy`, no
`forge install --upgrade`, no `forge lint --fix`. The live app still runs the
previous version until the owner approves a deploy.
