# Task 2 — Step 2.7 Design: Reconciliation, Retention and Retry

Date: 10 Dec 2026. Status: **DESIGN ONLY**. No code, no `scheduledTrigger`
module and no manifest change is included. Implementation needs approval.

This design follows the approved baseline in
`TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` section 10.

## 1. Purpose and non-goals

The sweep does three things inside one installation:

1. Retries product signals that failed and were stored as `pending`.
2. Deletes rows that are past their retention period.
3. Leaves one audit record per run, with counts only.

It does not do these things:

- It does not crawl Jira or Confluence. It does not list issues or spaces.
- It does not read or write another installation.
- It does not send a notification to a user.
- It does not represent a user. It never calls `asUser(accountId)` or
  `asUser()`.
- It does not deliver or refresh a panel answer. The panel re-reads on every
  open, as it does today.
- It does not make a cross-product claim. A Jira-side sweep has no page rows and
  no page events.

## 2. Platform rules that shape the design

- A scheduled trigger runs **without user context**. It has no account id, no
  user token and no user consent.
- **Forge does not retry a failed invocation.** If a scheduled run throws, that
  run is lost. The next scheduled run is the only retry.
- The run is bounded. It must not assume that it can finish all work in one
  invocation.
- A retry that reads product data can use the app identity only, because no user
  is present. Such a read is an app read, not a user read.
- Every product data access that needs a **user** grant stays in a user-context
  request flow (the issue panel). The sweep never does it.
- Intervals are `fiveMinute`, `hour`, `day`, `week`. The design proposes `hour`.
  This is a design choice, not a measurement.

## 3. Responsibilities: allowed and forbidden

| Action | Allowed in the sweep? | Reason |
|---|---|---|
| Read a stored `pending` signal | Yes | Installation-local state |
| Re-read its source as the app, no text stored | Yes | Same rule as the step 2.6 trigger |
| Write impact and gap rows for that source | Yes | Same deterministic pipeline |
| Delete expired signal, impact and audit rows | Yes | Retention |
| Call `asUser()` or `asUser(accountId)` | **No** | No user context; must not pretend |
| Call `asApp()` on the other product's API | **No** | Installation-local scope; not needed |
| Enumerate issues or pages | **No** | No crawl; no unbounded work |
| Return a title, excerpt or body | **No** | P5: an app read stores no text |
| Mark a gap resolved without seeing its document | **No** | Coverage gap, not evidence |
| Change a user's assessment | **No** | Only a user read can assert one |

## 4. Proposed modules

```text
src/scheduled/sweep.ts          orchestration: lease -> retry -> retention -> audit
src/adapters/sweepAdapter.ts    Forge binding: scheduledTrigger handler, app reads
src/core/lease.ts               pure lease decision logic (acquire, take over, release)
src/core/retention.ts           pure "which row is expired" rules
src/core/backoff.ts             pure delay and terminal-code rules
src/adapters/repositories.ts    add signals.listPending, leases.*, retention deletes
```

`src/core/*` stays pure and testable with a fake clock and a fake store. The
adapter is the only file that touches Forge.

## 5. Data model additions (needed at implementation)

| Addition | Shape | Why |
|---|---|---|
| `Signal.nextAttemptAt?: string` | ISO time | Backoff gate for the next retry |
| `Signal.lastAttemptAt?: string` | ISO time | Detect a run that stopped mid-way |
| `Signal.leaseRunId?: string` | string | Which run holds the row (optional trace) |
| `SignalStatus` gains `superseded` | terminal | Content changed before a retry; the newer signal replaces this one |
| Entity type `ci-lease` | one row per sweep window | Concurrency protection |
| `POLICY_V1.sweep` constants | see section 12 | One place for every threshold |

`ci-lease` is the ninth entity type. The limit is 20. The KVS key is
`ci-lease:sweep:{runWindow}`.

**A lease row:**

