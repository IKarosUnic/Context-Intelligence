# Final Pre-Deployment Audit — Event Removal

Date: 10 Dec 2026.
Scope: read-only audit of the approved removal of `avi:confluence:deleted:page`.
Status labels: VERIFIED LOCALLY, VERIFIED WITH FIXTURES, BLOCKED, NOT VERIFIED.

## 0. Result

Local code state matches the approved change. No blocker was found in the
event-removal code itself.

Two items stay open:

1. The Git diff cannot be checked. This folder is not a Git repository.
2. `forge lint` was not run in this audit. It needs a logged-in Forge CLI.

These items block a full pre-deployment claim. They do not show a code defect.

| Area | Result |
|---|---|
| Manifest scopes and events | VERIFIED LOCALLY |
| Confluence delete-event rejection | VERIFIED WITH FIXTURES |
| Jira deleted-issue handling | VERIFIED WITH FIXTURES |
| Deleted-issue gap rule in `propagation.ts` | VERIFIED LOCALLY |
| Local test suite | VERIFIED LOCALLY: 136 pass, 0 fail |
| Git diff against the previous implementation | BLOCKED: no Git repository |
| `forge lint` | BLOCKED: not run; login needed |
| Live delivery, grants and permissions | NOT VERIFIED |

## 1. Files changed and diff summary

### Limit

Item 1 of the audit request cannot be done as written. `git status` in this
folder and in `context-intelligence/` returns `fatal: not a git repository`.
There is no baseline commit and no Git diff.

The list below is from `TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md`
sections 1 and 2. I checked each item against the current file content.
This proves that the current state matches the report. It does not prove,
by itself, that no other file changed before the report was written.

### Changed files, per the implementation report

| File | Change |
|---|---|
| `context-intelligence/manifest.yml` | Deleted-page event removed. A comment gives the reason. |
| `context-intelligence/src/core/events.ts` | Allow-list reduced to two page events. Jira-only `deleted` signal. Page `deleted: false`. |
| `context-intelligence/src/core/propagation.ts` | One new branch: a deleted work item closes its open document gaps. |
| `context-intelligence/src/events/confluence.ts` | Header comment only. |
| `context-intelligence/src/adapters/eventPipeline.ts` | Comments only. The delete branch is Jira-only. Behaviour unchanged. |
| `context-intelligence/test/pipeline.test.ts` | Deleted-page test replaced by a deleted-issue test. One rejection test added. 15 to 16 tests. |
| `context-intelligence/test/events.test.ts` | Removed event added to the unsupported-event test. 10 tests unchanged. |
| `context-intelligence/README.md` | Trigger list, limitation section, test count 136. |
| `TASK_2_APPROVED_SPEC.md` | AC9 amended. Limitation note added. |
| `TASK_2_TEST_PLAN.md` | P9 amended. Pipeline row updated. |
| `TASK_2_STEP_2_6_REPORT.md` | Event list, live step 5. Test count not fully updated. See section 7. |
| `DATA_MODEL.md` | Invariant 4 reworded. |
| `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` | Section 9.5, guarantee 5. |
| `TECHNICAL_ARCHITECTURE.md` | Section 9.9 table row. |
| `TASK_2_SECURITY_REVIEW.md` | Page-deletion scope note. |

New file: `TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md`.
Rebuilt output: `context-intelligence/dist/**`.
Not changed, per the report and confirmed below: `app.id`, modules, functions,
resources, scopes, Task 2.7 design.

### Diff summary

Only the approved removals and the one propagation branch are in the code:

1. The manifest no longer lists `avi:confluence:deleted:page`.
2. The allow-list in `src/core/events.ts` no longer accepts that event.
3. `planImpact` in `src/core/propagation.ts` closes document gaps for a
   deleted work item.
4. Tests and documents describe the new limit.

No scope, function, module or resource change is present in the current files.

## 2. Manifest check

VERIFIED LOCALLY, from `context-intelligence/manifest.yml`:

| Check | Result |
|---|---|
| Scopes | Exactly four: `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app` |
| Jira issue events | Exactly three: `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:deleted:issue` |
| Confluence page events | Exactly two: `avi:confluence:created:page`, `avi:confluence:updated:page` |
| `avi:confluence:deleted:page` event line | Absent. The name appears only in a comment. |
| Write scope | None. `write:confluence-content` appears only in comments. |
| Functions | Three: `resolver`, `jira-events`, `confluence-events` |
| Triggers | Two: `ci-jira-events`, `ci-confluence-events` |
| `app.id` | `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406`, unchanged |

