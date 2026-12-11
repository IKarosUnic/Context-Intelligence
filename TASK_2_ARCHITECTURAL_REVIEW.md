# Task 2 Architectural Review

Date: 10 Dec 2026. Reviewer role: architecture and delivery. **Review only. No
code, manifest or permission was changed.**

Inputs: the ten documents named in your brief, plus four official Atlassian pages
read today (cited in `TASK_2_SECURITY_REVIEW.md`).

**Overall recommendation: APPROVE the slice with five modifications.** Four of the
five decisions are sound. Decision 1 (scope set) is **not** safe as written: the
chosen Confluence scope cannot read a page body. The slice also has two hidden
dependencies that will stop a live demo: the app must be installed in **both**
Jira and Confluence, and the panel only appears for users who can **edit** the
issue. Details below.

## 1. Method and limits of this review

| Item | Status |
|---|---|
| Claude agent | **Not available** in this environment. |
| Codex agent | **Not available** in this environment. |
| Antigravity agent | **Not available** in this environment. |
| Available sub-reviewer | `researcher-web`, used twice with separate, non-overlapping questions (Confluence scopes; retention + permission checks). |
| Files changed by reviewers | None. All three reviewers were read-only. |

So Part 5 of your brief cannot be met as written. I did not simulate it. What I
did instead: two independent web-research passes, then I checked every claim that
would change a decision against the primary Atlassian page myself. One researcher
claim was wrong in its reading and is recorded as a disagreement in Section 6.

## 2. The slice in review

```text
Panel (asUser) -> ingest issue -> graph -> linked pages (asUser)
   -> hashes + evidence -> 5 rules -> gaps -> assessment
Page edit (trigger, as app) -> signal -> reverse walk -> affected issues
   -> re-run rules -> impact report -> global page (asUser, filtered)
Hourly sweep (as app) -> drift -> same pipeline
```

This is the right shape. It exercises all six layers once, in the order a user
meets them. It keeps the deterministic core pure. It never writes to Jira or
Confluence. Nothing in the slice needs an LLM, an external service, or a new
dependency.

## 3. Decision-by-decision review

### D1 — Scope set

**Original decision (Section 18.1):** "`read:confluence-content.summary` +
`search:confluence` + `storage:app` added to `read:jira-work`. Possible body scope
pending lint (Section 3)."

**What it implies technically.** Four scopes, one function module, two product
triggers. The spec text also says page body text is read with
`body-format=storage` and hashed. Those two statements do not fit together.

**The problem, with evidence.** Atlassian defines
`read:confluence-content.summary` as "Read a summary of the content, which is the
content without expansions". A page body is an expansion. The v2 page endpoint
lists `read:page:confluence` ("View page content") as its scope. And the
Confluence events page says page events require `read:confluence-content.summary`.
So:

- the trigger needs `read:confluence-content.summary`;
- the body needs `read:page:confluence` (or the classic
  `read:confluence-content.all`).

With the scope set as written, pages would likely return metadata without a body.
Then `contentHash` covers no text, `outdatedDocument` cannot work, and step 2.4
fails on a real site. This is the single most important finding of this review.

**Advantages of the intended design.** Least privilege, one reason per scope,
read-only, no egress, no write scope. All still true.

**Disadvantages / risks.** Body text is the most sensitive data the app touches.
Reading it widens the permission surface and the leak surface. `search:confluence`
is requested for one narrow job (confirming a page after a 404), which does not
justify a scope.

**Security and governance.** A body scope means page text enters app storage.
That makes rules P5/P6 (excerpt only from `asUser`, cache keyed by account) load
bearing, not optional. It also makes the "no text from `asApp` reads" rule
mandatory.

**Complexity and delivery risk.** Adding one scope is cheap. Leaving the mismatch
in place is expensive: it fails late, at step 2.4, after the graph is built.

**Necessary for the MVP?** Yes. Without body text there is no "outdated document"
gap, and that gap is acceptance criterion 3.

