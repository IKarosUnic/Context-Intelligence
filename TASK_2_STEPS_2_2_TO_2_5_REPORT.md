# Task 2 — Steps 2.2 to 2.5 Report

Date: 10 Dec 2026. Scope: fixture-based implementation of steps 2.2–2.5 only.
Steps 2.6–2.8 have **not** started. Task 3 is closed.

Result: **81 local tests pass**, strict typecheck passes, both builds pass. No
live Atlassian check was possible. Every status below uses the agreed labels.

> **Corrections, 10 Dec 2026 (after the code review in `TASK_2_CODE_REVIEW.md`).**
> Three claims below were wrong, and one count has changed. The code was fixed in
> step 2.6; this file keeps the original text with the correction next to it.
>
> 1. "403 is not a broken link" was **false**: a forbidden page produced a
>    `brokenLink` gap that printed the page id and its URL. Fixed: only a
>    confirmed 404 is a broken link, and a forbidden page leaves no record.
> 2. "Last checked" could not be shown: the assessment was never saved. Fixed.
> 3. The manifest held a fifth scope, `write:confluence-content`, and a real
>    `app.id`. The scope is removed; the id is unconfirmed and must be checked.
> 4. Local tests are now **135** at step 2.6, not 81; **136** after the approved
>    event removal. See `TASK_2_STEP_2_6_REPORT.md`.
> The live rows below stay NOT VERIFIED.

## 1. Status summary

| Area | Status | Evidence |
|---|---|---|
| Local unit tests | **VERIFIED LOCALLY** | `npm test` → 81 tests, 81 pass, 0 fail |
| Integration tests with fixtures | **VERIFIED WITH FIXTURES** | `test/ingest.test.ts`, `graph.test.ts`, `rules.test.ts`, `panel.test.ts`, `repositories.test.ts`, `kvsBackend.test.ts` |
| Strict TypeScript | **VERIFIED LOCALLY** | `npm run typecheck` exit 0 (backend + frontend) |
| Backend build | **VERIFIED LOCALLY** | `npm run build:backend` exit 0 |
| Frontend build | **VERIFIED LOCALLY** | `panel.html`, `global.html`, 4 assets |
| Manifest structure | **VERIFIED LOCALLY** | local validator: 2 UI modules, 1 function, 4 scopes |
| `forge lint` | **BLOCKED** | "Not logged in" (no CLI login in this session) |
| Deploy / install | **NOT VERIFIED** | blocked by the same login, plus a placeholder `app.id` |
| Live Jira panel | **NOT VERIFIED** | no site |
| Live Confluence page body | **NOT VERIFIED** | no site; `read:page:confluence` unconfirmed |
| Live `@forge/kvs` behaviour | **NOT VERIFIED** | adapter tested against a fake client only |
| Live permission enforcement | **NOT VERIFIED** | fixtures only |
| Confluence trigger delivery | **NOT VERIFIED** | triggers not added yet (step 2.6) |
| Two-product install | **NOT VERIFIED** | no site |

No result was promoted from one category to another. In particular, passing
fixture tests are **not** evidence of live Jira or Confluence behaviour.

## 2. What was implemented

### Step 2.2 — Jira read and panel data

| File | Purpose |
|---|---|
| `src/core/ingest.ts` | `ingestJiraIssue`: REST v3 payload to `SourceRecord`. Title and excerpt only for a user read (P5). Page refs from ADF links and remote links, deduplicated. Link cap 50. |
| `src/core/xhtml.ts` | Confluence storage format to text. Tags stripped, entities decoded, blocks on separate lines, input bounded at 200k chars, scripts and comments removed. |
| `src/adapters/forgeContext.ts` | The only Forge-facing flow: issue read, remote links, page reads, persistence, rules, response. Every product read is `asUser()`. |
| `src/resolvers/context.ts` | `getIssueContext` resolver: key validation, call the binding, honest degraded response on any failure. |
| `src/resolvers/index.ts`, `src/index.ts` | One handler serves `getHealth` and `getIssueContext`. |

### Step 2.3 — Graph

`src/core/graph.ts`:

- Nodes: `work:{KEY}` and `doc:{pageId}` only.
- Edges from real links: `documentsWorkItem`, `blocks`, `dependsOn`, `linksTo`.
  Edge ids use `#` because `|` is not allowed by the Forge key pattern.