## 3. Propagation review — `src/core/propagation.ts`

The new branch is in `planImpact`, lines 208 to 221 in the current file:

```ts
if (input.changed.deleted && input.changed.id === workItemId) {
  for (const gap of input.existingGaps.get(workItemId) ?? []) {
    if (
      gap.resolvedAt === undefined &&
      gap.supersededById === undefined &&
      isDocumentRule(gap.ruleId)
    ) {
      gapsToResolve.push({ workItemId, gapId: gap.id });
    }
  }
  continue;
}
```

### 3.1 Only gaps of the deleted issue close

VERIFIED LOCALLY. The branch needs two conditions:

1. The changed record has `deleted: true`.
2. The changed record id equals the work item id being processed.

In the pipeline, only `avi:jira:deleted:issue` sets `deleted: true`
(`src/core/events.ts`, `eventType === "avi:jira:deleted:issue"`). A page
record can never enter this branch, because every accepted Confluence event
sets `deleted: false`.

The branch reads gaps only from `existingGaps.get(workItemId)`. So it cannot
touch gaps of another work item.

### 3.2 Only document gaps of that issue close

VERIFIED LOCALLY. `isDocumentRule` accepts only `outdatedDocument` and
`brokenLink` (`src/core/rules.ts`, `DOCUMENT_RULE_IDS`).

Other rules stay open: `missingDocument`, `closedDependency`, `noOwner`.
The existing unit test "only document rules are touched by a document change"
in `test/propagation.test.ts` covers the same rule boundary for the diff path.

One limit to note: the branch closes all open document gaps of the deleted
issue. It does not check which page each gap cites. That is correct for this
rule set. Every `outdatedDocument` gap cites the issue itself plus one page
(`evidenceIds: [document.id, issue.id]`). Every `brokenLink` gap cites the
issue (`evidenceIds: [issue.id]`). So each closed gap truly depends on the
deleted issue. No gap of another issue is a dependency of this change.

### 3.3 Unrelated gaps remain open

VERIFIED LOCALLY, with one precise meaning:

- Document gaps of other work items: not touched. The id check blocks them.
- Non-document gaps of the deleted issue: not touched. The rule check blocks them.
- Document gaps of the deleted issue: closed. That is the approved behaviour.

After the branch, `continue` stops new gap creation for the deleted issue.
So a deleted issue gets no new document gaps in the same run.

### 3.4 Audit history is preserved

VERIFIED WITH FIXTURES.

- Gap resolution sets `resolvedAt` only. The gap row stays
  (`src/adapters/repositories.ts`, `gaps.resolve`).
- The source row stays and is marked `deleted: true`
  (`src/adapters/eventPipeline.ts`, `deletedRecord`).
- One audit row is written per processed event (`appendAudit` in the pipeline).
- The pipeline test asserts: gap row kept with `resolvedAt`, source row kept,
  3 audit rows, 3 signal rows, linked page row untouched.

### 3.5 Deleted source content is never exposed

VERIFIED WITH FIXTURES.

- `deletedRecord` sets `title: null`, `excerpt: null`, `textOwnerAccountId: null`.
- The impact report sets `triggerTitle: null` always (`planImpact`).
- The report cites ids and hashes only. It has no title or excerpt field with data.
- The panel shows a gap only if every evidence source was verified in the
  current request (`src/core/panel.ts`). A resolved gap is skipped there too.
- The pipeline test asserts `triggerTitle === null`, `title === null` and
  `excerpt === null` after issue deletion.

## 4. Confluence deleted-page rejection

VERIFIED WITH FIXTURES.

Path in `processEvent` (`src/adapters/eventPipeline.ts`):

1. Payload size check.
2. `parseTriggerEvent` (`src/core/events.ts`).
3. The event type is not in `JIRA_EVENT_TYPES` or `CONFLUENCE_EVENT_TYPES`.
4. Result: `{ ok: false, reason: "UNSUPPORTED_EVENT" }`.
5. The pipeline returns `rejected` at once.

No product read happens before this point. No storage read or write happens
before this point. `forgeTrigger.ts` builds a store object first, but it
writes nothing before the rejection.

