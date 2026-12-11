# Task 2 Security and Permissions Audit

Date: 10 Dec 2026. **Audit only. No manifest, scope, code or deployment was
changed.**

Rule applied throughout: a permission claim needs evidence. Where evidence is
missing, this document says "uncertain" and names the check that would settle it.

Evidence classes used below:

- **LOCAL** — verified in this workspace today (files, builds, tests).
- **DOC** — stated on an official Atlassian page, URL given.
- **LINT** — can only be settled by `forge lint` with a login.
- **LIVE** — can only be settled by an installed app on a real site.
- **UNCERTAIN** — not documented, or sources conflict.

## 1. Claim status table

| # | Claim | Class | Evidence |
|---|---|---|---|
| 1 | Task 1 reads one issue with `api.asUser()` and has no `asApp` fallback | **LOCAL** | `src/resolvers/health.ts`; no other call exists |
| 2 | Task 1 requests only `read:jira-work` | **LOCAL** | `manifest.yml`, validator output |
| 3 | No LLM import in the package | **LOCAL** | no `@forge/llm` in `src/` |
| 4 | `read:confluence-content.summary` = content **without** expansions (no body) | **DOC** | https://developer.atlassian.com/cloud/confluence/scopes-for-oauth-2-3LO-and-forge-apps/ |
| 5 | `read:confluence-content.all` = content **including body** | **DOC** | same scopes page |
| 6 | `read:page:confluence` = granular "View page content" | **DOC** | same scopes page; v2 page API |
| 7 | v2 `GET /wiki/api/v2/pages/{id}` lists `read:page:confluence` | **DOC** | https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/ |
| 8 | Confluence page events require `read:confluence-content.summary` | **DOC** | https://developer.atlassian.com/platform/forge/events-reference/confluence/ ; also the installed `@forge/manifest` mapping in this repo (`current: [read:confluence-content.summary]`) |
| 9 | Jira issue events require `read:jira-work` | **DOC** | https://developer.atlassian.com/platform/forge/events-reference/jira |
| 10 | CQL search scope is `search:confluence` | **DOC** | https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-content |
| 11 | A granular scope is accepted in a Forge manifest with these modules | **LINT** | not tested; lint blocked |
| 12 | Lint enforces scope-per-event | **UNCERTAIN** | required scope is documented; lint enforcement is not |
| 13 | Event handlers run as the app system user (no user session) | **DOC** | https://developer.atlassian.com/platform/forge/events |
| 14 | Scheduled triggers run without a user context | **DOC** | https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/ |
| 15 | `asUser(accountId)` needs `allowImpersonation: true`; it does not widen that user's access | **DOC** | https://developer.atlassian.com/platform/forge/manifest-reference/permissions/ |
| 16 | `authorize().onConfluenceContent(id).canRead()` exists | **DOC** | https://developer.atlassian.com/platform/forge/runtime-reference/authorize-api/ |
| 17 | `authorize().onJiraIssue(...)` has **no** `canRead` | **DOC** | same API page (method list) |
| 18 | `authorize()` checks "the current user's" permissions | **DOC** | same page ("verify user permissions before making requests using asApp") |
| 19 | `authorize()` works in a resolver called by a user | **LIVE** | not documented per-context |
| 20 | Which HTTP status a backend `asUser()` read returns when access is denied | **UNCERTAIN** | docs give 403 for the frontend bridge only |
| 21 | Storage value limit 240 KiB, key 500 chars, 20 entity types, 7 indexes, 50 attributes | **DOC** | https://developer.atlassian.com/platform/forge/limits-kvs-ce (updated 28 Sep 2026) |
| 22 | Query returns 10 values by default, up to 100 per page, cursor for the rest | **DOC** | entity query reference (not re-read today; UNCERTAIN on exact default) |
| 23 | Uninstall soft-deletes storage, then keeps it for a retention period; reinstall can relink within 21 days on request | **DOC** | https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/ |
| 24 | Exact hard-deletion time after uninstall | **UNCERTAIN** | the lifecycle page refers to the SOC 2 retention period; an older page says 28 days, the newer text describes a 60-day access choice |
| 25 | A Forge app gets Confluence data only when installed for Confluence | **DOC** | cross-product statement on the Forge Rovo/agent docs; also implied by per-product install |
| 26 | A Confluence page trigger fires for an app installed only in Jira | **LIVE** | must be tested; assumed **no** in this review |

