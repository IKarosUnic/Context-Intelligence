# PHASE_0_CONFLUENCE_FINDINGS.md

Labels: Observed (code/docs) / Not verified (live site). No live payload was
obtained this session (no authentication in this terminal — see
`PHASE_0_ATLASSIAN_EVIDENCE.md` §0). No scope/event was added.

## A. How the app reads pages (Observed)

Panel (`forgeContext.ts` → `pageReads.ts`): for each page ref (ADF links in
description + remote links, capped 10/issue) `asUser` GET
`/wiki/api/v2/pages/{id}?body-format=storage`. Trigger: `asApp` same URL,
no text stored. Ingest (`ingestConfluencePage`): id, title, spaceId,
`version.number`, `version.createdAt`, `body.storage.value` → text via
XHTML→text, `hasContent` (non-empty after normalisation, D7), `_links.webui`.

| Brief §6A item | Read? | Notes |
|---|---|---|
| Page ID | Yes (numeric string validated) | int64 in REST v2; code accepts string/number-derived id in events |
| Title | Yes | user reads only |
| Space | spaceId only (not key/name) | hash input |
| Status | **No** | REST v2 returns `status`; code ignores it → archived/trashed/draft pages indistinguishable today |
| Version | Yes (`version.number`, `createdAt`) | `snapshotVersion`, `sourceUpdatedAt` |
| Created/updated | Only `version.createdAt` as updated | page `createdAt` not read |
| Body / format | `body.storage` only | missing → `bodyUnavailable` (never fake-empty) |
| Links/refs in body | **No** (only ADF + remote links from Jira side) | cross-page refs inside a page are not followed |
| Restrictions | Implicit (403 handling) | see authz below |
| Content availability | bodyState present/bodyUnavailable/unreadable | counters per outcome |

Docs basis (official): REST v2 page object carries `status`
(current/archived/trashed/deleted/historical/draft), `parentId`, `parentType`,
`subtype`, `version`, `body.storage`. Permission required: view page + space;
only permitted pages returned. Scope `read:page:confluence` = "View pages";
`read:confluence-content.summary` excludes expansions. Whether the summary
scope alone returns `body.storage` on this site: **Not verified** (capture
checks HTTP status + presence of `body.storage.value.length`).

## B. Content cases — code behaviour vs live truth

| Case | Code path (Observed) | Distinction made? | Live |
|---|---|---|---|
| 1. Useful content | 200 + storage + non-empty text → `pagesWithContent`, `hasContent=true` | Yes | Not verified |
| 2. Empty page | 200 + storage, text empty → `pagesEmpty`, coverage `page_empty`, blocks Ready, **no gap invented** (D6) | Yes | Fixture only (`page-empty-storage.json`, synthetic) |
| 3. Structure, no text | same as 2 if XHTML converts to empty (macros/images only) | Partially — cannot tell macro-only from truly empty | Not verified |
| 4. Restricted page | 401/403 → `forbidden`: counted (`pagesForbidden`+`pagesUnreadable`), **no record, no id/title/url anywhere** | Yes — by design (P11/authz) | Not verified (real status may be 404 for restricted pages in some Atlassian APIs — capture must check!) |
| 5. Nonexistent page | 404/410 → `notFound` → placeholder record (never evidence) → `brokenLink` gap may name the page id *from the issue's own link* | Yes | Not verified |
| 6. Archived/trashed | **Not distinguished** — `status` ignored; a trashed page may read as 200 or 404 depending on API | **No** | Unknown — capture with `?status=` cases needed |
| 7. Template page | **Not detected.** Fixture `page-template-text.json` is treated as normal content (test RC-20 asserts this). REST v2 `subtype` may identify templates — unverified | **No** | Unknown |
| 8. Page referencing Jira | Not followed from Confluence side; Jira→page direction only | Partial | Not verified |

Outcome vocabulary (Observed): valid empty ≠ body unavailable ≠ forbidden ≠
not found ≠ unavailable(5xx/network/parse) ≠ not checked (cap). Counters in
`AssessmentCoverage` keep these separate; panel shows only closed reason
codes, never ids of unreadable pages. One leak-path to verify live: if
Confluence answers **404 for restricted pages** (some Atlassian surfaces do),
our `brokenLink` gap would wrongly assert "page no longer exists" and name
its id. The capture script records raw HTTP status per page id to settle
this — **do not change the classifier until that evidence exists.**

## C. Events (manifest Observed; delivery Not verified)

Subscribed: `avi:confluence:created:page`, `avi:confluence:updated:page`
(docs: summary scope required). Pipeline re-reads `asApp`, stores hash only,
no text; idempotent. **No deletion event** (`avi:confluence:deleted:page`
exists per docs but needs write scope — rejected by approved scope set;
`events.ts` rejects it `UNSUPPORTED_EVENT`). Deleted-page handling today:
discovered only when a later panel read returns 404 → `brokenLink` gap.
Trashed/archived/restored/moved events exist per docs, not subscribed.
Payload shape/frequency/errors live: **Not verified.** Trigger payload is
never trusted as proof of content or access (code rule, Observed).

## Cross-product note (brief §9)

Jira panel reads Confluence **as the requesting user** via the same app
installation's scopes — there is no Jira→Confluence server-side hop. If the
user cannot view the page, result is forbidden/unavailable with no leak.
The app cannot know Confluence content from its Jira installation alone;
both installs (owner-reported Jira+Confluence) share `storage:app` per
installation, keyed by cloudId. Cross-install linkage is by cloudId in
context, not by product events. Details: `PHASE_0_DECISION_RESOLUTION.md`.
