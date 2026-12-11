# Context Intelligence — Data Model

Phase 0. Storage: Forge Custom Entity Store for structured records, Key-Value Store for small fast lookups. Scope `storage:app`. Per-installation limits, verified 10 Dec 2026 against https://developer.atlassian.com/platform/forge/limits-kvs-ce (page updated 28 Sep 2026): 240 KiB per value, 500-character keys, 20 entity types per app, 7 indexes and 50 attributes per entity, 100 conditions per query, 1,000 RPS. All entities carry `cloudId` (installation) and timestamps. No entity stores a full document body; excerpts are capped in code.

Plain terms: an **entity** is one stored record. A **relationship** is a typed link between two entities. A **signal** is one observed fact from a source ("this page changed"). Evidence IDs let any finding be traced back to its source records.

## 1. Entities

### SourceRecord
One normalised item from Jira or Confluence. The raw source stays in Atlassian; CI stores a pointer plus a small fingerprint.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | `{kind}:{sourceId}` e.g. `jira:PROJ-42`, `page:12345` |
| kind | enum | `jiraIssue`, `confluencePage` (Bitbucket kinds reserved, unused in MVP) |
| sourceId / url | string | Atlassian ID and canonical URL for evidence links |
| title | string | capped length |
| contentHash | string | hash of normalised text; change detection |
| excerpt | string | capped (e.g. 500 chars); never instructions, always data |
| sourceUpdatedAt | datetime | from the source system |
| ingestedAt | datetime | when CI fetched it |
| etag/version | string optional | if the source provides one |

### ContextEntity
A node in the context graph. One SourceRecord normally maps to one ContextEntity.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | internal UUID |
| type | enum | `workItem`, `document`, `decision`, `person`, `team`, `objective` |
| sourceRef | string | SourceRecord id |
| title | string | |
| ownerAccountId | string optional | assignee/author as Atlassian account ID |
| status | string optional | e.g. issue status category |

### Relationship
A typed, directed edge. Stored as its own entity because edges need their own evidence and timestamps.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| fromId / toId | string | ContextEntity ids |
| type | enum | `dependsOn`, `blocks`, `linksTo`, `ownedBy`, `memberOf`, `documentsWorkItem`, `supersedes` (`mentions` is deferred to Task 3) |
| evidenceSourceId | string | where the link was seen (e.g. issue link record, page body link) |
| firstSeenAt / lastSeenAt | datetime | |

### ContextRequirement
What information a work item needs to be ready. Requirements come from rules, not from an LLM.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| workItemId | string | the entity that has the requirement |
| requirementType | enum | `linkedDocument`, `currentDependency`, `acceptanceCriteria`, `decisionRecord`, `ownerAssigned` |
| ruleId / ruleVersion | string | producing rule, for audit |
| satisfiedById | string optional | entity that satisfies it, if known |
| state | enum | `satisfied`, `missing`, `stale`, `unknown` |

### ContextGap
One concrete problem found by a rule. This is what the UI shows.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| workItemId | string | affected work item |
| gapType | enum | `missingDocument`, `outdatedDocument`, `staleDescription`, `brokenDependency`, `contradictionFlag` (contradiction detection is explain-only in MVP), `noOwner` |
| severity | enum | `low`, `medium`, `high` — set by rule code |
| evidenceIds | string[] | SourceRecord ids; **must be non-empty to display** |
| sourceChangedAt | datetime optional | for outdated-document gaps |
| detectedAt / resolvedAt | datetime | `resolvedAt` set when a later check passes |
| explanation | string | rule-generated text; AI text, if any, is stored separately |

### Signal
One observed change event entering the system.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | idempotency key: source id + content hash + event type |
| sourceId | string | |
| signalType | enum | `created`, `updated`, `deleted`, `assigned`, `polledNoChange` |
| payloadSummary | string | short, capped; no full bodies |
| receivedAt / processedAt | datetime | |
| status | enum | `pending`, `processed`, `failedDeadLetter` |

### Assessment
The readiness verdict for one work item at one moment. The panel reads assessments, not raw gaps.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| workItemId | string | |
| state | enum | `ready`, `gapsFound`, `unknown` — `unknown` when data is missing or stale |
| gapIds | string[] | |
| score | number 0..1 | deterministic score (see scoring in TECHNICAL_ARCHITECTURE.md) |
| computedAt | datetime | UI shows this as "last checked" |
| computedBy | enum | `rules`, `rules+aiSummary` |

### Delivery
One prepared message for one person or surface. In the MVP a delivery is an in-app finding, not an email or chat message.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| recipientAccountId | string optional | null for dashboard-only findings |
| surface | enum | `issuePanel`, `globalPage`, `rovoAnswer` |
| assessmentId / gapId | string | |
| state | enum | `pending`, `shown`, `dismissed` |
| shownAt / dismissedAt | datetime optional | |

### Feedback
| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| targetId | string | gap or assessment id |
| userAccountId | string | |
| verdict | enum | `useful`, `notRelevant`, `wrong` |
| reason | string optional | capped free text |
| createdAt | datetime | |

Feedback adjusts scores in code. It never edits evidence, gaps, or source records.

### AuditRecord
Append-only. One row per resolver read of restricted data, per agent action call, per rule run.

| Field | Type | Notes |
|---|---|---|
| id | string (key) | |
| actor | enum | `user`, `app`, `rovoAction`, `scheduled` |
| action | string | e.g. `gap.evaluate`, `rovo.getIssueContext` |
| targetId | string | |
| at | datetime | |

## 2. Relationships between entities

```text
SourceRecord 1--1 ContextEntity 1--n Relationship n--1 ContextEntity
WorkItem 1--n ContextRequirement 0--1 ContextEntity (satisfiedBy)
WorkItem 1--n ContextGap 1--n evidence SourceRecords
WorkItem 1--n Assessment 1--n ContextGaps
Signal 1--n ContextEntities (via propagation walk)
Delivery n--1 Assessment ; Feedback n--1 ContextGap
```

Indexes needed in Custom Entity Store: relationships by `fromId` and by `toId`; gaps by `workItemId` and by state; signals by status (dead-letter sweep). KVS holds small derived values only, such as per-issue last-assessment pointers if entity queries prove too slow — measure first.

## 3. Invariants

1. A gap with no evidence IDs is never stored as displayable and never shown.
2. `unknown` assessment is the default when ingestion has not run or has failed.
3. Reprocessing the same signal (same idempotency key) changes nothing.
4. Deleting a source (Jira issue deleted event) marks entities `deleted`; it never deletes audit history. A Confluence page deletion has no event: the stored page row keeps `deleted: false`, and a later 404 read can be reported as a broken link.
5. Scores are recomputed by code from stored facts; the AI layer cannot write a score.
