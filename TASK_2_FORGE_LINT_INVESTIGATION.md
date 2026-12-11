# Task 2 — Forge Lint Investigation: `avi:confluence:deleted:page`

Date: 10 Dec 2026
Scope: investigation only. No file changed, no event removed, no scope added,
no deploy, no install upgrade, no Task 2.7, no Task 3.

## 0. Summary

`forge lint` reports that the trigger event `avi:confluence:deleted:page` needs
`write:confluence-content`. This is correct. The platform maps deleted and
trashed Confluence content events to a write scope, in the installed
`@forge/manifest` data and in the official event reference.

The app is approved as read-only. It declares no write scope and makes no write
call. The event cannot stay in the manifest under the approved scope set.

The smallest architecture-compliant correction is to remove that one event and
its Confluence delete branch. Jira issue deletion keeps working and needs only
`read:jira-work`.

The cost is real and must be accepted in writing: a page deletion is then
detected only on a read, as a `brokenLink` gap (404), not as an event. The
approved acceptance criterion AC9 covers "issue or page", so its page part needs
an amendment.

## 1. Evidence used

| Item | Status |
|---|---|
| Lint output quoted in the task | Used as supplied. I could not reproduce it: `forge lint --non-interactive` in this shell returns `Error: Not logged in`, exit 1 |
| Local manifest, source, tests and docs | VERIFIED LOCALLY in this checkout |
| `@forge/manifest` event-to-scope mapping | VERIFIED LOCALLY, installed copy |
| Official Forge Confluence events page | DOC (see Section 6) |
| Deployed version 2 manifest and scopes | NOT VERIFIED: no deploy record available |

One discrepancy to check: the quoted message points to `manifest.yml:7:8`, but in
this checkout the event is at line 59, and line 7 is a comment. Confirm that
`forge lint` was run in `context-intelligence/` against this file. The message
text is still consistent with the installed mapping.

## 2. Exact source locations

| File | Lines | Content |
|---|---|---|
| `context-intelligence/manifest.yml` | 54–59 | trigger `ci-confluence-events`, events `created:page`, `updated:page`, `deleted:page` (line 59) |
| `context-intelligence/manifest.yml` | 43–45 | function `confluence-events`, handler `index.confluenceEventsHandler` |
| `context-intelligence/src/events/confluence.ts` | 5 | header comment names the three events |
| `context-intelligence/src/events/confluence.ts` | 8 | `export const handler = productTrigger("confluence")` |
| `context-intelligence/src/core/events.ts` | 22–26 | `CONFLUENCE_EVENT_TYPES` allow-list, includes `deleted:page` |
| `context-intelligence/src/core/events.ts` | 91–92 | `signalTypeOf` → `deleted` |
| `context-intelligence/src/core/events.ts` | 167 | `deleted: eventType === "avi:confluence:deleted:page"` |
| `context-intelligence/src/adapters/eventPipeline.ts` | 120–160 | `deletedRecord()`: mark deleted, clear title/excerpt, set `bodyState: "unreadable"` |
| `context-intelligence/src/adapters/eventPipeline.ts` | 238–239 | `if (event.deleted) { record = deletedRecord(...) }` |
| `context-intelligence/src/core/rules.ts` | 114 | `outdatedDocumentGap` returns `null` for a deleted page |
| `context-intelligence/src/core/versioning.ts` | 102 | carries `deleted` forward on a new version |
| `context-intelligence/src/core/types.ts` | 56, 159 | `SourceRecord.deleted`, `SignalType` includes `deleted` |
| `context-intelligence/test/pipeline.test.ts` | 214–229 | "a deleted page closes its document gap and keeps every row" |
| `context-intelligence/test/events.test.ts` | 53–57 | deleted **issue** event test (Jira only) |
| `context-intelligence/node_modules/@forge/manifest/out/mapping/product-event-to-scope-mapping.json` | 736–748 | `avi:confluence:deleted:page` → `current: [read:confluence-content.summary, write:confluence-content]` |
| `context-intelligence/dist/**` | mirrors | compiled copies of the same paths; rebuilt from `src/` |

## 3. Event-to-handler mapping

| Event | Trigger key | Function | Handler | Branch |
|---|---|---|---|---|
| `avi:confluence:created:page` | `ci-confluence-events` | `confluence-events` | `index.confluenceEventsHandler` → `productTrigger("confluence")` | read page, ingest, plan impact |
| `avi:confluence:updated:page` | same | same | same | same |
| `avi:confluence:deleted:page` | same | same | same | `deletedRecord` → no read → save → resolve document gaps → impact + audit |

One handler serves all three events. The event type decides the branch at
`eventPipeline.ts:238`. There is no separate delete entry point.

## 4. What the delete branch does today

1. Parse the event; take `page.id` only. No text from the payload is stored.
2. Do not read the page. The resource is gone.
3. Reuse the stored record if present; keep its id and provenance.
4. Set `deleted: true`, `bodyState: "unreadable"`, title/excerpt `null`,
   owner `null`, new `contentHash` from the old hash.