```text
{
  id: "lease:sweep:2026-12-10T09",
  cloudId: "<installation>",
  runWindow: "2026-12-10T09",
  ownerRunId: "run:<random>",
  acquiredAt: "<iso>",
  expiresAt: "<iso>"
}
```

## 6. Run sequence

```text
scheduledTrigger (interval hour)
  -> read installation cloudId from the function context
     no cloudId -> return NO_INSTALL_CONTEXT, write nothing
  -> runWindow = floor(now / interval)
  -> acquire lease for runWindow
     not acquired -> return alreadyRunning, write nothing
  -> retry: list pending signals that are due, oldest first, cap 25
     for each: terminal code -> dead-letter
               else -> run the existing pipeline for that source
               -> attempts + 1, set nextAttemptAt or terminal status
     stop when the time budget is used up; the rest wait for the next run
  -> retention: delete expired signals, impacts and audit rows, bounded
  -> release lease (only if this run still owns it)
  -> write one audit row: actor "scheduled", counts only
```

The order matters: retry before retention, so a signal that is due is never
deleted before its last chance. Retention only deletes terminal rows.

## 7. Leases and concurrency

KVS has no compare-and-swap. It has one atomic operation this design can use:
`set` with `keyPolicy: FAIL_IF_EXISTS`, wrapped as `putIfAbsent`.

**Acquire**

1. Compute `runWindow` from the interval and the current time.
2. Build the row with `expiresAt = now + leaseTtlMs`.
3. Call `putIfAbsent`. `true` means this run owns the sweep. `false` means
   another invocation owns it.

**Take over a stale lease**

1. Read the row. If `expiresAt >= now`, stop (`alreadyRunning`).
2. If it is expired, delete it, then call `putIfAbsent` again.
3. Two runs may both delete. Only one insert can win, because the insert is
   atomic. The loser stops.

**Release**

1. Read the row.
2. Delete it only if `ownerRunId` is this run's id. A takeover may have replaced
   it; this run must not delete the new owner's row.

**Lease duration**

`leaseTtlMs` must be longer than a normal bounded run and shorter than the
interval. Proposal: 5 minutes with an hourly interval. If a run hangs past the
lease, a second run may start and overlap. Overlap is safe because every write is
idempotent (section 9), but it can duplicate work. Measure the real run time
before you choose the value.

**No renewal.** The batch is small and the window is short. A renewal protocol
adds a write race for no gain in the MVP.

## 8. Retry policy

### 8.1 Eligibility

A signal is due when all are true:

- `status === "pending"`;
- `nextAttemptAt` is absent or `<= now`;
- `attempts < deadLetterMaxAttempts` (3).

Order: `nextAttemptAt` ascending, then `id` ascending, so the order is stable and
testable. Cap: `sweepBatchSize` (25) rows per run.

### 8.2 Terminal error codes

| Last error code | Sweep action | Reason |
|---|---|---|
| `READ_FORBIDDEN` | dead-letter at the first sweep, no re-read | An app read that is refused does not fix itself; no user is present |
| `READ_NOT_FOUND` | dead-letter, no re-read | The source is gone |
| `INVALID_PAYLOAD` | dead-letter, no re-read | Deterministic input problem |
| `READ_UNAVAILABLE` | retry with backoff | Transient |
| `STORAGE_UNAVAILABLE` | retry with backoff | Transient |
| `INTERNAL` | retry with backoff, then dead-letter | Unknown; bounded |

A terminal row moves to `failedDeadLetter` and keeps `lastErrorCode`. It is kept
for the retention period, so a support question can still be answered.

### 8.3 Backoff

```text
delay(attempt) = min(baseDelayMs * 2^(attempt - 1), maxDelayMs)
```

Proposal: `baseDelayMs = 1 hour`, `maxDelayMs = 6 hours`.

| Attempt that just failed | Next try after | With an hourly schedule |
|---|---|---|
| 1 | 1 hour | next run |
| 2 | 2 hours | the run after that |
| 3 | — | `failedDeadLetter` |