Finding 4 is the one that breaks the current spec: the chosen scope cannot read a
page body.

## 2. Jira user-context access

**Design.** The panel resolver reads `GET /rest/api/3/issue/{key}` with
`api.asUser()`. This is implemented and tested at the contract level
(**LOCAL**, claim 1).

**Strengths.** No app-identity fallback. A failed read becomes "not readable",
never an app-level success. The issue key is validated by pattern before use
(`/^[A-Z][A-Z0-9_]+-\d+$/`), so a crafted key cannot become a path or a query.

**Gaps.**

1. `asUser()` in a resolver uses the calling user's identity. That is correct but
   undocumented in detail for resolvers (claim 19 is about `authorize()`;
   `asUser()` itself is documented as the user). Treat the resolver identity as
   **DOC, with LIVE confirmation pending**.
2. The denial status is **UNCERTAIN** (claim 20). Do not code
   `if (response.status === 403)` as the only check. Use `response.ok` and a
   `try/catch`, and treat any non-2xx as "not readable". Task 1 already does this
   correctly.
3. Jira has no documented `canRead` helper in `authorize()` (claim 17). So the
   only read-permission check is the read itself. Keep it that way. Do not invent
   a permission API.

**Required for Task 2.** Keep one read path per user request. Do not add
`asApp` issue reads to the **panel**. App reads belong in triggers and the sweep
only.

## 3. Confluence user-context access and page bodies

This is the weak point of the current spec.

**What is documented.**

- A page body is an expansion. `read:confluence-content.summary` gives content
  without expansions (claim 4). `read:confluence-content.all` includes the body
  (claim 5). The v2 page endpoint lists `read:page:confluence` (claims 6, 7).
- Page events require `read:confluence-content.summary` (claim 8). That scope is
  therefore not optional if page triggers stay.

**Consequence.** The spec's scope set cannot both satisfy the trigger and read a
body. You need two Confluence read scopes, or one classic scope plus the event
scope. There is no single documented scope that does both jobs.

**Recommended set.** `read:confluence-content.summary` (trigger) +
`read:page:confluence` (body). If lint rejects the granular scope, use
`read:confluence-content.all` **instead of** `read:page:confluence`, and record
the change. Do not request all three.

**Page deletion event (revised 10 Dec 2026).** `avi:confluence:deleted:page`
requires `write:confluence-content`. That event is removed rather than widening
the scope set, so the app keeps no write scope (`TASK_2_FORGE_LINT_INVESTIGATION.md`).
A deleted page is reported only on a later read, as a broken link. The app gains
no write capability.

**Verification needed.**

- **LINT:** does the manifest accept `read:page:confluence` next to a
  Confluence trigger?
- **LIVE:** does a page read with that scope return `body.storage.value`?

Until both pass, no one may claim "CI reads page bodies".

**Why this is a security question, not only a feature question.** Adding a body
scope moves page text into app storage. That makes the excerpt rules the main
defence, not a nicety:

1. Excerpts only from an `asUser` read, only for the same user (cache key
   `cloudId+accountId+sourceId+hash`).
2. No text at all from `asApp` reads.
3. 500-char cap, trimmed, treated as data.
4. Excluded and counted when the user cannot read the page.

## 4. `read:confluence-content.summary` in particular