5. Save the record. The row is kept.
6. Walk the graph to affected work items.
7. `outdatedDocumentGap` returns `null` for a deleted page, so
   `diffDocumentGaps` resolves the open document gaps with `resolvedAt`.
8. Write the impact report and one audit row.
9. Nothing is displayed for the deleted page.

This satisfies AC9 for a Confluence page: gaps resolve, rows stay.

## 5. Does the approved Task 2 MVP require page deletion handling?

Yes, in writing:

| Source | Requirement |
|---|---|
| `TASK_2_APPROVED_SPEC.md:120` | **AC9**: "A deleted issue or page closes its gaps and keeps its rows" — trigger test plus live |
| `TASK_2_TEST_PLAN.md:126` | **P9**: "Issue or page deleted event → gaps get `resolvedAt`, rows kept, nothing displayed" |
| `DATA_MODEL.md:151` | "Deleting a source (issue/page deleted event) marks entities `deleted`; it never deletes audit history" |
| `TASK_2_STEP_2_6_REPORT.md:191–192` | Live checklist step 5: delete the page, expect the gap to resolve and the row to stay |
| `TASK_2_SECURITY_REVIEW.md:242–243` | `SourceRecord` keeps the row, set `deleted` when the source is gone |
| `README.md:19–20` | Lists the Confluence deleted:page trigger |
| `TASK_2_TEST_PLAN.md:246`, `TASK_2_STEP_2_6_REPORT.md:152` | Trigger suite covers "delete" |

So removal is not neutral. It changes an approved acceptance criterion, one
approved test, and the live checklist.

## 6. Scope requirement (official)

- The installed mapping (`@forge/manifest`, anchor line 736) lists, for
  `avi:confluence:deleted:page`:
  - `current`: `read:confluence-content.summary`, `write:confluence-content`
  - `beta`: `read:page:confluence`, `write:page:confluence`, `read:space:confluence`,
    `read:user:confluence`, `read:content.metadata:confluence`