No random jitter in the MVP. The batch is capped at 25 rows and the schedule is
hourly, so load is already spread. Add jitter only if a measurement shows a
burst.

### 8.4 Attempt limit

One limit for the whole system: `deadLetterMaxAttempts = 3`, already in
`POLICY_V1`. The trigger path counts a failed delivery as attempt 1. The sweep
counts each retry. A row that reaches 3 without success becomes
`failedDeadLetter`. No fourth attempt.

### 8.5 Success and supersession

- Success: `status = "processed"`, `processedAt = now`, `lastErrorCode` cleared.
- The retry re-reads the source and recomputes the content hash. If the hash
  changed, the idempotency key changes, so this is a new signal. The old row
  becomes `superseded` with `supersededBySignalId` in the audit record. A new
  signal row is written by the normal pipeline. This is not a failure.
- If the new signal is inserted but the old row is not updated, the result is
  still correct: the old row expires by retention. The update is best effort, and
  it is written before the audit row.

## 9. Recovery of interrupted processing

**Principle:** a stopped run is not a special state. The next run repeats the
same idempotent steps.

| Crash point | State left behind | Next run |
|---|---|---|
| After the lease is taken | Stale lease row | Lease expires; the next run takes over |
| After the signal insert, before the source save | Pending signal, old source row | Re-read, versioned save; same hash is a no-op |
| Between gap writes | Some new gaps, some old | Same deterministic gap ids; the missing ones are written |
| After the impact save, before the signal is marked processed | Pending signal, one impact | Retry recomputes; `saveOnce` keeps one report |
| After the signal is processed, before the audit row | Processed signal, no audit | Re-run sees `processed` and skips; the audit gap stays. Accepted |
| During retention deletes | Some rows deleted | Delete is idempotent; a missing key is not an error |

Why a repeat is safe:

- source writes are versioned by content hash (`applySourceVersion`);
- signals are inserted by fingerprint, once (`putIfAbsent`);
- edges are upserted with observation windows;
- gap ids are deterministic, so a re-run rewrites the same ids;
- impact reports are written once per signal (`saveOnce`).

**One accepted duplicate:** the audit row has a generated id. A re-run after a
crash can write a second audit row for the same attempt. That is correct for an
append-only log of attempts. Do not deduplicate it.

**Detection:** no separate crash detector is needed. A pending row with no live
lease and `nextAttemptAt <= now` is due. `lastAttemptAt` is for diagnosis only.

## 10. Retention and deletion

| Row type | Keep for | Basis timestamp | Guard |
|---|---|---|---|
| `ci-signal` | 30 days | `processedAt`, else `receivedAt` | Only terminal rows (`processed`, `failedDeadLetter`, `superseded`) |
| `ci-impact` | 90 days | `computedAt` | None; the row holds ids and hashes only |
| `ci-audit` | 180 days | `at` | None |

Never deleted by the sweep:

- open gaps (`resolvedAt` and `supersededById` absent);
- resolved gaps (they are history; the current 30/90/180 policy does not cover
  them, and privacy review must approve any change);
- source rows, edges, entities and assessments;
- the lease row of a live run.

Deletion rules:

1. List with a key prefix, page size 100, maximum `maxListPages` (10) pages per
   row type per run.
2. Filter by the basis timestamp. Do not trust key order.
3. Delete at most `retentionDeleteBatch` (100) rows per type per run. The rest
   wait for the next run.
4. A delete of a missing key is not an error.
5. Counts go into the audit row. No id and no title goes into a log.

Do not use KVS `ttl` for these rows. A TTL cannot be removed when a signal
becomes due again, and TTL deletion is asynchronous and cannot be observed. Use
explicit deletes so the audit count is true at the time of the run.

Not verified: how soon a deleted KVS row stops appearing in a query. If a
deleted row still appears on the next run, the delete is repeated. That is
harmless, but the audit count can be lower than reality.

## 11. Idempotency and duplicate scheduled invocation

