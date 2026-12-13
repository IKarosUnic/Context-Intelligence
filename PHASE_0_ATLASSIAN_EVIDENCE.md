# PHASE_0_ATLASSIAN_EVIDENCE.md — Context Intelligence Phase 0

Date: 11 Dec 2026. Executor: Freebuff/Buffy (independent researcher, per brief §3).
Labels strict: Observed / Implemented / Tested / Inferred / Not verified.
Site/app (owner-supplied, not confirmed here): `one-atlas-xdza.atlassian.net`,
app `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406`,
Jira install `23e83ad2-7725-44c5-8321-dceebe889e24`,
Confluence install `09a77e5b-74ae-4e5a-8702-79275a88d7cc`, deployed Development v3.

## 0. Access gate — the decisive fact (Observed, this terminal, 11 Dec 2026)

- `forge whoami`, `forge install list`, `forge deploy list --environment development`
  (run from `context-intelligence/`) all fail: **"Not logged in"**, exit 1.
- `FORGE_EMAIL` / `FORGE_API_TOKEN` are **not set** in this environment.
- The owner's authenticated terminal is a different session. This session cannot
  run authenticated Forge or REST calls. No token was requested or received.
- Consequence: **no live payload was obtained in this session.** Every live
  behaviour below is therefore `Not verified`, not silently promoted. Official
  documentation is cited as documentation, never as site evidence.