**Recommendation: APPROVE WITH MODIFICATIONS.**

Modifications:

1. Add `read:page:confluence` for the page body (v2 page read). If lint or a live
   call rejects the granular scope, fall back to `read:confluence-content.all`
   and record which one works.
2. Keep `read:confluence-content.summary`: the Confluence page triggers require it.
3. **Remove `search:confluence` and the CQL confirmation step** from the slice.
   On a 404, the slice reports `brokenLink`. No search needed. One less scope,
   one less code path, one less permission to justify.
4. Keep `storage:app` and `read:jira-work`.
5. Final set: `read:jira-work`, `read:confluence-content.summary`,
   `read:page:confluence` (or the classic fallback), `storage:app`. Four scopes,
   four stated reasons.

### D2 — Candidate findings, re-verified at delivery

**Original decision (18.2):** stored gaps are candidates; the panel re-verifies
visibility per user; the alternative (store only per-user results) was rejected
because storage cost rises and the sweep could not precompute.

**Technical implications.** The graph, gaps and assessments are tenant-wide facts
derived mostly from app-identity reads. The visible result is computed per user at
read time. This is the only design that fits Forge: event handlers have no user
context, so the app cannot know "who should see this" when it ingests.

**Evidence for that constraint (documented):** event-handling code runs under the
app system user, not an interactive user; scheduled triggers run without a user
context; `asUser(accountId)` needs `allowImpersonation: true`. Impersonation is
scope-specific and does not bypass the impersonated user's access.

**Advantages.** Sweep can precompute; triggers stay simple; one stored truth; the
permission check happens where the identity is known and trusted.

**Disadvantages.** Every read pays for verification. A gap can exist and never be
seen (correct, but must be counted honestly). The stored rows are "facts about
content the app can see", not "facts a given user may see" — easy to misuse later.

**Security.** This decision is the correct one, but the spec allows
`excerptSource: "asApp"` and stores app-fetched text. That is an unnecessary leak
class: the tag is a promise that every future read path honours it. Remove the
class instead.

**Complexity.** Moderate: one verification function, one cache key rule, one count.

**Necessary?** Yes.

**Recommendation: APPROVE WITH MODIFICATIONS.**

1. Never store user-visible text from an `asApp` read. Store ids, timestamps,
   hashes and versions only. Drop `excerptSource` and the `"asApp"` value.
   Title also becomes nullable and is set only from an `asUser` read.
2. The authoritative delivery check stays the `asUser` content read. The
   documented `authorize().onConfluenceContent(id).canRead()` may be used as an
   extra check, but never as the only one: its behaviour inside a resolver is not
   documented, and `onJiraIssue` has no `canRead` method at all.
3. Add one rule: the delivery response may contain a gap only if every evidence
   item was verified in this request. Otherwise drop the gap and count it.

### D3 — Hourly sweep, not five-minute

**Original decision (18.3):** `interval: hour`; measure before changing.

**Technical implications.** One app-identity invocation per hour per installation,
25 sources per run, cursor in KVS, dead-letter retry. Triggers may lag up to
3 minutes, so the sweep is a correctness backstop, not a latency feature.

**Advantages.** Cheap (12× fewer runs than five-minute), simple, and it proves the
"we do not depend on events" claim in the demo. The cursor keeps each run inside
the invocation budget.

**Disadvantages.** A missed event can take up to ~1 hour to appear. In a live demo
that looks like a bug unless the UI shows "last checked".

**Security.** The sweep reads broadly as the app. Broad app reads are the largest
data-collection surface in the slice. It must stay bounded, must not store text,
and must not become a site crawl (the spec already limits it to known sources —
keep that limit explicit). Scheduled-trigger specific limits are documented on a
separate limits page that I did not read today; treat run-duration caps as a live
check.

**Complexity.** Low to moderate: cursor plus retry plus one audit row.

**Necessary?** For the "delayed events" requirement, yes. For the demo alone, a
manual "Check now" path would be enough.

**Recommendation: APPROVE WITH MODIFICATIONS.**

