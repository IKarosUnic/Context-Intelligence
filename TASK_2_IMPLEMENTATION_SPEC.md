# Task 2 Implementation Specification — Vertical Slice

Status: **approved baseline.** The five decisions were approved on 10 Dec 2026
(Option A for each). `TASK_2_APPROVED_SPEC.md` amends this file; where they
differ, the amendment wins. Section 1 of the amendment lists every delta.

Phase 0 and Phase 0.5 are approved. Their decisions stand:

- Forge is the only integration layer. No external backend.
- No Graphiti, no Cognee, no ProactiveAgent, no external database.
- Forge storage is the source of truth.
- In Task 2 the core runs with **no LLM**.
- Reads are `asUser()`. Nothing is written to Jira or Confluence.
- Every finding carries traceable evidence.

## 1. The slice, in one paragraph

A user opens the Context Intelligence panel on a Jira issue. CI ingests that
issue and the Confluence pages linked to it, as that user. It builds a small
context graph in Forge storage. It runs five deterministic rules. It shows the
findings, each with evidence links. A Confluence page edit then fires a trigger.
CI walks the graph, finds the affected issues, re-runs the rules, and records an
impact report. The global page lists recent changes with the work they affect.

That is one vertical path through all six layers. It proves ingestion,
permission handling, versioning, graph, gap rules, propagation and impact
analysis end to end, before any of them is widened.

## 2. Non-goals for Task 2

Not in scope. Do not build them in Task 2:

- Rovo agent, `rovo:mcp`, any agent action. (Task 3.)
- Forge LLM summaries. (Optional, Task 4.)
- Bitbucket, Teamwork Graph, Jira writes, comments, status changes.
- Fuzzy or semantic entity resolution. Only ID-based, exact links.
- Contradiction detection, scoring model beyond a fixed rule table, feedback
  ranking, notification delivery, per-project settings UI.
- Confluence space-wide or site-wide crawl. Only pages reachable from an issue.

## 3. Manifest changes

Add only what the slice uses. Every scope has one reason.

```yaml
app:
  runtime:
    name: nodejs24.x
    memoryMB: 256
    architecture: arm64

modules:
  jira:issuePanel:      # unchanged
  jira:globalPage:      # unchanged
  function:
    - key: resolver
      handler: index.handler
    - key: jira-events
      handler: triggers/jira.handler
    - key: page-events
      handler: triggers/page.handler
    - key: reconcile
      handler: scheduled/reconcile.handler
  trigger:
    - key: issue-changed
      function: jira-events
      events:
        - avi:jira:created:issue
        - avi:jira:updated:issue
        - avi:jira:deleted:issue
    - key: page-changed
      function: page-events
      events:
        - avi:confluence:created:page
        - avi:confluence:updated:page
  scheduledTrigger:
    - key: reconcile-hourly
      function: reconcile
      interval: hour

permissions:
  scopes:
    - read:jira-work
    - read:confluence-content.summary
    - read:page:confluence
    - storage:app
```

Scope reasons:

| Scope | Reason |
|---|---|
| `read:jira-work` | Read the issue, its links and its remote links as the user. Also the scope the Jira triggers require. |
| `read:confluence-content.summary` | Read page title, version and metadata, and the scope the Confluence page triggers require. It excludes content expansions, so it cannot read a body. |
| `read:page:confluence` | Read the page body for hashing and excerpts. Added after review: the summary scope alone cannot read a body. Fallback: `read:confluence-content.all`, if lint or a live call rejects the granular scope. |
| `storage:app` | Store source records, the graph, gaps, signals and audit rows. |

Open points to settle at lint time, not by guess:

1. Page **body** text needs `read:page:confluence` (granular) or the classic
   `read:confluence-content.all`. The summary scope cannot read a body. Both
   lint and a live page read must confirm the chosen scope.
2. Extra scopes are allowed by the platform but must earn their place. Remove
   any scope that no code path uses before deploy.
3. Trigger delivery can take up to 3 minutes. The hourly sweep is the fallback,
   so no correctness depends on trigger speed.