Capture path for the owner: `PHASE_0_CAPTURE.ps1` (repo root, read-only GETs,
Forge CLI state + redacted payloads into `phase0-evidence\`). Run it in the
authenticated terminal; return only the redacted files.

## 1. Technical inventory (from manifest + code + Graphify, Observed)

Graphify (existing graph, not regenerated — no code change): 573 nodes / 1427
edges at `graphify-out/graph.json`, git `ba9be0c`. Queries run:
`Jira issue ingest issuelinks parent epic`, `Confluence page body read storage`,
`asUser asApp authz panel delivery closedDependency` → `ingestJiraIssue`
(ingest.ts:152), `ingestConfluencePage` (ingest.ts:288), `loadIssueContext`
(forgeContext.ts:89), `closedDependencyGaps` (rules.ts:231), `readReferencedPages`
(pageReads.ts:51), `authz.ts`, `panel.ts`, `eventPipeline.processEvent`,
`productTrigger` (forgeTrigger.ts:141).

### Manifest (`context-intelligence/manifest.yml`, Observed)

| Element | Value |
|---|---|
| Runtime | nodejs24.x, 256 MB, arm64 |
| Surfaces | `jira:issuePanel` (ci-issue-panel), `jira:globalPage` (ci-global-page), Custom UI |
| Functions | `resolver`, `jira-events`, `confluence-events` (`index.handler` etc.) |
| Triggers | Jira: created/updated/deleted issue. Confluence: created/updated page only |
| Scopes | `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app`. No write, no search scope |
| Deliberately absent | `avi:confluence:deleted:page` (needs `write:confluence-content`, outside approved read-only set — manifest comment + `events/confluence.ts`) |

### Code inventory (Observed in source)

| Area | File(s) | Classification |
|---|---|---|
| Jira ingest | `src/core/ingest.ts` `ingestJiraIssue` | Implemented + Tested (fixtures). Requests only `summary,description,status,assignee,issuetype,labels,updated,issuelinks` (forgeContext.ts) / same +description (forgeTrigger.ts). **No `parent`, `priority`, `reporter`, `project`, `components`, `fixVersions`, `created` read.** Code search for `parent\|epic\|priority\|reporter\|component\|fixVersions\|customfield` in `src/` returns only the `issuetype==="epic"` check in rules.ts:271 |
| Confluence ingest | `ingestConfluencePage` (REST v2 `body-format=storage`) | Implemented + Tested (fixtures). Missing body → `bodyUnavailable`, never empty-body. Reads id/title/spaceId/version.number/createdAt/`_links.webui`; **does not read `status`, `parentId`, `subtype`** |
| Graph | `src/core/graph.ts` | Implemented + Tested. Edges: `dependsOn`, `blocks`, `linksTo`, `documentsWorkItem`. `ownedBy`/`memberOf`/`supersedes` are types only, no producer |
| Link mapping | `edgeFromIssueLink` | Implemented (substring match on lower-cased type name: `blocks`/`blocked`/`depends`/`relates`/`cloners`; anything else → dropped, null) |
| Rules (5) | `src/core/rules.ts` | Implemented + Tested: `outdatedDocument`, `missingDocument`, `brokenLink`, `closedDependency` (produced, panel-hidden), `noOwner` |
| Panel delivery (P11) | `src/core/panel.ts` | Implemented + Tested: gap shown only if every evidence id verified as user in this request; else counted (`hiddenGapCount`, `suppressedEvidenceCount`) |
| Propagation / impact | `src/core/propagation.ts`, `adapters/eventPipeline.ts` | Implemented + Tested (fixtures/fakes). Bounded walk (depth 2, 200 nodes, POLICY_V1) |
| Page reads | `src/core/pageReads.ts` | Implemented + Tested: per-outcome counters; 403 → counted, no record built; 404 → placeholder for broken-link rule only |
| Authz | `src/core/authz.ts` | Implemented + Tested: `classifyStatus` 401/403→forbidden, 404/410→notFound, else unavailable; denials carry no id/title/url |
| Events pipeline | `src/adapters/eventPipeline.ts`, `src/core/events.ts` | Implemented + Tested (fakes). Payload supplies id only; app re-reads `asApp`, no text stored; idempotent signal; deleted Jira issue handled; Confluence delete rejected `UNSUPPORTED_EVENT` |
| Storage | KVS `storage:app`, `src/adapters/kvsBackend.ts`, `store.ts`, `repositories.ts` | Implemented. Per-installation via cloudId in context; every row carries `cloudId` |
| Identity | Panel `api.asUser()` only (forgeContext.ts); triggers `api.asApp()` only (forgeTrigger.ts) | Implemented. No `asApp` text read in panel path; no text stored from app reads (P5) |
| UI | `static/main-custom-ui/` panel + global, tolerant parser | Implemented |

### Classification summary

- **Implemented + tested locally:** deterministic core, adapters, panel contract v2 — 182/182 tests (prior session record in `PROJECT_VALIDATION.md`; not re-run in this session, no code changed).
- **Tested via fixtures (synthetic, hand-written):** 7 fixtures in `context-intelligence/test/fixtures/` — `jira-issue-basic.json`, `jira-issue-needs-spec.json`, `jira-remote-links.json`, `page-v4.json`, `page-empty-storage.json`, `page-no-body.json`, `page-template-text.json`. **None is a real payload. Do not cite them as ground truth.**
- **Verified in Atlassian:** nothing. Live deploy state, scopes acceptance (`read:page:confluence` unconfirmed even by `forge lint` per manifest comment), event delivery, real link literals — all `Not verified`.
- **Partial:** `closedDependency` (rule exists, gap hidden in panel); Phase B slice (`hasContent`, empty page blocks Ready).
- **Not implemented:** parent/Epic membership, open-dependency rule (D5 by decision), Confluence delete handling, template detection, retention sweep (values in POLICY_V1, no enforcer), `scheduledTrigger`.
- **Unknown:** see findings files.

## 2. Official documentation evidence (cited, not site-verified)

1. **Jira link directionality is UI-level, not API-level.** Atlassian's issue-linking
   model guide states the semantics of each direction "is only interpretable at
   the user interface level and not at the API level" and warns not to apply
   meaning to `inward`/`outward` field names. The type object carries `name`,
   `inward`, `outward` labels (e.g. name `Dependent`, inward `depends on`,
   outward `is depended by`). Source: https://developer.atlassian.com/cloud/jira/platform/issue-linking-model
   — *Implication for this code:* mapping by substring on `type.name` only
   (`blocks`/`depends`/`relates`) is fragile; the verifiable signal is the
   `inward`/`outward` label pair + which of `inwardIssue`/`outwardIssue` is
   present. Live literals in this instance remain `Not verified`.
2. **Jira issue fields are permission/screen dependent.** REST returns only
   fields the user may view / on screens; `parent` is returned for subtasks
   when requested and the field exists. Epic membership in Jira Cloud is the
   `parent` field for Advanced-Roadmap/Team-Managed behaviour or a custom
   "Epic Link" field (`customfield_*`) in Company-Managed projects — site
   configuration decides. Sources: REST v3 issues reference and issue-fields
   reference (developer.atlassian.com/cloud/jira/platform/rest/v3/).
   *This app requests neither field today* (Observed above).
3. **Forge events.** `avi:jira:created/updated/deleted:issue` require
   `read:jira-work`; payload carries `issue` (with `customFields` mirroring
   REST `fields`) and optional `atlassianId`. Issue-link events exist
   (`avi:jira:created/deleted:issuelink`) but are **not subscribed** in this
   manifest. Confluence offers created/updated/deleted/trashed/archived page
   events; this app subscribes only to created/updated.
   Source: https://developer.atlassian.com/platform/forge/events-reference/jira and .../confluence
4. **`asUser` vs `asApp`.** `asApp()` acts with app permissions regardless of
   the requesting user; `asUser()` needs the user to have granted the app and
   (for impersonation from triggers) `allowImpersonation: true` per scope —
   **this manifest declares no impersonation**, so triggers cannot read as the
   event user; they read `asApp` and store no text (current design, Observed).
   Custom UI `requestJira` (bridge) always runs as the current user; there is
   no `asApp` equivalent in `@forge/bridge`.
   Sources: https://developer.atlassian.com/platform/forge/apis-reference/fetch-api-product.requestjira,
   https://developer.atlassian.com/platform/forge/events-reference/product_events
5. **Confluence REST v2 page.** `GET /wiki/api/v2/pages/{id}?body-format=storage`
   returns id (int64), `status` (`current|archived|trashed|deleted|historical|draft`),
   title, `spaceId`, `parentId`, `parentType`, `subtype`, `version{number,createdAt,…}`,
   `body.storage{value,representation}`, `_links`. Permission: view page + space;
   only permitted pages returned. Scope for page read: `read:page:confluence`
   ("View pages"); `read:confluence-content.summary` = content without
   expansions; `read:confluence-content.all` = detailed incl. body expansions.
   Sources: https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page,
   https://developer.atlassian.com/cloud/confluence/scopes-for-oauth-2-3LO-and-forge-apps
   *Note:* whether `read:page:confluence` alone suffices for `body.storage` in
   this install is `Not verified` live (manifest comment says so).
6. **Forge storage is per-installation** (`storage:app` scope, KVS partitioned
   by app installation); cloudId from function context identifies the tenant.
   Source: Forge KVS/limits documentation; code-side handling Observed in
   `events.ts` (`cloudIdFromContext`, TENANT_MISMATCH rejection).

## 3. What Phase 0 still needs (exact blocker)

One authenticated capture run (`PHASE_0_CAPTURE.ps1`) on issues/pages that
exercise: a `blocks`/`depends on`/`relates to` link in each direction, a
subtask (parent), an issue in an Epic, a closed blocker, an inaccessible
linked issue, a page empty/restricted/missing/archived/template, and one
remote link. Until then D4/D5/D8 stay `Pending evidence` — see
`PHASE_0_DECISION_RESOLUTION.md`. No code rule was changed in this session.