1. Keep `hour`.
2. Add a bounded on-demand reconciliation for the **open issue only**, as the
   user, in the resolver. This gives the demo a deterministic "check now" and does
   not depend on the sweep.
3. Cap the sweep to sources already known to the app. No discovery from the
   sweep.
4. Log counts and ids only, never text.

### D4 — Label-only document requirement

**Original decision (18.4):** `missingDocument` needs an explicit opt-in; label
`ci:needs-spec` in the slice; project policy UI later.

**Technical implications.** Without an opt-in, "this issue needs a design
document" is an opinion, and every opinion is a false positive. The label is a
deterministic, auditable, user-controlled fact.

**Advantages.** No policy UI, no settings storage, no extra entity, no guessing.
A judge can reproduce it by adding a label. It also keeps `missingDocument` from
firing on every issue in the site.

**Disadvantages.** Requires a manual label on each issue. Judges may not add one,
so the demo must seed it. It hides the "policy" story that the roadmap promised.

**Security.** None. A label is public to the project; using it as a requirement
marker reveals nothing new.

**Complexity.** Lowest of all five decisions.

**Necessary?** Yes, in some form. A rule with no opt-in is not defensible.

**Recommendation: APPROVE WITH MODIFICATIONS.**

1. Label only. **Delete the project-policy path and the `ci-requirement` stored
   entity** from the slice. Derive the requirement from the label at rule time.
   Fewer entities also protects the 20-entity-type cap.
2. Keep the policy UI as a Task 3 item, not Task 2.

### D5 — No "mark reviewed" action

**Original decision (18.5):** no review write in the slice; report "the page is
newer than the issue" and let the user judge.

**Technical implications.** Any "reviewed" state needs a write (Jira field,
comment, or app storage). App-storage "acknowledged version" is possible without
a Jira write scope, but it adds an entity, a UI action, an audit path, and a new
permission question: who may acknowledge for a team?

**Advantages.** No write scope, no write action, no human-approval flow, no
"the AI changed my ticket" risk. The gap is honest: a fact plus two timestamps.

**Disadvantages.** Gaps reopen on every page edit and cannot be dismissed, so the
list can feel noisy. Judges may expect a dismiss button.

**Security.** Read-only is the strongest security position for a hackathon app.
Skipping the write also keeps the "human approval for consequential actions"
constraint trivially satisfied.

**Complexity.** Zero now; medium later (ack needs identity, scope, audit, UX).

**Necessary?** No. It is a deliberate omission, not a gap.

**Recommendation: APPROVE.**

Keep the omission. Add UI copy that never implies the user reviewed or fixed
anything. If a dismiss control is wanted for the demo, defer it to Task 3 as an
app-storage-only acknowledgement with explicit "does not change Jira" copy.

## 4. Slice review (Part 3)

### 4.1 Coverage of the ten required demonstrations

| # | Requirement | Covered by | Verdict |
|---|---|---|---|
| 1 | Jira issue ingestion | 2.2, tests V1–V7, K1 | Adequate |
| 2 | Confluence page ingestion | 2.4 | **At risk:** D1 scope mismatch |
| 3 | Issue ↔ document association | 2.3, G1–G5 | Adequate, but depends on remote links existing |
| 4 | Evidence provenance | 2.1, 2.5, R16, I2 | Adequate |
| 5 | Deterministic gap detection | 2.5, R1–R17 | Adequate |
| 6 | Version tracking and hashes | 2.1, V1–V7 | Adequate |
| 7 | Change propagation | 2.6, P1–P8 | Adequate |
| 8 | Impact paths | 2.6, I1–I3 | Adequate |
| 9 | Permission-aware delivery | P1–P10, X1–X10 | **At risk:** see 4.2 |
| 10 | Scheduled reconciliation | 2.7 | Adequate, but last in cut order |

### 4.2 Missing acceptance criteria

These are not in the spec. Each one can fail a live demo. Add them before build.