4. No page search scope is requested. The slice never searches or lists pages.

## 4. File layout

New code sits beside Task 1. Task 1 files change only where marked.

```text
context-intelligence/
  manifest.yml                       (edit: Section 3)
  src/
    index.ts                         (unchanged: exports resolver handler)
    resolvers/
      health.ts                      (unchanged)
      context.ts                     (new: getIssueContext, getRecentImpacts)
    triggers/
      jira.ts                        (new: Jira event -> signal)
      page.ts                        (new: page event -> signal -> propagation)
    scheduled/
      reconcile.ts                   (new: hourly sweep)
    core/                            (pure TypeScript, no Forge imports)
      types.ts                       (entities from DATA_MODEL + deltas)
      adf.ts                         (ADF -> text + links)
      hooks.ts                       (hash, clock, id interfaces)
      versioning.ts                  (content hash, previousHash rules)
      graph.ts                       (node/edge derivation, walk)
      rules/
        index.ts                     (rule registry + version)
        outdatedDocument.ts
        missingDocument.ts
        brokenLink.ts
        closedDependency.ts
        noOwner.ts
      assess.ts                      (rules -> gaps -> assessment)
      propagate.ts                   (signal -> impact -> affected ids)
      impact.ts                      (impact report from graph path)
      policy.ts                      (deterministic sorting, caps, thresholds)
    adapters/                        (Forge-only code)
      jiraRead.ts                    (asUser/asApp Jira reads)
      confluenceRead.ts              (asUser/asApp page reads, CQL)
      store.ts                       (Custom Entity Store + KVS wrapper)
      audit.ts                       (append-only audit rows)
  test/
    fixtures/                        (synthetic only)
    adf.test.ts  versioning.test.ts  graph.test.ts  rules.test.ts
    propagate.test.ts  impact.test.ts  policy.test.ts
    contracts/                       (fake-Forge handler tests)
```

Rule: `core/` imports nothing from `@forge/*` and nothing from `adapters/`.
That keeps every rule, hash and graph walk testable with plain Node, and proves
the "works without an LLM" property by construction.

## 5. Data model delta

Start from `DATA_MODEL.md`. Task 2 adds the four approved fields and no entity:

| Entity | Field | Rule |
|---|---|---|
| `SourceRecord` | `previousHash?: string` | Set to the old `contentHash` on every real change. Keep one generation only. |
| `SourceRecord` | `snapshotVersion?: string` | Source version: Confluence `version.number`, Jira `fields.updated` ISO string. |
| `Relationship` | `validFrom`, `validTo?` | `validFrom` = first seen. `validTo` set when the link is gone. The row is kept. |
| `ContextGap` | `supersededById?: string` | Set when a newer run replaces this gap. Never delete. |
| `Signal` | `idempotencyKey` | `{sourceId}:{contentHash}:{eventType}`. Reprocessing is a no-op. |

Storage keys (Custom Entity Store type names; all rows carry `cloudId`):

```text
ci-source      id = "jira:PROJ-42" | "page:12345"
ci-entity      id = "work:PROJ-42" | "doc:12345"
ci-edge        id = "doc:12345|documentsWorkItem|work:PROJ-42"
ci-gap         id = "gap:{workItemId}:{ruleId}:{evidenceHash}"
ci-signal      id = "sig:{idempotencyKey}"
ci-impact      id = "imp:{signalId}"
ci-assessment  id = "asm:{workItemId}"
ci-audit       id = "aud:{ulid}"                (append-only)
```