- Validity windows: a re-observed open edge keeps `validFrom`; a closed edge gets
  `validTo`; a reappearing edge opens a new window; history rows are kept.
- `walkRelated`: breadth-first, depth 2, node cap, deterministic order, skips
  closed edges.

### Step 2.4 — Confluence page ingest and association

- Page read: `/wiki/api/v2/pages/{id}?body-format=storage` as the user.
- A missing body becomes `bodyState: "bodyUnavailable"`, never an empty body.
- Page hash covers space id, title and body text.
- Association comes from the issue: ADF links, remote links. No search, no
  listing, no crawl.
- 403 is not a broken link: the page is skipped and counted as unreadable.
  *(Correction: as written this was not true; it became true in step 2.6.)*

### Step 2.5 — Rules, assessment, gaps and UI

`src/core/rules.ts`:

| Rule | Condition | Severity |
|---|---|---|
| `outdatedDocument` | readable page, body present, page newer than the issue by ≥ 60 s | medium |
| `missingDocument` | `ci:needs-spec` label, no page, no page link | high |
| `brokenLink` | issue points to a page id that was not read (404) | medium |
| `closedDependency` | dependency done and changed after this issue | medium |
| `noOwner` | no assignee, not done, not an Epic | low |

Gap ids are deterministic: `gap:{workItemId}:{ruleId}:{hash(evidence)}`.
Every gap has at least one evidence id. Order is severity, then rule id, then
evidence id. `assess` gives `ready` / `gapsFound` / `unknown`, a fixed penalty
score, and coverage counts.

`src/core/panel.ts` builds the panel response and enforces P11: a gap is shown
only if every evidence id was verified by this user in this request. The rest
are counted in `hiddenGapCount`.

Frontend: `ContextPanel.tsx` plus `shared/context.ts`. States: loading, error,
not checked (degraded), ready, gaps found. Each gap shows severity, rule id and
version, explanation, evidence links with source timestamps, versions and the
user-read excerpt. Copy says "Read-only. Context Intelligence never changes this
issue." The Task 1 health card stays on the global page.

### Storage (approved requirement 1)

- `@forge/kvs@2.1.4` added as a runtime dependency.
- `src/adapters/kvsBackend.ts` implements the existing `StorageBackend` port with
  `get`, `set`, `delete` and `query().where('key', beginsWith(prefix)).limit(n)`.
- `src/adapters/store.ts` keeps the guards: 240 KiB, 500-char keys, key pattern,
  depth 31, tenant check.
- `src/adapters/repositories.ts` adds typed repositories with versioned source
  writes (same hash → no write), edge history, and gap supersede/resolve.
- Manifest scopes are now the approved four. No triggers yet.

## 3. Test evidence

| File | Tests | Covers |
|---|---|---|
| `status.test.ts` | 7 | Task 1 contract (unchanged) |
| `sha256.test.ts` | 3 | Vectors, `node:crypto` cross-check, unicode |
| `versioning.test.ts` | 8 | V1–V7, P5 text rule |
| `adf.test.ts` | 7 | A1–A6, URL parsing |
| `ingest.test.ts` | 9 | Issue and page normalisation, P5, invalid input, XHTML text |
| `graph.test.ts` | 8 | G1–G9 incl. reopen, cycle, node cap |
| `rules.test.ts` | 11 | R1–R19, S1–S5, injected text, determinism |
| `panel.test.ts` | 7 | P11 gating, P5 evidence, AC6 non-disclosure, degraded states |
| `repositories.test.ts` | 6 | Versioned writes, edge history, gap lifecycle, tenant isolation |
| `kvsBackend.test.ts` | 4 | Call shape, prefix query, limits |
| `store.test.ts` | 11 | K6–K8, audit, backend failure handling |
| **Total** | **81** | All pass at the time. Superseded: 135 tests at step 2.6, 136 now; see `TASK_2_STEP_2_6_REPORT.md` Section 5. |

Serialization and validation are covered by byte-size and depth guards, key
pattern checks, and a JSON round trip through the fake backend. Failure handling
is covered by the backend-failure test and the resolver's degraded response.

## 4. Deviations from the approved spec