| Case | Protection | Result |
|---|---|---|
| Forge invokes the schedule twice for one window | Lease key includes `runWindow` | Second run returns `alreadyRunning`, writes nothing |
| Two runs overlap after a lease expiry | Every write is idempotent | Both may work; no duplicate signal, gap or impact |
| The same signal is retried twice | Fingerprint insert + deterministic ids | One signal, one impact, one gap set |
| The retry finds changed content | New idempotency key | New signal; old row `superseded` |
| A retention delete runs twice | Delete of a missing key is a no-op | No error |
| The audit row is written twice after a crash | Append-only by design | Two attempt records; accepted |

`alreadyRunning` writes no audit row and no storage row. The return value is
enough. This keeps a duplicate or a retry storm from filling storage.

## 12. Proposed policy constants

Add to `POLICY_V1.sweep` at implementation:

```text
interval: "hour"              // manifest scheduledTrigger
leaseTtlMs: 300_000           // 5 minutes; measure before you rely on it
batchSize: 25                 // reuse sweepBatchSize
retentionDeleteBatch: 100
maxListPages: 10              // reuse the existing value
baseDelayMs: 3_600_000        // 1 hour
maxDelayMs: 21_600_000        // 6 hours
timeBudgetMs: 15_000          // stop starting new work after this
```

`deadLetterMaxAttempts` (3), `retention` (30/90/180 days) and `maxListPages` (10)
already exist in `src/core/policy.ts`. Do not add a second copy.

## 13. Observability

One audit row per completed run:

```text
actor: "scheduled"
action: "sweep.run"
targetId: runWindow
counts (stored in the row, ids only): pendingScanned, retried, processed,
  deadLettered, superseded, signalsDeleted, impactsDeleted, auditDeleted,
  leaseTakenOver
```

No source id, no title, no excerpt and no error message text goes into a log or
an audit row. A run that cannot get the lease writes nothing. A run with no
installation context returns `NO_INSTALL_CONTEXT` and writes nothing.

## 14. Test plan (at implementation, fixtures only)

| # | Test | Method |
|---|---|---|
| 1 | A live lease makes a second run a no-op | Fake clock, fake store, two runs |
| 2 | An expired lease is taken over exactly once | Two runs, one expired row |
| 3 | A run that stops after the signal insert is completed by the next run | Inject a throw, then run again; assert one impact and one gap set |
| 4 | Backoff delays are 1h then 2h, and attempt 3 is terminal | Pure function, fixed times |
| 5 | A terminal code dead-letters without a re-read | Count read calls; assert 0 |
| 6 | Retention deletes an old terminal signal and keeps an open gap | Fixtures with fixed timestamps |
| 7 | Retention is bounded and resumes on the next run | 300 old rows, batch 100 |
| 8 | The sweep makes no user-context call | Dependencies injected; no `asUser` in the module |
| 9 | Duplicate invocation writes no second audit row | Two runs, same window |
| 10 | A retry with changed content supersedes the old signal | Two fixture versions |

## 15. Acceptance criteria for step 2.7

1. A scheduled run never calls `asUser` and never calls the other product.
2. Two invocations of one window cannot both process the batch.
3. A failed run leaves every row in a state that the next run can finish.
4. No retry exceeds 3 attempts.
5. Retention deletes only terminal rows that are past their period.
6. No open gap, source row or edge is deleted.
7. Every run writes at most one audit row with counts only.
8. The panel path is unchanged by 2.7.

## 16. Approvals needed before implementation

1. Add a `scheduledTrigger` module with `interval: hour` to `manifest.yml`.
2. Add `ci-lease` as a KVS row type.
3. Add `nextAttemptAt`, `lastAttemptAt` and `superseded` to the signal model.
4. Add the constants in section 12.
5. Confirm the retention periods and that resolved gaps are kept.
6. Confirm that Task 2.7 may start: the design is approved and the live read in
   `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` section 7 is verified, or is
   accepted as a written limitation.

Do not start Task 3.