Tests that prove this:

- `test/events.test.ts`: `avi:confluence:deleted:page` is rejected with
  `UNSUPPORTED_EVENT`.
- `test/pipeline.test.ts`: "a Confluence page delete event is no longer
  accepted and writes nothing". It asserts `rejected`, `UNSUPPORTED_EVENT`,
  unchanged row count, and no `page:12345` source row.

Remaining occurrences of the event name in source are comments and tests only:
`src/core/events.ts` line 23, `src/events/confluence.ts` line 6,
`manifest.yml` line 48, and the two test lines above.

## 5. Jira deleted-issue handling

VERIFIED WITH FIXTURES.

- `avi:jira:deleted:issue` is still in the manifest and the allow-list.
- `parseTriggerEvent` sets `deleted: true` and signal type `deleted` for it.
- `deletedRecord` keeps the row, clears text, marks `deleted: true`.
- The new propagation branch closes the open document gap.
- The pipeline test "a deleted issue closes its document gap and keeps every
  row" passes. It checks status `processed`, `gapsResolved === 1`, kept rows,
  3 audit rows, and the linked page unchanged.

## 6. Documentation accuracy

The limitation is described correctly in the current documents:

| Document | Statement |
|---|---|
| `context-intelligence/README.md` lines 35–49 | No deletion-event impact report. Stored page row not marked deleted at once. A later 404 read can produce a broken-link finding. No scheduled `asApp` read. Deliberate MVP limit. |
| `TASK_2_APPROVED_SPEC.md`, AC9 amendment | Same six points. |
| `DATA_MODEL.md`, invariant 4 | Page row keeps `deleted: false`. A later 404 can be a broken link. |
| `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` lines 287–293 | No event, no deletion report, row not marked at once, 404 path, no scheduled read, deliberate limit. |
| `TECHNICAL_ARCHITECTURE.md` line 301 | Trigger absent. A later 404 can produce `brokenLink`. |
| `TASK_2_SECURITY_REVIEW.md` lines 100–104 | Event removed, no write scope gained, later read only. |
| `TASK_2_STEP_2_6_REPORT.md` lines 62–65 and live step 5 | Event removed. A deleted page is found on a later read as a broken link. |
| `TASK_2_TEST_PLAN.md`, P9 | Deleted Jira issue closes gaps. Removed page event is rejected and writes nothing. |
| `manifest.yml` lines 48–51 | Event intentionally absent. Reason given. |

No current document claims that a 404 resolves stored gaps. The implementation
report section 7 states the exact limit: a stored `outdatedDocument` gap stays
open in storage and is hidden at delivery because its page evidence is not
verified. That matches `src/core/panel.ts`.

### Documentation defects found

Minor defects. They do not change run-time behaviour.

1. `TASK_2_STEP_2_6_REPORT.md` line 12 says 135 tests. The suite has 136.
2. `TASK_2_STEP_2_6_REPORT.md` line 17 says 6 events. The manifest has 5 events.
3. `TASK_2_STEP_2_6_REPORT.md` line 141 says 135 tests, 135 pass.
4. `context-intelligence/README.md` line 115 says `# 135 tests`. Line 75 of the
   same file correctly says 136 tests pass.
5. `TASK_2_IMPLEMENTATION_SPEC.md` line 486, in the planned sweep steps, still
   says "Source gone (404) → mark record `deleted`, close gaps." That text
   describes a future step 2.7 design. It is not current behaviour. It will
   conflict with the approved limit if step 2.7 is built from that text.
6. `TASK_2_TEST_PLAN.md` row X3 still names the removed field
   `excerptSource: "asApp"`. The approved spec removes that field. The row is
   stale planned text, not a current test.

Items 1 to 4 are stale counts in summary lines. The detailed tables in the
same files are correct: pipeline 16 tests, total 136 in the implementation
report.

## 7. Task 2.7 and Task 3 check

VERIFIED LOCALLY. No Task 2.7 or Task 3 implementation was found in `src/`:

- `src/index.ts` exports only `handler`, `jiraEventsHandler` and
  `confluenceEventsHandler`.
- The manifest has no `scheduledTrigger` module.
- A search of `src/` for `scheduledTrigger` returns no match.
- A search of `src/` for `@forge/llm` returns no match.
- `mentions` appears only in one comment (`src/core/types.ts` line 80) that
  defers it to Task 3.