KVS holds small pointers only: `sweep:cursor`,
`last:assessment:{issueKey}` for fast panel paint. KVS limits (verified 10 Dec
2026, https://developer.atlassian.com/platform/forge/limits-kvs-ce): value
240 KiB, key 500 chars, 20 entity types per app, 7 indexes and 50 attributes per
entity, 1,000 RPS per installation. Never store a body in KVS.

Hard cap on every stored string: title 200 chars, excerpt 500 chars,
explanation 400 chars, URL 2,000 chars. Truncate in code. A body never leaves
the request that fetched it.

## 6. Jira ingestion

Endpoint: `GET /rest/api/3/issue/{key}` with `asUser()`. Query:
`fields=summary,description,status,assignee,issuetype,labels,updated,issuelinks,parent`.

Also `GET /rest/api/3/issue/{key}/remotelinks` for Confluence links that are not
issue links.

Normalise into `SourceRecord`:

| Field | From |
|---|---|
| `id` | `jira:{key}` |
| `sourceId` / `url` | numeric issue id / `{baseUrl}/browse/{key}` |
| `title` | `summary`, capped |
| `excerpt` | first 500 chars of `description` rendered to text |
| `contentHash` | SHA-256 over the canonical field set below |
| `snapshotVersion` | `fields.updated` |
| `sourceUpdatedAt` | `fields.updated` |
| `statusCategory` | `status.statusCategory.key` (`new` / `indeterminate` / `done`) |
| `assigneeAccountId` | `assignee.accountId`, or null |

Canonical hash input (fixed order, one line each, `\n` separated):

```text
summary
description-as-text
statusCategory
assigneeAccountId or ""
sorted labels
sorted issue-link target keys with link type
```

Hash changes when meaning changes. Formatting-only edits to ADF that render the
same text do not change the hash.

Display limits: 50 issue links per issue, 20 remote links, 200-label cap. If a
limit is hit, set `truncated: true` on the record and say so in the UI. Do not
silently drop.

## 7. Confluence ingestion

Only pages the issue already points to. Two discovery paths, both exact:

1. Jira remote links: URL matching `{site}/wiki/spaces/.../pages/{id}` or
   `{site}/wiki/x/...` resolved via the remote-link `globalId` when it contains a
   page id. If the id cannot be read deterministically, skip the link and record
   `unresolvedLink`. No guessing.
2. Issue-link "web link" entries pointing into `/wiki/`.
3. ADF links inside the issue description and acceptance criteria, kept only if
   they resolve to the same site's `/wiki/` path with a numeric page id.

Read: `GET /wiki/api/v2/pages/{id}?body-format=storage`, then convert storage
format to text with the same `adf.ts`-style text walker. Fetch as the panel user
(`asUser()`). Cache key includes `accountId` (Section 8).

`SourceRecord` for a page: `id = page:{id}`, `excerpt` = first 500 chars of body
text, `contentHash` = SHA-256 over `spaceId|title|bodyText`, `snapshotVersion` =
`version.number`, `sourceUpdatedAt` = `version.createdAt`.

No page search is used. CQL is out of scope: on a 404 the slice reports
`brokenLink`. The app never searches for or lists pages.

Limits: at most 10 pages per issue read, at most 20 per trigger event. If more
links exist, take the 10 newest by `sourceUpdatedAt` and set `truncated: true`.

## 8. Permission model

This is the part that must not be approximate. Rules P1–P10 are testable.

- **P1. User reads are user-scoped.** All content reads in a user request use
  `api.asUser()`. No fallback to `asApp()` for content in a user request.
- **P2. App reads are enumeration only.** Triggers and the sweep run as the app.
  They may read ids, timestamps, versions and hashes to detect change. No text
  from an `asApp` read is ever stored: no title, no excerpt, no body.
- **P3. Re-check at delivery.** Before the panel returns a gap, it verifies every
  evidence source with one `asUser()` read (issue) or page read. A failed check
  removes the gap from the response.
- **P4. Hidden means counted, not shown.** Removed gaps are reported as
  `hiddenGapCount` with no title, no excerpt and no id. No information leaks
  through counts beyond an integer.
- **P5. Text rule (absolute).** `title` and `excerpt` are set only from an
  `asUser` read by that same user. There is no `asApp` text path and no
  `excerptSource` field. Evidence without user-read text shows id, URL and
  timestamps only.
- **P11. Per-request proof.** The resolver returns a gap only if every evidence
  item was verified in this request.
- **P12. Dedupe checks.** Verify each `sourceId` once per request, then map the
  result to gaps. No permission result is cached across accounts.
- **P6. Cache key.** Any cached text is keyed by `cloudId + accountId + sourceId +
  contentHash`. One user's cache entry is never served to another user.
- **P7. No cross-tenant read.** Every row carries `cloudId`; a query without the
  current `cloudId` is a bug. Forge storage is already per installation, and the
  check makes it explicit.
- **P8. Model output is never authorisation.** No AI in Task 2. The rule stands
  for Task 4 inputs: text from a page cannot grant access or trigger a write.
- **P9. Injection defence.** Page and issue text is data. It is trimmed, length
  capped, and never parsed as instructions or JSON commands. Rule output uses
  fixed templates; text is only ever inserted, never interpreted.
- **P10. Audit.** Every resolver read that returns restricted data writes one
  `AuditRecord` (`actor`, `action`, `targetId`, `at`). Every rule run writes a
  row with `ruleId` and `ruleVersion`. Append-only; no update path in code.

Consequence to accept openly: a scheduled sweep can find a gap the current user
cannot see. The panel hides it (P3, P4). The global page hides it the same way.
The findings the app stores are candidates; the findings the user sees are
re-verified.

## 9. Versioning and evidence provenance

- One hash function, one place: `core/versioning.ts`. Input is the canonical
  string from Section 6/7. Output is lowercase hex SHA-256, 64 chars.
- On write, `store.ts` compares the new hash with the stored one:
  - equal → no write to the record, only `lastSeenAt`;
  - different → `previousHash = old.hash`, new `contentHash`, append a `Signal`.
- Evidence is a pointer plus a fingerprint, never a copy:
  `evidence = [{ sourceId, kind, title, url, sourceUpdatedAt, snapshotVersion,
  excerpt? }]`. `title` and `excerpt` are null unless this user read the source.
- A gap is displayable only if `evidenceIds.length > 0` (DATA_MODEL invariant 1).
  `assess.ts` enforces this at build time, and the resolver enforces it again.
- Each gap stores `ruleId` and `ruleVersion`. The UI shows the rule id. A change
  in a rule bumps `ruleVersion`; old gaps keep their version until re-run.
- Supersede, never delete: a re-run that produces a different gap sets
  `supersededById` on the old row. History stays for audit.
- Deleted source (issue or page deleted event): mark the record `deleted`, close
  open gaps with `resolvedAt`, keep all rows.

Example chain for one finding:

```text
gap gap:PROJ-42:outdatedDocument:9f2c
  -> evidence page:12345  (v4, updated 2026-12-09T10:04Z, hash 9f2c...)
  -> evidence jira:PROJ-42 (updated 2026-12-02T08:11Z, hash 41ab...)
  -> rule outdatedDocument v1
  -> signal sig:12345:9f2c...:avi:confluence:updated:page
  -> audit aud:...
```

## 10. Context graph construction

Deterministic and ID-based. No embeddings, no fuzzy match. Two nodes per source
record at most.

Nodes: `work:{issueKey}` (type `workItem`), `doc:{pageId}` (type `document`).

Edges, with the evidence that creates them:

| Type | From → To | Created when | Evidence |
|---|---|---|---|
| `documentsWorkItem` | doc → work | Remote link or ADF/description link from the issue to that page | page record + issue record |
| `dependsOn` | work → work | Issue link of type "depends on" or "is blocked by" | target issue record |
| `blocks` | work → work | Issue link of type "blocks" or "is blocking" | target issue record |
| `ownedBy` | work → person | Assignee present | issue record |
| `parentOf` | work → work | Parent link | parent issue record |

Rules for edges:

- Edge id is `{from}|{type}|{to}`. Re-seeing an edge updates `lastSeenAt`, never
  duplicates.
- Removing a link sets `validTo`; the row is kept. A re-added link creates a new
  row with a new `validFrom` (validity window, from the Phase 0.5 decision).
- An edge is stored only if both endpoint records exist. A missing endpoint
  creates a `brokenLink` candidate and no edge.
- Walk bound: depth 2, at most 200 nodes visited, 1,000 edges read. Richer walks
  are a later decision backed by measurement.

## 11. Gap rules (v1)

Five rules. Each is a pure function: `(input) -> Gap | null`. No I/O, no clock
inside; time comes from the input. Thresholds live in `policy.ts`.

| ID | Gap type | Condition | Severity | Evidence (min) |
|---|---|---|---|---|
| `outdatedDocument` | `outdatedDocument` | A `documentsWorkItem` page has `sourceUpdatedAt` later than the issue's `sourceUpdatedAt` by ≥ 60 s, and the page `contentHash` differs from the hash recorded at the issue's last ingest. | medium | page + issue |
| `missingDocument` | `missingDocument` | The issue carries the label `ci:needs-spec`, and it has no `documentsWorkItem` page, and the description links to none. Label only: no project policy in the slice. | high | issue |
| `brokenLink` | `missingDocument` | The issue links to a page URL that resolves to a numeric id, and the page read returns 404. | medium | issue + link record |
| `closedDependency` | `brokenDependency` | A `dependsOn` target is in statusCategory `done`, this issue is not done, and this issue was last updated before the target's last update. | medium | this issue + target issue |
| `noOwner` | `noOwner` | Assignee is null, statusCategory is not `done`, and the issue type is not Epic. | low | issue |

False-positive guards, applied before a gap is stored:

1. A 403 or 401 read is **not** a broken link. It is `unverifiable`, no gap.
   This prevents a permission boundary from looking like a content problem.
2. `outdatedDocument` needs both timestamps and both hashes. Missing data →
   `unknown`, no gap.
3. `missingDocument` needs an explicit policy. Without a policy row, the label
   `ci:needs-spec` is the only trigger. No guessing from issue type names.
4. `closedDependency` ignores targets that are done *and* whose own last update
   is older than the issue's creation, unless the issue is still open and was
   edited after — in that case, report but set severity `low`.
5. Every rule output is sorted by `(severity, gapType, evidenceId)` so the
   assessment is stable.
6. Comparisons use source timestamps only. The app clock sets `detectedAt` and
   `computedAt`, and nothing else.
7. A record with `bodyState: "bodyUnavailable"` excludes `outdatedDocument` and
   forces coverage `unknown`. An empty body must never look unchanged.

Assessment:

```ts
{ state: "ready" | "gapsFound" | "unknown",
  gapIds: string[],        // sorted
  score: number,           // 1.0 - penalty; fixed table, no learning
  computedAt: string,
  computedBy: "rules",
  ruleVersion: "v1",
  coverage: { sourcesRead: number, sourcesUnreadable: number, truncated: boolean } }
```

`state` is `unknown` when any required source could not be read, or when the
issue was never ingested. `score` penalty: high 0.35, medium 0.2, low 0.1,
floored at 0. No feedback, no AI. `coverage` makes partial data visible.

## 12. Context change propagation

Pipeline for one event. Same code for trigger and sweep.

```text
1. Receive event (Jira / Confluence / sweep finding)
2. Normalise -> Signal{sourceId, eventType, contentHash?, receivedAt}
3. idempotencyKey = sourceId:contentHash:eventType
   exists? -> stop (no work, no write)
4. Hydrate source entity id ("page:12345" or "jira:PROJ-42")
5. Walk the graph in reverse from that entity, depth <= 2,
   allowed edges: documentsWorkItem, mentions, dependsOn, blocks, parentOf
6. For each affected work item (cap 50): re-run the 5 rules
7. Diff: new gaps, changed gaps, resolved gaps
   - new      -> store, link evidence
   - changed  -> store new row, set supersededById on the old row
   - resolved -> set resolvedAt (keep the row)
8. Recompute Assessment per work item; write it
9. Write AuditRecord per affected item and one ImpactReport
10. Mark signal processed
```

Rules:

- **Idempotent.** Replaying a signal is a no-op (step 3). The same page edit
  delivered twice must leave storage unchanged.
- **Bounded.** Depth 2, 50 affected items, 20 s per invocation. When the cap is
  hit, finish the first 50 in deterministic order, write
  `impact.truncated = true`, and let the sweep continue from a cursor.
- **Fallible, not silent.** Any error writes
  `Signal.status = failedDeadLetter` with a capped message. The sweep retries
  dead letters up to 3 times, then leaves them for inspection.
- **No user data in trigger logs.** Log ids, counts and timings only.
- **No writes outward.** Propagation writes only to Forge storage.

## 13. Impact analysis

An `ImpactReport` is the answer to "what did this change touch, and why".

```ts
interface ImpactStep {
  fromId: string; toId: string; edgeType: string;
  edgeEvidenceId: string;          // why this step exists
}
interface ImpactReport {
  id: string;                 // imp:{signalId}
  signalId: string;
  triggerSourceId: string;    // page:12345 or jira:PROJ-42
  triggerTitle: string;
  triggerUpdatedAt: string;
  affectedWorkItemIds: string[];
  paths: ImpactStep[];        // one chain per affected item
  gapsCreated: number;
  gapsResolved: number;
  truncated: boolean;
  computedAt: string;
  ruleVersion: string;
}
```

Every path step names the edge and the record that proves the edge. So the UI can
say: "PROJ-42 is affected because its specification page (P-100) links to
PROJ-42, and P-100 changed at 10:04."

Impact is descriptive. It never edits Jira, never notifies, never ranks people.

## 14. Scheduled reconciliation (fallback)

One `scheduledTrigger` at `hour`. Also runnable on demand by a resolver for a
single issue.

Each run:

1. Read `sweep:cursor` from KVS. Take the next 25 sources by `lastSeenAt`,
   oldest first.
2. For each source, one app-identity read of version/timestamp. Compare with
   stored `snapshotVersion` and `sourceUpdatedAt`.
3. Drift found → create a `polledNoChange`-style signal with the new hash and
   send it through the same propagation pipeline.
4. Source gone (404) → mark record `deleted`, close gaps.
5. Retry dead-letter signals (max 3 attempts, backoff by run count).
6. Write the new cursor. Write one summary audit row: sources checked, drift,
   dead letters, duration.
7. Stop at 20 s even if the batch is not finished; the cursor makes the next run
   continue.

Why hourly is enough: trigger delivery can lag up to 3 minutes, but no finding
depends on speed. The sweep exists for missed or failed deliveries, not for
latency. `fiveMinute` is available if a demo needs it; turn it on only after a
measurement shows the hourly sweep misses changes.

## 15. Delivery contract (panel and global page)

Two resolvers. Both validate input, both re-check permissions, both are
`asUser()`.

```ts
getIssueContext({ issueKey }) -> {
  issue: { key, summary, url, updatedAt } | null,
  assessment: Assessment | null,
  gaps: Array<{
    id, gapType, severity, explanation,            // rule-generated text only
    ruleId, ruleVersion, detectedAt,
    evidence: Array<{
      sourceId, kind, title, url, sourceUpdatedAt,
      excerpt?: string, excerptSource?: "asUser" | "asApp"
    }>
  }>,
  hiddenGapCount: number,
  coverage: { sourcesRead, sourcesUnreadable, truncated },
  identityMode: "asUser",
  checkedAt: string
}
```

```ts
getRecentImpacts({ limit }) -> {
  impacts: Array<{ id, triggerTitle, triggerUrl, triggerUpdatedAt,
                   affected: Array<{ key, summary, url, gapCount }>,
                   truncated }>,
  identityMode: "asUser",
  checkedAt: string
}
```

UI states, with no invented data:

- **Loading.** No claim.
- **Unknown.** "CI has not checked this issue yet" plus a Check now button.
- **Ready.** "No gaps found", coverage line, last checked.
- **Gaps found.** Ordered by severity. Each gap shows rule id, explanation,
  evidence links with source timestamps, and one line "why this matters".
- **Degraded.** "Partly checked" when `sourcesUnreadable > 0`; list nothing the
  app could not verify.
- **Hidden.** "Some findings are not visible to you." Count only.

Panel read budget: 15 s soft target, 20 s hard limit. If the budget is hit,
return what is verified and set `truncated`, never a half-verified gap.

## 16. Build order

Each step is a shippable checkpoint with its own exit check. Build in this order,
not engine by engine.

| Step | Work | Exit check |
|---|---|---|
| 2.1 | `core/types.ts`, `core/hooks.ts`, `core/versioning.ts`, `core/adf.ts`, `adapters/store.ts`, audit | Unit tests for hash stability and ADF text/links. Store round-trip test with a fake backend. |
| 2.2 | `adapters/jiraRead.ts` + `getIssueContext` returning issue + assessment `unknown` | Panel shows the real issue and "not checked yet" on the test site. |
| 2.3 | `core/graph.ts` + entity/edge persistence from issue links and remote links | Graph test: 5 fixtures → exact node/edge sets, stable order, no duplicates. |
| 2.4 | `adapters/confluenceRead.ts` + link discovery + page ingest under P1/P5/P6 | Panel shows a linked page as evidence with title, URL, version, user-verified excerpt. Second user sees no excerpt. |
| 2.5 | `core/rules/*` + `core/assess.ts` + gap persistence + UI gap list | AC3: a stale page produces `outdatedDocument` with page evidence. Determinism test on fixtures. |
| 2.6 | `core/propagate.ts`, `triggers/page.ts`, `triggers/jira.ts`, `core/impact.ts` | AC4: edit the page, get an impact report naming the issue within 3 min. Replay the event: no change. |
| 2.7 | `scheduled/reconcile.ts` + dead-letter retry + cursor | Sweep finds a change made with triggers disabled. Cursor advances. |
| 2.8 | Global page impact list + degraded/hidden UI states + audit review | AC1–AC7 checklist passes on the test site (see `TASK_2_TEST_PLAN.md`). |

Cut order if time runs out: 2.7, then the global page list, then `brokenLink`.
Never cut: 2.1–2.6, the permission re-check, or evidence.

## 17. Defaults

```ts
export const POLICY_V1 = {
  ruleVersion: "v1",
  staleDocumentThresholdMs: 60_000,   // small, to avoid equal-timestamp noise
  maxIssueLinks: 50,
  maxPagesPerIssue: 10,
  maxPropagationDepth: 2,
  maxAffectedWorkItems: 50,
  maxGraphNodes: 200,
  sweepBatchSize: 25,
  deadLetterMaxAttempts: 3,
  maxValueBytes: 245_760,             // 240 KiB, current Forge limit
  retention: { signalsDays: 30, impactsDays: 90, auditDays: 180 },
  resolverBudgetMs: 20_000,
  excerptChars: 500,
  titleChars: 200,
  explanationChars: 400,
};
```

All values in one exported object. Tests import it; nothing hardcodes them.

## 18. Decisions that need your approval before build

1. **Scope set — APPROVED (Option A).** `read:confluence-content.summary` +
   `read:page:confluence` + `storage:app` added to `read:jira-work`.
   `search:confluence` is not requested. Lint and a live page read still have to
   confirm the body scope; the classic fallback is `read:confluence-content.all`.
2. **Candidate findings.** Stored gaps are candidates; the panel re-verifies
   visibility per user. If you prefer "store only per-user results", storage cost
   rises and the sweep cannot precompute. Recommendation: keep candidates.
3. **Hourly sweep.** Not `fiveMinute`. Recommendation: hourly, measure, adjust.
4. **Document requirement policy.** `missingDocument` needs an explicit opt-in
   (label or project policy). Recommendation: label only in the slice, policy UI
   later.
5. **No "mark reviewed" action.** Reviewing would need a write. The slice reports
   "the page is newer than the issue" and lets the user judge. Recommendation:
   accept the extra honesty.

## 19. Done means

- Panel on a real issue shows assessed context with evidence, or an honest
  `unknown`.
- A page edit produces an impact report naming the affected issue.
- Disabling triggers still converges through the sweep.
- The same signal twice changes nothing.
- A user without page access sees no page title, excerpt or link.
- No LLM call exists in the package.
