# Task 2 Decision Matrix

Date: 10 Dec 2026. Review only. No code, manifest or permission changed.

Sources: `TASK_2_ARCHITECTURAL_REVIEW.md`, `TASK_2_SECURITY_REVIEW.md`.
Evidence classes: DOC (official Atlassian page), LOCAL (this workspace), LINT
(needs `forge lint`), LIVE (needs an installed app), UNCERTAIN.

## 1. The five decisions

| Decision | Recommendation | Reason | Risk | Required action |
|---|---|---|---|---|
| **D1. Scope set** — `read:jira-work` + `read:confluence-content.summary` + `search:confluence` + `storage:app`; body scope "pending lint" | **APPROVE WITH MODIFICATIONS** | `read:confluence-content.summary` gives content **without expansions**, so it cannot read a page body (DOC). A body needs `read:page:confluence` or the classic `read:confluence-content.all`. The trigger still needs the summary scope. `search:confluence` exists only for a 404 confirmation that the slice does not need. | High: step 2.4 and AC3 fail late on a real site. Also widens the permission surface with a scope no core path needs. | (1) Add `read:page:confluence` for body text; classic `read:confluence-content.all` is the fallback if lint or a live call rejects the granular scope. (2) Keep `read:confluence-content.summary` for the page triggers. (3) Remove `search:confluence` and the CQL confirmation step. (4) Confirm with `forge lint` (LINT) and one live page read (LIVE) before any claim of body access. |
| **D2. Candidate findings, re-verified at delivery** | **APPROVE WITH MODIFICATIONS** | Event handlers run as the app system user and scheduled triggers have no user context (DOC). The app cannot know a user's visibility at ingest time, so stored findings must be candidates and the visible result must be computed per user. | Medium-high: a stored evidence id could be shown after the user lost access if verification is skipped or cached. Storing `asApp` text creates a leak class that every future read path must honour. | (1) Store **no** user-visible text from `asApp` reads: ids, timestamps, hashes, versions only. Drop `excerptSource: "asApp"`; make `title` nullable. (2) Keep the `asUser` read as the authoritative delivery check; `authorize().onConfluenceContent(id).canRead()` is an optional extra only (resolver behaviour is UNCERTAIN, and `onJiraIssue` has no `canRead`). (3) Show a gap only if every evidence item was verified **in this request**. (4) Never cache a permission result across accounts. |
| **D3. Hourly sweep, not five-minute** | **APPROVE WITH MODIFICATIONS** | Trigger delivery can lag up to 3 minutes, so the sweep is a correctness backstop, not a latency feature. Hourly costs 12× less than five-minute and keeps each run inside the invocation budget with a cursor. | Low-medium: a missed event can take up to an hour to appear, which looks like a bug in a live demo. A sweep that spreads beyond known sources becomes a site crawl. | (1) Keep `interval: hour`. (2) Add a bounded on-demand reconcile for the **open issue only**, as the user, in the resolver, so the demo never depends on the sweep. (3) Limit the sweep to sources already known to the app. (4) Log ids and counts only. (5) Verify scheduled-trigger duration limits (UNCERTAIN) before relying on a long batch. |
| **D4. Document requirement via label only** (`ci:needs-spec`), policy UI later | **APPROVE WITH MODIFICATIONS** | A requirement with no explicit opt-in is an opinion, and every opinion is a false positive. A label is deterministic, auditable and user-controlled. With label-only, the requirement is derivable, so the stored `ci-requirement` entity is not needed. | Low: demos need a seeded label; judges may not know the label. Extra entity types cost against the documented 20-entity-type cap. | (1) Label only. (2) Delete the project-policy path and the `ci-requirement` stored entity from the slice; derive the requirement at rule time. (3) Keep the policy UI for Task 3. (4) Seed the label in the demo data script. |
| **D5. No "mark reviewed" action in the slice** | **APPROVE** | Read-only is the strongest position for a hackathon app. It needs no write scope, no new entity, no approval flow, and it satisfies "human approval for consequential actions" trivially. A gap of "the page is newer than the issue" plus two timestamps is honest and evidenced. | Low: gaps cannot be dismissed, so the list can feel noisy; judges may expect a dismiss control. | Keep the omission. Add UI copy that never implies the user reviewed or fixed anything. Defer an app-storage-only acknowledgement to Task 3, with explicit "does not change Jira" copy. |

Summary: 0 APPROVE, 4 APPROVE WITH MODIFICATIONS, 0 REJECT, 0 DEFER.

## 2. Additional findings that need a decision

These are not one of the five, but they change what "passing" means. They are
listed here so they are not lost.