| Question | Answer | Class |
|---|---|---|
| Does it allow reading title/version/space? | Yes, content without expansions | DOC |
| Does it allow reading the body? | No | DOC |
| Does it satisfy the page triggers? | Yes, documented as required for page events | DOC |
| Is it enough on its own for Task 2? | No | Derived from the rows above |
| Is it broad? | It covers content summaries across the site the app is installed for, so it is broader than "pages linked to one issue" | DOC (scope description) |

Mitigation: the app must still only read pages the user links. The scope permits
more than the code uses. Say that plainly to the site admin at install, and be
able to show that no code path searches or lists pages.

## 5. Permission re-validation when delivering results

**Current design (P3, P4, P5).** At delivery, re-read each evidence source with
`asUser()`. A failed check removes the gap; a `hiddenGapCount` remains.

**Assessment: correct model, incomplete rules.**

Problems found:

1. `excerptSource: "asApp"` allows stored app-read text to exist at all. Remove
   the class (see architectural review D2).
2. The spec says "verifies every evidence source with one `asUser()` read".
   **One read per source, per gap, per panel open** is a cost and a latency risk.
   Deduplicate by `sourceId` before reading, and cap the number of checks
   (`resolverBudgetMs`).
3. `authorize().onConfluenceContent(id).canRead()` is a cheaper documented check
   (claim 16), but its resolver behaviour and its own scope needs are
   **UNCERTAIN** (claim 19). Use it as an optimisation only after a live test.
   Never as the only check.
4. The count itself is a small leak: it reveals that some content exists that the
   user cannot see. Accept it, but keep it a bare integer and give it neutral
   copy.
5. Caching verification results is not allowed across users. Cache only per
   `accountId`, and expire it with the resolver request (no long-lived
   permission cache).

**Rule to add.** "Show only what was verified in this request." A stored gap is
not proof of access.

## 6. Cross-product permission boundaries

- A Confluence scope grants nothing in Jira, and the reverse holds. Task 1
  assumed no cross-product access, and that assumption stays correct.
- An app installed for Jira only does not get Confluence data (claim 25,
  **DOC**). Whether the Confluence page trigger fires at all in that state is
  **LIVE** (claim 26). Assume "no" until tested.
- The slice therefore needs the app installed in **both** products, plus a test
  that a page edit reaches `page.handler`.
- On the site, the installing admin grants both scope sets. If Confluence
  installation is skipped, AC2 and AC4 fail and nothing else compensates.

## 7. Tenant isolation

| Control | Status |
|---|---|
| Forge storage is per installation | **DOC** (platform behaviour); the app adds `cloudId` to every row |
| Every query filtered by `cloudId` | Design only, not built. Add a test (K8) and a code guard |
| Cache keyed per account | Design only (P6). Add test X2 |
| No external egress | **LOCAL**: no `permissions.external.fetch`, no non-Atlassian host in code |
| No secrets in storage | Design: no credentials exist in the slice. Keep it that way |
| Audit rows per restricted read | Design only (P10). Add test K9 |

Note: `cloudId` filtering is a defence-in-depth check. Forge already scopes
storage to the installation. Do not describe `cloudId` as the isolation
mechanism; the platform is.

## 8. Event payload trustworthiness

**What is documented.** Triggers deliver an event; handlers run as the app
(claim 13). Event payloads contain source ids and some fields.

**Rules for the slice.**

1. Use the event for **ids and event type only**. Never for content, title,
   status, or "who did it".
2. Re-read the source as the app to get the hash and version. The event is a
   hint, not a fact.
3. Validate ids: Jira key pattern, numeric page id, event name in an allowlist.
4. Ignore unknown fields. Never pass an event body into a rule.
5. Treat every event as untrusted input for injection: strings are stored capped
   and never parsed as commands.
6. Idempotency key includes `sourceId + contentHash + eventType`. A forged event
   with the same key is a no-op only if the hash matches the read source.
7. Replay is possible. The design tolerates it by making every step idempotent.