| # | Deviation | Why | Effect |
|---|---|---|---|
| D1 | Storage uses the **KVS** part of `@forge/kvs`, not the Custom Entity Store | Custom entities must be declared in `manifest.yml` with typed attributes and indexes, become undeletable once deployed, and block installs until indexes are ACTIVE. That schema cannot be checked without lint and a deploy. KVS needs only `storage:app`. | Same `StorageBackend` port; CE can replace the backend later without touching callers. One entity-type cap concern is avoided for now. |
| D2 | `cloudId` comes from `req.context.cloudId`, else the response is degraded | No documented alternative in this session; no invented field. | If the resolver context lacks `cloudId`, the panel shows "not checked". Live check needed. |
| D3 | Site URL comes from the issue `self` link | Avoids a new config variable and guesses. | Deterministic; works for any site. |
| D4 | Graph has no person nodes, so no `ownedBy` edge | The approved node set is work item and document only. | Assignee stays on the record. No rule needs the edge. |
| D5 | `closedDependency` cannot display yet | It cites the dependency issue as evidence, and 2.2–2.5 only ingest the open issue. P11 drops the gap. | Rule is implemented and tested; display arrives when 2.6 ingests linked issues. |
| D6 | `health.ts` now exports `registerHealth`, not `handler` | Both resolvers must share one handler. | `handler` is now in `resolvers/index.ts`. `TASK_1_REPORT.md` Section 1 is superseded on this point. |
| D7 | `ContextPanel` replaces the health card on the issue panel | Step 2.5 needs a gap list. | Global page keeps the health card. |

## 5. Unresolved issues

1. **Body scope.** `read:page:confluence` is documented but unconfirmed by lint or
   a live read. If the body is missing, the app correctly marks
   `bodyUnavailable`, so the failure is visible, not silent.
2. **`cloudId` in resolver context.** Unverified. Degradation is explicit.
3. **KVS in the installed app.** The adapter is tested against a fake client. Real
   `get`/`set`/`query` behaviour, cursors and rate limits are unproven.
4. **Manifest scopes.** Local structure check passes; `forge lint` is blocked.
5. **`app.id`.** Still the placeholder; deploy must not be attempted before it is
   replaced.
6. **No page-text egress test on the live site.** Fixture tests prove the code
   path, not the platform.
7. **Concurrency.** Two panel opens can write the same rows; last write wins. No
   test covered it at this stage. Step 2.6 adds atomic insert for signals and
   impact rows, and a concurrent-delivery test (`pipeline.test.ts`).
8. **Cross-product storage.** The design assumed one store per app. Atlassian
   documents per-installation partitioning, so a Jira install and a Confluence
   install share nothing. See `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`.

## 6. Live validation checklist

Each item needs a logged-in CLI and an installed app. None is done.

- [ ] `forge login`, replace `app.id`, `forge lint --non-interactive` with the four
      scopes. Record any lint error verbatim.
- [ ] `forge deploy` then `forge install --product Jira` **and**
      `--product Confluence` on one site.
- [ ] Open an issue you can edit. Expect the panel, the assessment, and at least
      one gap with a working evidence link.
- [ ] Confirm the page body was read: the evidence shows version and excerpt.
      If not, the scope or the endpoint is wrong — stop and report.
- [ ] Confirm `req.context.cloudId` is present. If not, record the actual context
      shape and stop.
- [ ] Edit the linked page. Reopen the panel. Expect the gap to refresh (the
      sweep arrives in 2.7, so this is a manual re-open).
- [ ] As user A (page access) and user B (no page access, edit on the issue):
      B must see no page title, URL, version or excerpt. Capture both responses.
- [ ] Confirm storage rows exist and are tenant-scoped: `forge storage` tools or
      app logs.
- [ ] Uninstall and reinstall. Confirm no stale rows are shown.
- [ ] Record whether KVS `query` returns rows in key order and within the limit.

## 7. Next step

Step 2.6 (triggers, propagation, impact report) is **not** started. It needs:

- trigger modules in the manifest (2 functions, Jira and Confluence events);
- signal creation with idempotency keys;
- reverse graph walk from a changed source;
- impact report persistence and a read path.

Approval is needed before that work, as agreed. Steps 2.7 and 2.8 stay after 2.6.

## 8. Reproduce the local evidence

```bash
cd context-intelligence
npm ci || npm install
npm test            # 81 pass
npm run typecheck   # exit 0
npm run build:backend
npm --prefix static/main-custom-ui run build
```