1. **Multi-product install.** A Forge app installed only in Jira does not
   automatically receive, or have access to, Confluence data. The Confluence page
   trigger and the page read must be proven on a **Confluence-installed** copy of
   the app. The slice has no step for this, and step 2.4 says "panel shows a
   linked page". Add: install in both products, then prove a page event reaches
   the handler. This is the #1 hidden dependency.
2. **Panel permission for the test user.** The issue panel button is visible only
   to users who can **edit** the issue. Test plan Section 6 assumes user B "can
   read PROJ-42". If B cannot edit it, B never sees the panel, and AC6 cannot be
   demonstrated. Add: B must be able to edit `PROJ-42` but not read `P-100`.
3. **Deletion.** Issue deleted and page deleted events are not tested anywhere,
   yet DATA_MODEL invariant 4 and the retention rules depend on them. Add P9:
   deleted source → gaps resolved, rows kept, no display.
4. **Clock discipline.** Rule comparisons must use source timestamps, never the
   app clock (except `detectedAt`). Add an explicit test: change the injected
   clock, keep source timestamps, expect an identical rule decision.
5. **Gap resolution by edit.** AC3 covers "gap appears". Nothing covers "gap
   disappears when the issue is updated after the page". Add R18 and a live step.
6. **Degraded state on a denied page.** A 403 must show "partly checked", never a
   gap, never an empty page. R9 covers the rule; no live step checks the UI.
7. **Body scope failure mode.** If the body is missing but metadata arrives, the
   app must mark the record `bodyUnavailable` and set `unknown` coverage. Not in
   the spec.
8. **No-write proof.** A static check that the package contains no non-GET
   request. Add to the gate.
9. **Retention path.** TTL for impacts and signals, and the behaviour at
   uninstall, are not in the slice. Add one sweep step and one paragraph in the
   submission notes.
10. **Single-browser statement.** The slice shows a Custom UI iframe. State which
    browser was used; do not claim cross-browser support.

### 4.3 Unnecessary complexity in the slice

| Item | Why it can go |
|---|---|
| `ci-requirement` entity | With D4 label-only, the requirement is derivable. Removes one entity type and one write path. |
| `mentions` edge (text scan) | Scope creep, false positives, and it needs body text that may be missing. Defer to Task 3. |
| `blocks` edge | No rule uses it. Keep the derivation only if `closedDependency` reads both directions; otherwise drop and use `dependsOn`. |
| CQL confirmation after 404 | One scope for one edge case. Drop. |
| `search:confluence` scope | Follows from the row above. |
| `excerptSource: "asApp"` | A promise tag where a hard rule is better. Drop the value. |
| `ci-entity` as a second node table | It duplicates `ci-source` one-to-one. Keep it (graph needs node identity separate from source), but do not store titles twice. |

### 4.4 Hidden dependencies

1. **Two product installs** (4.2.1). Blocking.
2. **Edit permission for panel test users** (4.2.2). Blocking for AC6.
3. **Body scope** (D1). Blocking for AC3.
4. **Remote links must exist** for issue ↔ page association. If the demo issue
   has no remote link, step 2.4 has no page to show. Seed the link, or accept
   ADF links as the second path (already in the spec) and prove it.
5. **Custom Entity Store: 20 entity types per app**, 7 indexes and 50 attributes
   per entity, 240 KiB per object, 100 conditions per query. The spec uses 9
   types, which fits, but every new entity type now has a cost. The spec's
   "128 KiB" figure is out of date; current documentation says **240 KiB**.
6. **Query page size:** 10 values by default, up to 100 per page, cursor for the
   rest. Rules that read many gaps must page, not assume one page.
7. **Trigger latency up to 3 min** (already known) plus possible event loss.
8. **`forge lint` and body scope:** the granular scope may not be accepted by
   lint; the classic fallback must be ready.

## 5. Architectural constraints check (Part 4)