**Uncertain.** Whether a malicious or malformed event can reach the handler with
unexpected types. Defend by shape-checking, and log rejects.

## 9. Scheduled reconciliation

- Runs with no user context (claim 14). It cannot legitimately "see what the user
  sees". Any finding it creates is a **candidate**.
- It must not be a crawl. Only sources already known to the app, bounded batch,
  cursor, 20 s cap.
- It must not store text. Ids, hashes, versions, timestamps only.
- Dead letters: bounded retries, capped error text, no payload dumps.
- Scheduled-trigger duration and concurrency limits are documented on a separate
  limits page that was **not** read for this audit. Treat as **UNCERTAIN** and
  verify before relying on a long batch.

## 10. Data retention and deletion

**Documented (claim 23).** On uninstall, hosted storage is soft-deleted and kept
for a retention period for recovery/disposal. A reinstall is a new installation
and can be relinked to old data on request within 21 days.

**Uncertain (claim 24).** The exact hard-deletion time. One page says 28 days,
the newer lifecycle page describes a 60-day access choice and points to the SOC 2
report. Do not promise a deletion date.

**Consequences for the product and the submission.**

1. The app cannot promise "your data is deleted when you uninstall". Say instead:
   "CI stores ids, hashes and short excerpts in Forge storage. On uninstall
   Atlassian retains that storage under its documented retention policy. CI has
   no separate database."
2. In-app retention, enforced by the sweep:
   - `Signal` rows: delete 30 days after processing.
   - `ci-impact` rows: delete after 90 days.
   - `AuditRecord`: keep 180 days, then delete. Append-only until then.
   - `SourceRecord`, graph and gaps: keep while the source exists; set `deleted`
     when the source is gone; delete 30 days later.
3. Personal data is minimised: `assigneeAccountId` only. No names, no emails, no
   avatars. If a person's account is deleted, the id is an orphan string, not
   content.
4. No right-to-erasure flow in the MVP. Document it as a known limitation. A
   site admin can uninstall; that is the deletion path.
5. Excerpts are the only user text stored. 500 chars, capped, no attachments, no
   full bodies.

## 11. Prompt injection and untrusted text

No LLM exists in Task 2, so classic prompt injection has no target yet. The
preparation rules still matter, because Task 4 will read this text.

1. Store page and issue text as data with no structure the code obeys.
2. Rule text output uses fixed templates. Text is inserted, never read as an
   instruction.
3. Never let text choose a rule, an id, a URL, or a permission decision.
4. When Task 4 adds a model: retrieved text is untrusted input; the model may not
   select evidence, grant access, or trigger a write. Evidence must come from
   stored ids, and a write still needs human confirmation.

## 12. Residual risks after the recommended changes

| Risk | Severity | Residual after changes |
|---|---|---|
| Page body stored in excerpts and later exposed to the wrong user | High | Low: no app-read text, per-account cache, per-request verification |
| Broad Confluence scope used beyond linked pages | High | Low: no search or list code; show the code path to the admin |
| Trigger event spoofing or malformed payload | Medium | Low: ids only, shape checks, re-read |
| Cross-product install mistake | High | Low: explicit two-product install step and live test |
| Retention promise overstated | Medium | Low: documented wording, no deletion date claimed |
| `hiddenGapCount` reveals existence | Low | Accepted, bare integer |
| Long-lived permission cache serves stale access | High | Removed: verification is per request |
| Body scope rejected by lint | Medium | Mitigated: classic fallback documented |

## 13. What this audit did not verify

1. No live call to Jira or Confluence. No site exists for this app yet.
2. No `forge lint`. Login blocked.
3. No multi-product install test.
4. No check of the scheduled-trigger limits page.
5. No check of the entity query default page size (documented as 10, not re-read
   today).
6. No penetration test. This is a design audit against documentation, not a
   runtime test.

Every "LIVE" and "LINT" row above must be closed before any claim of working
permissions goes into the submission or the demo.
