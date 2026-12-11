# Task 2 Approved Spec — Amendment Sheet

Status: **proposed baseline, pending human approval.** This file does not replace
`TASK_2_IMPLEMENTATION_SPEC.md`. It amends it. Where the two differ, this file
wins — after you approve it. Everything not listed here is unchanged and stays
valid.

Why amendments: four of five decisions need modification, and four verified
facts contradict the original text. See `TASK_2_ARCHITECTURAL_REVIEW.md` and
`TASK_2_SECURITY_REVIEW.md`.

## 1. Scope set (replaces spec Section 3)

```yaml
permissions:
  scopes:
    - read:jira-work                     # issue read as the user; Jira trigger requirement
    - read:confluence-content.summary    # page metadata; page trigger requirement
    - read:page:confluence               # page body for hashing and excerpts
    - storage:app                        # source records, graph, gaps, signals, audit
```

Removed: `search:confluence`, and with it the CQL confirmation step in
spec Section 7. On a 404 the slice reports `brokenLink`. No page search exists.

Fallback, no new approval needed: if `forge lint` or a live page read rejects
`read:page:confluence`, replace it with `read:confluence-content.all` and record
which one works. Do not request both.

Evidence state: documented (scopes page, v2 page API, Confluence events page);
**lint and live checks pending**. `read:confluence-content.summary` alone cannot
read a body — that is why the set changed.

## 2. Storage limits (corrects spec Section 5 and test K6)

| Value | Spec said | Current documented limit |
|---|---|---|
| Max value size | 128 KiB | **240 KiB** |
| Max key length | 500 chars | 500 chars (unchanged) |
| Entity types per app | not stated | **20** |
| Indexes / attributes per entity | not stated | 7 / 50 |
| Conditions per query | not stated | 100 |
| Query page size | not stated | 10 by default, up to 100, cursor for more |

Actions:

- `POLICY_V1.maxValueBytes = 240 * 1024`. Keep the app's own caps
  (500-char excerpt, 200-char title) far below it.
- Test K6 changes from "over 128 KiB" to "over 240 KiB".
- Every gap query pages with the cursor; never assume one page of results.
- The slice uses 8 entity types after Section 4 removes `ci-requirement`:
  `ci-source`, `ci-entity`, `ci-edge`, `ci-gap`, `ci-signal`, `ci-impact`,
  `ci-assessment`, `ci-audit`. That leaves 12 free.

## 3. Permission model (amends spec Section 8)

P1, P2, P3, P4, P7, P8, P9, P10 stand. Changes:

- **P5 becomes absolute.** No user-visible text is ever stored from an `asApp`
  read. `title` and `excerpt` are nullable and are set only from an `asUser`
  read by that same user. The value `excerptSource: "asApp"` is deleted; the
  field is removed, not deprecated.
- **New P11 — per-request proof.** The resolver returns a gap only if every
  evidence item was verified in this request. A stored evidence id is not proof
  of access.
- **New P12 — dedupe verification.** Verify each `sourceId` once per request,
  then map results to gaps. Cap the checks by `resolverBudgetMs`.
- **P6 stays.** Cache key `cloudId + accountId + sourceId + contentHash`. No
  cross-account reuse. No long-lived permission cache.
- `authorize().onConfluenceContent(id).canRead()` is **optional** defence in
  depth, after a live test proves it works in a resolver. It is never the only
  check. `authorize().onJiraIssue()` has no `canRead`, so the Jira check stays
  the `asUser` read.
- Treat any non-2xx from an `asUser` read as "not readable". Do not branch on 403
  alone: a backend denial status is not documented.

## 4. Data model (amends spec Sections 5 and 11)

Removed for the slice:

- `ci-requirement` entity. `missingDocument` derives the requirement from the
  label `ci:needs-spec` at rule time. No policy path, no policy UI.
- `mentions` edge. Text scanning for issue keys is deferred to Task 3.
- `excerptSource` field.

Kept: `previousHash`, `snapshotVersion`, `validFrom`/`validTo`,
`supersededById`, `idempotencyKey`, `cloudId`.

Added:

- `SourceRecord.bodyState: "present" | "bodyUnavailable" | "unreadable"`.
- Comparison timestamps come from sources, never from the app clock. Only
  `detectedAt`, `computedAt`, `checkedAt` and `receivedAt` use the clock.

Rules unchanged: five rules, same thresholds, same evidence minimums. Two
additions:

- R19: `bodyUnavailable` → no `outdatedDocument` gap; coverage `unknown`.
- R18: an issue edit after the page clears `outdatedDocument` on the next run.

## 5. Install and identity prerequisites (new; blocking)

1. **Install in both products.** `forge install --product Jira` and
   `forge install --product Confluence` on the demo site. An app installed only
   in Jira does not get Confluence data, and page triggers are unverified in that
   state. Assume "no" until a page edit reaches `page.handler`.
2. **Test users.**
   - User A: can edit `PROJ-42`, can read page `P-100`.
   - User B: can edit `PROJ-42`, **cannot** read `P-100`.
   The panel appears only for users who can edit the issue, so read-only users
   cannot demonstrate AC6.
3. **Demo issue has a remote link to `P-100`.** Without a link there is no
   association to show.

## 6. Added acceptance criteria (extend test plan Sections 6 and 7)

| ID | Criterion | How |
|---|---|---|
| AC8 | A page edit reaches the handler after a Confluence install | Live: edit page, see signal row and impact |
| AC9 | A deleted Jira issue closes its gaps and keeps its rows | Trigger test plus live |
| AC10 | A page whose body is not readable is marked `bodyUnavailable`, not "unchanged" | Fixture plus live 403 simulation |
| AC11 | Editing the issue after the page clears the gap | Live |
| AC12 | No non-GET request exists in the package | Static scan in the gate |
| AC13 | Signals, impacts and audit rows expire on schedule | Unit test on the sweep step |
| AC14 | Rule verdicts do not change when the app clock moves | Unit test S8 |

**AC9 amendment (10 Dec 2026).** `avi:confluence:deleted:page` requires
`write:confluence-content`, outside the approved read-only set. The event is
removed. Page deletion has no event and no deletion impact report. The stored
page row is not marked deleted at once. A later page read that returns 404 can
produce a `brokenLink` gap. An inaccessible page never reveals its id, title,
URL or derived gap. No scheduled `asApp` read is added. This is a deliberate MVP
limitation, not real-time deletion propagation.
(`TASK_2_FORGE_LINT_INVESTIGATION.md`, `TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md`)

## 7. Retention and deletion wording (new)

Use this text in the README and the submission. Do not promise more.

> Context Intelligence stores identifiers, content hashes, versions, timestamps
> and short excerpts (up to 500 characters) in Forge storage. It keeps no
> separate database and sends no data outside Atlassian. On uninstall, Atlassian
> soft-deletes and retains that storage under its documented lifecycle, so the
> app cannot promise deletion on uninstall. In-app rows expire: signals after 30
> days, impact reports after 90 days, audit rows after 180 days.

## 8. Simplifications from the review

| Item | Change | Effect |
|---|---|---|
| CQL after 404 | Deleted | One scope less, one code path less |
| `ci-requirement` | Deleted | One entity type and one write path less |
| `mentions` edge | Deferred | No text scanning, no false positives, no body dependency |
| `blocks` edge | Keep only if `closedDependency` reads it | Otherwise remove |
| Sweep | Hourly plus on-demand reconcile for the open issue | Demo never depends on the sweep |
| Impact list | Read titles as the user at delivery, not from stored app reads | Removes the last stored-text path |

## 9. Build order (unchanged, with added exit checks)

Steps 2.1–2.8 and the cut order stay exactly as in the original spec. Exit
checks gain:

| Step | Added exit check |
|---|---|
| 2.1 | Value guard rejects > 240 KiB; entity count is 8 |
| 2.2 | On-demand reconcile works for the open issue |
| 2.3 | No `mentions` edge produced |
| 2.4 | Body present with the new scope; **403 and body-missing cases** render degraded, not "ready" |
| 2.5 | R18, R19 and S8 pass |
| 2.6 | Page event reached the handler on a **Confluence install** |
| 2.7 | TTL step deletes expired signals and impacts |
| 2.8 | AC1–AC14 all pass, with screenshots for 1–7 |

## 10. What is still unproven after this amendment

1. `forge lint` on the new scope set. Blocked by login.
2. Live page body read with the chosen scope.
3. Confluence trigger delivery to a Confluence-installed app.
4. Backend denial status for `asUser()` reads.
5. Scheduled-trigger duration limits.
6. Whether `authorize().onConfluenceContent().canRead()` works in a resolver.
7. Exact hard-deletion time after uninstall.

None of these may be claimed as working until checked. Each has a named check in
`TASK_2_SECURITY_REVIEW.md` Section 1.