- `webTrigger` does not appear in `src/`.
- Retention and sweep values exist only as policy constants and comments
  (`src/core/policy.ts`). No sweep code runs.

`TASK_2_STEP_2_7_DESIGN.md` is a design file only. It is not wired into the
manifest or the entry points.

Note on `asApp`: the only `asApp` caller is `src/adapters/forgeTrigger.ts`,
for trigger re-reads. That is pre-existing step 2.6 behaviour. The event
removal added no `asApp` call and no scheduled read. App reads in triggers
store no title and no excerpt. No `asUser` to `asApp` fallback exists for
user-visible data.

## 8. Test results

Command: `npm test` in `context-intelligence/`, run during this audit.

| Result | Value |
|---|---|
| Exit code | 0 |
| Tests | 136 |
| Pass | 136 |
| Fail | 0 |
| Skipped | 0 |
| Duration | 743.3684 ms |

Relevant tests that passed in this run:

- "an unknown or removed event type is unsupported, not processed"
- "a Confluence page delete event is no longer accepted and writes nothing"
- "a deleted issue closes its document gap and keeps every row"
- "only document rules are touched by a document change"
- "a page that answered 404 is a broken link, and only the issue is evidence"

Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning per test file. The suite
still exits 0. The warning is not a test failure.

No typecheck or build was run in this audit. The implementation report records
exit 0 for typecheck, backend build and frontend build. That record was not
re-proved here.

## 9. Deviations and unresolved risks

| # | Item | Type | Effect |
|---|---|---|---|
| 1 | No Git repository, so no Git diff against the previous implementation | BLOCKED audit limit | "Only approved changes were made" is checked against the implementation report and current files, not against a baseline |
| 2 | `forge lint` not run in this audit | BLOCKED | The scope error is expected to be gone, but `read:page:confluence` and the manifest are not lint-proved |
| 3 | Possible `MAJOR_VERSION_RULE` against deployed version 2 | NOT VERIFIED | Removing an event does not change scopes. If the rule is real, it stays. Do not bypass it |
| 4 | Stale counts in `TASK_2_STEP_2_6_REPORT.md` lines 12, 17, 141 and `README.md` line 115 | Minor documentation defect | A reader sees 135 tests and 6 events. Reality is 136 tests and 5 events |
| 5 | Planned sweep text at `TASK_2_IMPLEMENTATION_SPEC.md` line 486 conflicts with the approved limit | Documentation risk for step 2.7 | Reconcile the text before any step 2.7 work |
| 6 | Test plan row X3 names the removed `excerptSource` field | Minor documentation defect | Stale planned text only |
| 7 | Page deletion detection needs a later user read | Accepted MVP limit | No event, no sweep, stored page row stays `deleted: false` |
| 8 | A stored `outdatedDocument` gap for a deleted page stays open in storage | Known behaviour | The panel hides it because the page evidence is not verified. It is not resolved. Do not describe the 404 path as resolution |
| 9 | Live checks still open: event delivery, scope grants, payload-access grant, two-user permissions, KVS behaviour | NOT VERIFIED | Local results do not prove live behaviour |

## 10. No deployment confirmation

No deployment occurred during this creation of the audit, and none occurred
in this audit session facts known to the auditor:

- No `forge deploy` command was run.
- No `forge install` or `forge install --upgrade` command was run.
- No `forge lint --fix` command was run.
- No `forge lint` command was run.
- No application code file was modified in this audit.
- The only file written in this audit is this report.
- The only command run against the app was `npm test` with fake storage and
  fixture payloads. It makes no network call and touches no live site.

The live app, if deployed before, still runs its previous version until the
owner approves a deploy and the required upgrades.

## 11. Audit conclusion

Status: **VERIFIED LOCALLY** for the event-removal code, the propagation
branch, the manifest and the local tests. **VERIFIED WITH FIXTURES** for
Confluence delete-event rejection and Jira deleted-issue handling.

Status: **BLOCKED** for the Git diff and for `forge lint`. Status:
**NOT VERIFIED** for all live behaviour.

The code matches the approved removal. The stale documentation counts in
section 6 should be corrected before deployment. `forge lint` must pass on a
logged-in CLI before any deploy. No deployment or installation upgrade is
approved by this audit.