| Finding | Recommendation | Reason | Risk | Required action |
|---|---|---|---|---|
| Multi-product install | **APPROVE (add to slice)** | A Forge app installed only in Jira does not get Confluence data (DOC); whether page triggers fire in that state is LIVE. | High: AC2 and AC4 fail with no other symptom. | Install the app for **both** Jira and Confluence. Prove a page edit reaches `page.handler` before step 2.6 is called done. |
| Panel test user permission | **APPROVE (fix test plan)** | The issue panel button appears only for users who can **edit** the issue (DOC). The test plan gives user B read access only. | Medium: AC6 cannot be demonstrated. | Give user B edit permission on `PROJ-42` and no read access to page `P-100`. |
| Storage limits in the spec | **APPROVE (correct text)** | Current docs: 240 KiB per value, 500-char key, 20 entity **types**, 7 indexes and 50 attributes per entity, 100 conditions per query (DOC). The spec says 128 KiB. | Low-medium: wrong guard value in code and tests. | Update the spec text, `POLICY_V1` guard and test K6 to 240 KiB. Keep the app's own 500-char excerpt cap. |
| `mentions` edge | **DEFER** | It needs body text that may be absent, and it produces false positives from issue keys in prose. | Low. | Remove from the slice; keep it as a Task 3 candidate. |
| `ci-impact` and `Signal` growth | **APPROVE (add retention)** | Unbounded rows break the "avoid unbounded entities" guidance (DOC) and the 240 KiB object limit. | Medium over time, low in the demo. | TTL in the sweep: signals 30 days, impacts 90 days, audit 180 days. |
| Uninstall retention wording | **APPROVE (add wording)** | On uninstall, storage is soft-deleted and retained for a period; the exact hard-deletion time is UNCERTAIN (28 days on one page, a 60-day access choice on the newer one). | Medium: an overstated privacy claim in the submission. | Use the wording in `TASK_2_APPROVED_SPEC.md` Section 7. Never promise a deletion date. |
| Body missing but metadata present | **APPROVE (add case)** | If the scope returns metadata without a body, a hash over an empty body would mark every page unchanged. | High: silent wrong "ready" verdict. | Mark the record `bodyUnavailable`, exclude `outdatedDocument`, set coverage `unknown`. Add test R19. |
| Clock discipline in rules | **APPROVE (add rule)** | Comparing source timestamps against the app clock makes results depend on when they run. | Medium: non-deterministic verdicts. | Rules use source timestamps only; `detectedAt` uses the clock. Add test S8. |

## 3. Evidence standard for this milestone

| Claim | Allowed wording today |
|---|---|
| Task 1 build and tests | "Passes locally: 7/7 tests, strict typecheck, both builds." (LOCAL) |
| Task 1 live behaviour | "Not verified. No login, no install." |
| Jira issue read as the user | "Documented and implemented; live confirmation pending." |
| Page body read | "Not possible with the proposed scope. Needs `read:page:confluence`; lint and a live call pending." |
| Trigger delivery | "Documented: handlers run as the app; delivery may take up to 3 minutes." |
| Confluence trigger in a Jira-only install | "Unverified. Assume it does not fire." |
| Permission re-check | "Design only. No live evidence." |
| Tenant isolation | "Provided by Forge per-installation storage; `cloudId` is defence in depth." |
| Data deletion at uninstall | "Not guaranteed by the app. Atlassian retains storage under its documented lifecycle." |

## 4. HUMAN APPROVAL REQUIRED

Five decisions. Each needs one explicit choice from you. Nothing is built until
you answer.

### 1. Scope set

- [ ] **A. Approve the modified set (recommended):** `read:jira-work`,
  `read:confluence-content.summary`, `read:page:confluence`, `storage:app`.
  `search:confluence` removed and the CQL step deleted.
- [ ] **B. Approve A, but with the classic fallback scope:**
  `read:confluence-content.all` instead of `read:page:confluence`.
- [ ] **C. Keep the original set.** Accept that page bodies are not readable, and
  drop the `outdatedDocument` rule and AC3. Not recommended.
- [ ] **D. Other:** state the exact scopes.

Note: the practical difference between A and B is one scope's breadth. A is
narrower; B is the widely used classic scope. If lint rejects A, B is the
fallback and needs no new approval.

### 2. Candidate findings and delivery verification

- [ ] **A. Approve the modified model (recommended):** candidates stored as
  facts; no text from `asApp` reads; each gap shown only after per-request
  `asUser` verification; per-account cache only.
- [ ] **B. Approve the original model**, including stored `asApp` excerpts and
  the `excerptSource` tag.
- [ ] **C. Store only per-user results.** Higher storage, sweep cannot
  precompute, and a user's first view is always slow.
- [ ] **D. Other:** state the rule.

### 3. Reconciliation interval

- [ ] **A. Approve hourly + on-demand reconcile for the open issue
  (recommended).**
- [ ] **B. Hourly only.** No on-demand path; the demo waits for the sweep.
- [ ] **C. Five-minute.** 12× the invocations; only if you accept the cost.
- [ ] **D. Other:** state the interval.

### 4. Document requirement

- [ ] **A. Approve label-only, and delete the policy path and the
  `ci-requirement` entity (recommended).**
- [ ] **B. Label plus project policy in storage, no UI.** Keeps one entity and a
  config path.
- [ ] **C. Remove the `missingDocument` rule from the slice.** AC3 then depends on
  `outdatedDocument` alone.
- [ ] **D. Other:** state the requirement source.

### 5. Review action

- [ ] **A. Approve no review action (recommended).** Read-only slice; copy states
  that nothing in Jira changed.
- [ ] **B. Add an app-storage-only acknowledgement in the slice.** Adds one
  entity, one action, one audit path; still no Jira write.
- [ ] **C. Other:** state the behaviour.

### Also confirm the four added requirements

- [ ] Two-product install (Jira **and** Confluence) is in scope for the slice.
- [ ] User B gets edit permission on the issue and no page access.
- [ ] Storage limits in the spec are corrected to 240 KiB and 20 entity types.
- [ ] The added acceptance criteria in `TASK_2_APPROVED_SPEC.md` Section 6 apply
  (`bodyUnavailable`, clock discipline, deletion, gap resolution, retention).

Approval means: `TASK_2_APPROVED_SPEC.md` becomes the build baseline, and step
2.1 may start. It does **not** authorise a deploy, a manifest change before the
scope choice, or any write to Jira or Confluence.