| # | Constraint | Verdict | Note |
|---|---|---|---|
| 1 | Forge is the only integration layer | **Holds** | No fetch to non-Atlassian hosts; no egress permission. |
| 2 | Deterministic core works without an LLM | **Holds** | `core/` has no `@forge/*` and no model call. Verified today: no `@forge/llm` in `src/`. |
| 3 | Graph is not the source of truth | **Holds** | Rows are authoritative; the graph is a derived index over them. Wording in the spec should say "derived index", not "the graph". |
| 4 | Every finding has traceable evidence | **Holds**, with one fix | Add the "verified in this request" rule (D2.3); otherwise a stored evidence id can be shown after the user lost access. |
| 5 | Permission boundaries enforced | **At risk** | D1 scope error and the two install/permission gaps in 4.2. Fix before build. |
| 6 | No mandatory paid AI APIs | **Holds** | No LLM dependency. |
| 7 | No external backend unless proven necessary | **Holds** | Nothing in the slice needs one. |
| 8 | No Graphiti/Cognee in this milestone | **Holds** | Neither appears in spec, tests or manifest. |
| 9 | No unnecessary dependencies | **Holds** | Task 2 adds no npm package. The removed items (Section 4.3) reduce surface further. |
| 10 | Readiness + propagation remain differentiators | **Holds** | The slice demonstrates both; the demo script must show propagation explicitly, not only the panel. |

## 6. Disagreements recorded (not silently resolved)

| # | Source | Claim | Resolution |
|---|---|---|---|
| 1 | Researcher sub-review | "Custom Entity Store: maximum 20 entities per app" | **Corrected.** The limit table sits under entity *definitions* (names, attributes, indexes). It is 20 entity **types**, not 20 records. Primary page read to confirm. |
| 2 | Researcher sub-review | Cannot verify that `forge lint` enforces scope-per-event | **Accepted as uncertain.** Atlassian documents the required event scope, not lint enforcement. Plan for both outcomes. |
| 3 | This review vs `TASK_2_IMPLEMENTATION_SPEC.md` | Spec says page body is readable with `read:confluence-content.summary` | **Spec is wrong.** Summary excludes expansions. Body needs `read:page:confluence` or the classic all-content scope. |
| 4 | Spec vs current limits page | Spec says "values up to 128 KiB" | **Spec is out of date.** Current limit is 240 KiB per value; 500-char keys. Update the spec text and test K6. |
| 5 | Spec vs events doc | Spec implies trigger handlers can read as a user | **Needs care.** Handlers run as the app. `asUser(accountId)` needs `allowImpersonation: true`. The slice correctly uses app reads in handlers; keep it that way. |

## 7. Delivery risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Body scope wrong at step 2.4 | High if D1 unchanged | AC3 fails | D1 modification; test the body read on day 1 of build |
| Confluence triggers never fire (app not installed in Confluence) | Medium-high | AC4 fails live | Two-product install as an explicit step and acceptance criterion |
| AC6 unprovable because test user cannot see the panel | Medium | AC6 fails | Give user B edit permission on the issue |
| Lint rejects a granular scope | Low-medium | Deploy blocked | Classic fallback scope documented |
| Sweep cut for time | Medium | Delayed-event claim unproven | Keep the on-demand reconcile; say "hourly" only if shipped |
| Storage overrun from text excerpts | Low | Writes fail | 500-char cap, no app-read text, TTL |
| Two-user demo set-up left to the last day | Medium | AC6 unproven | Set up users on day 8 |

## 8. Verdict

The architecture is sound and matches the approved Phase 0 and Phase 0.5
decisions. The slice is the right size. The permission model is the right model.
The changes needed are narrow and all in one direction: fewer scopes, fewer
stored text fields, fewer entities, and two explicit install/permission steps.

Do not start step 2.1 until the D1 scope change and the two live prerequisites
(two-product install, edit permission for the test user) are accepted, because
all three change what a "passing" step 2.4 means.

Approval choices are in `TASK_2_DECISION_MATRIX.md`, Section
"HUMAN APPROVAL REQUIRED". Exact deltas are in `TASK_2_APPROVED_SPEC.md`.