- The official Forge Confluence events reference says page, live-doc and blog
  post events need `read:confluence-content.summary`, and that **trashed and
  deleted events also need `write:confluence-content`**. It says this extra
  requirement **may be removed in the future**.
  (https://developer.atlassian.com/platform/forge/events-reference/confluence)
- `avi:confluence:trashed:page` has the same write requirement. `archived:page`
  and `restored:page` need only the summary scope, but they mean "archived" and
  "restored", not "deleted". They are not a substitute.
- Event delivery also needs a site admin grant for payload access. This is a
  second, separate requirement, and it is not verified for this site.

## 7. Remaining trigger events against the four approved scopes

| Event | Required (`current`) | Declared? |
|---|---|---|
| `avi:jira:created:issue` | `read:jira-work` | yes |
| `avi:jira:updated:issue` | `read:jira-work` | yes |
| `avi:jira:deleted:issue` | `read:jira-work` | yes |
| `avi:confluence:created:page` | `read:confluence-content.summary` | yes |
| `avi:confluence:updated:page` | `read:confluence-content.summary` | yes |
| `avi:confluence:deleted:page` | `read:confluence-content.summary` **+ `write:confluence-content`** | **no** |

No other event or module in the manifest needs a scope outside the approved
four. `read:page:confluence` is not required by any trigger; it is the body
scope for reads.

## 8. Alternatives

### A. Remove the event and its Confluence delete handling (compliant)

Changes: delete manifest line 59; drop `deleted:page` from
`CONFLUENCE_EVENT_TYPES`; keep `deletedRecord` only for Jira issue deletion
(the Jira branch sets `deleted` from `:deleted:issue`).

| Consequence | Detail |
|---|---|
| Scopes | None added. Read-only promise stays true. |
| Lint | The scope error goes away. |
| AC9 (page) | Not met by an event. A page deletion is found only when the page is read. |
| Panel path | Already covered: a 404 page read becomes a `brokenLink` / `missingDocument` gap (`rules.ts:162–189`), and it carries the page id in its explanation |
| Stored state | The stored page record keeps `deleted: false`; an open `outdatedDocument` gap stays open in storage. It is hidden at delivery because its page evidence is not verified (`panel.ts:107–117`) |
| Stale graph | The `documentsWorkItem` edge stays open until the issue is re-read (`closeUnobservedEdges` runs on issue events) |
| Tests | 1 test changes (135 → 134 unless it is rewritten for Jira deletion) |
| Cascade limit | Deleted/trashed events are not emitted for every descendant (space delete, parent trash). The current event already misses those cases, so removal does not add a new class of miss, but it does remove the top-level signal |

Residual risk: rows and gaps that say "page exists" stay in storage until a read
or retention. The user does not see them, because delivery suppresses evidence
that is not verified. The risk is data hygiene, not a false display.

### B. Retain the event and request `write:confluence-content`

| Consequence | Detail |
|---|---|
| Scopes | Adds a fifth scope. The task and the approved spec forbid this without approval. |
| Read-only claim | False. `README.md`, `TASK_2_APPROVED_SPEC.md` and the Marketplace text say "no write scope". Security review item 12/AC12 depends on it. |
| Real risk | The app gains write capability it never uses. A compromised function could write to Confluence. Marketplace and security review would ask why. |
| Admin cost | Site admin must approve the new scope. An install upgrade on both products becomes mandatory. |
| Benefit | AC9 for pages works by event; gaps resolve immediately. |
| Platform note | Atlassian says this requirement may be removed in the future. The scope would then be removable, which is another major version. |

### C. Remove the event now, defer page-deletion detection

Same as A, plus a later, separately approved step that marks a page deleted when
a read returns 404, or a 2.7-era reconciliation. Notes:

- Task 2.7 is not approved. Its sweep runs as the app, so it cannot read a page
  as a user; a 404 check in the sweep would be an `asApp` read, which is
  forbidden.
- The panel path already reports a 404 as a broken link to the user.
- So C is A plus documentation and a future decision, not extra code now.

## 9. Impact of removing only the event (the literal option A)

| Item | Effect |
|---|---|
| Deletion of a page detected | Only on a read (panel open, or issue re-read for the edge) |
| Open document gap on a deleted page | Stays open in storage; hidden at delivery |
| Impact report created at deletion time | None |
| Audit row for page deletion | None |
| Stored page row | Not marked deleted until a read or retention |
| AC9 page part | Fails; needs an amendment |
| Live checklist step 5 | Fails as written; needs rewording |
| Read-only posture | Preserved |
| Lint | Clean |

## 10. Recommended correction

**Remove `avi:confluence:deleted:page` and the Confluence side of the delete
branch. Keep Jira issue deletion.**

Smallest edit set (about 15 lines, no new scope, no new module):

1. `manifest.yml`: remove line 59.
2. `src/core/events.ts`: remove `deleted:page` from `CONFLUENCE_EVENT_TYPES`;
   keep the `deleted` flag derivation for `:deleted:issue`.
3. `src/adapters/eventPipeline.ts`: keep `deletedRecord`; it is now reached only
   from the Jira branch. No change is needed if the branch is keyed on
   `event.deleted`, because the Confluence event can no longer arrive.
4. `test/pipeline.test.ts`: replace the deleted-page test with a deleted-issue
   test with the same assertions (gap resolved, rows kept, source marked
   deleted).
5. `README.md`, `TASK_2_APPROVED_SPEC.md` AC9, `TASK_2_TEST_PLAN.md` P9,
   `TASK_2_STEP_2_6_REPORT.md`: change "issue or page" to "issue", and record the
   page limitation.
6. `manifest.yml` header comment: record why `deleted:page` is absent.

Do not edit `app.id`. Do not add a scope. Do not run `forge lint --fix`.

## 11. Major version approval

**Expected: yes, a major version is expected at the next deploy.**

Reason: the lint output already reports `MAJOR_VERSION_RULE` — "Change due to
scope modification". That rule compares the local manifest with the deployed
version (version 2). A scope difference between them exists now, before any edit
in this task. Two cases are possible, and I cannot tell which:

1. Deployed version 2 still declares `write:confluence-content` (it was removed
   from the manifest after the install). Then the next deploy is a scope
   reduction, which is still a major version.
2. Deployed version 2 differs in another scope.

Either way, the next deploy needs a major version and a site admin approval on
both products. Removing the event does not avoid this, because the event is not
a scope.

Remove the event first, then run lint. If lint still reports
`MAJOR_VERSION_RULE`, the cause is the scope difference, not the event.

## 12. Exact commands for subsequent validation

```bash
cd "C:/GIT HUB/code/context-intelligence"

# 1. Manifest and scope check (after the approved edit)
forge lint --non-interactive            # expect exit 0, no scope error

# 2. Local checks
npm test                                # expect 134/134 after the test swap
npm run typecheck
npm run build:backend
npm --prefix static/main-custom-ui run build

# 3. Deployment records before any deploy
forge deploy list --json
forge install list --json               # both products, same site, same environment

# 4. Deploy only with explicit approval; major version expected
# forge deploy
# forge install --upgrade -p Jira
# forge install --upgrade -p Confluence
```

## 13. Remaining unknowns

1. Deployed version 2 manifest: which scopes it declares.
2. Whether the site admin has granted event payload access.
3. Whether the lint position `manifest.yml:7:8` came from this checkout.
4. Whether `read:page:confluence` passes lint next to the triggers (still
   unverified; it is needed by the body read, not by an event).
5. Live event delivery for created/updated page and all three Jira events.

## 14. Recommendation

**APPROVE EVENT REMOVAL**

Remove `avi:confluence:deleted:page`, keep Jira issue deletion, and amend AC9 to
"a deleted issue" with the page limitation recorded. The read-only scope set is
an approved security boundary; a write scope for an event the app never writes
for is a larger risk than a deletion that is detected on the next read as a
broken link.

If the owner will not amend AC9, the only other compliant answer is to retain
the event and request `write:confluence-content` approval. Do not do both, and
do not deploy before this decision.
