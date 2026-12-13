# PHASE_0_JIRA_FINDINGS.md

Labels: Observed (code/docs) / Not verified (live site). No live payload was
obtained — this terminal has no Forge/REST authentication (see
`PHASE_0_ATLASSIAN_EVIDENCE.md` §0).

## A. Issue payload — what the app reads today (Observed)

Panel request (`forgeContext.ts`): `fields=summary,description,status,assignee,issuetype,labels,updated,issuelinks`
plus separate `GET /rest/api/3/issue/{key}/remotelinks`.
Trigger re-read (`forgeTrigger.ts`): same set, `asApp`.

| Field (brief §5A) | Read? | Ingested as | Live availability |
|---|---|---|---|
| Identifier (id) | No (key only) | `jira:{key}` SourceRecord.id | Not verified |
| Key | Yes | sourceId, validated `/^[A-Z][A-Z0-9_]+-\d+$/` | Fixture-tested only |
| Summary | Yes | title (user reads only) | Not verified |
| Description (ADF) | Yes | text + page refs extracted from ADF | Not verified |
| Status | Yes | `status.statusCategory.key` → new/indeterminate/done | Not verified |
| Issue type | Yes (`issuetype.name`) | used only for `epic` carve-out in noOwner rule | Not verified |
| Priority | **No** | — | Docs: present if on screen/permitted |
| Assignee | Yes (`accountId`) | owner; null → noOwner gap | Not verified |
| Reporter | **No** | — (accountId would be redacted in capture) | Not verified |
| Project | **No** | — (derivable from key prefix, not done) | Not verified |
| Parent | **No** — never requested | — | **Unknown on this site; see §B/D8** |
| Epic membership | **No** | — | **Unknown; custom field name is site-specific** |
| Created | **No** (only `updated`) | — | Not verified |
| Updated | Yes | `sourceUpdatedAt`, hash input | Not verified |
| Labels | Yes (capped 200) | `ci:needs-spec` policy label | Not verified |
| Components / Fix versions | **No** | — | Not verified |
| Issue links | Yes (`issuelinks`, capped 50, `linksTruncated` flag) | IssueLinkRef{key,type(lower-cased name),direction,statusCategory?,updatedAt?} | Not verified |

Docs basis: Jira REST returns only fields on screens the user may view; a
requested-but-absent field is simply missing from `fields` (no error). Our
ingest treats missing as null/empty — safe, but `descriptionUnavailable` is
hard-coded `false` in the panel path today, so an absent description reads
as empty (D6: fact, not defect).

## B. Relations (Observed code mapping + official docs; literals Not verified)

Code (`ingest.ts`, `graph.ts edgeFromIssueLink`): reads `type.name`,
`inwardIssue`/`outwardIssue`, and — **only if the linked issue object carries
`fields`** — `status.statusCategory` and `fields.updated`. Maps by substring:
`blocks`/`blocked` → outward=`blocks`, inward=`dependsOn`; `depends` →
`dependsOn`; `relates`/`cloners` → `linksTo`; **all other types dropped**.

| Relation | Literal type name on this site | Direction rule (code) | Source / target | Observable meaning | In payload? | Permission needed | Can we verify other issue state? |
|---|---|---|---|---|---|---|---|
| Blocks | Unknown — `Not verified` | outwardIssue present → this issue blocks target | source=this issue when outward | Docs: UI label semantics; API gives `inward`/`outward` label pair | Yes if `issuelinks` requested | Browse project on both issues (REST permission) | Only statusCategory/updated **if embedded fields present**; else no |
| Is blocked by | Unknown | same link seen from other side: inward + `blocks` → `dependsOn` | target=the blocker | as above | Yes | as above | as above |
| Depends on | Unknown | `depends` substring, any direction → `dependsOn` to linked key | — | **Risk:** direction ignored for `depends`; relies on label set by site config | Yes | as above | as above |
| Relates to | Unknown | `linksTo` edge only; never a dependency (correct) | — | generic link | Yes | as above | not used by rules |
| Duplicate / Duplicates | Unknown | **dropped** (no substring match) | — | — | Yes in payload | — | n/a |
| Clones / Cloners | Unknown | `cloners` → `linksTo`; `clones` dropped | — | — | Yes | — | n/a |
| Parent–child (subtask) | n/a (field, not link) | **not read** | — | subtask of parent | Only if `parent` requested | Browse parent project | Unknown |
| Epic membership | n/a (field) | **not read**; `memberOf` type-only | — | issue in Epic | Site-specific field (`parent` or `customfield_*` Epic Link) | view field permission | Unknown |

Official warning (Atlassian issue-linking model guide): direction semantics
live in the UI labels (`type.inward`/`type.outward`), **not** in the
`inwardIssue`/`outwardIssue` field names. Current code uses field presence
for direction and substring on `name` — acceptable only if live literals
confirm e.g. name=`Blocks`, inward=`is blocked by`, outward=`blocks`.
That confirmation is exactly what the capture must supply (one link of each
kind, both sides if possible). Until then: **Inferred, not confirmed.**

## C. Dependencies — checkable cases

From code (`rules.ts closedDependencyGaps`, panel P11):

- **Open issue blocked by open issue:** no rule fires (correct; D5 open-rule
  does not exist by decision). Only graph edge `dependsOn`/`blocks` recorded.
- **Open issue, blocker done, blocker updated after issue:** gap produced
  (`brokenDependency`) **but hidden in panel** — evidence id `jira:{blocker}`
  is never in `verifiedSourceIds` (only the issue itself and readable pages
  are), so P11 always suppresses it; it increments `hiddenGapCount` and
  blocks `ready` via `hidden_gaps_present`. Observed in code; labelled
  `confirmed` when produced, which overstates certainty — see Decisions.
- **Closed issue that blocked others:** rule skips done issues as subjects.
- **Inverse relation:** handled only via inward `blocks` → `dependsOn`.
  A `depends on` link created from the other side depends on site labels.
- **Inaccessible linked issue:** if embedded `fields` absent → statusCategory
  null → rule cannot fire (safe, silent). If the whole issue read 403s, panel
  degrades with no ids revealed. Not verified live which shape occurs.
- **Nonexistent linked issue:** Jira does not return links to deleted issues
  in `issuelinks` (docs); untested here.
- **Incomplete links:** cap 50 → `linksTruncated` → detection incomplete,
  score null. Remote-link failure → `discovery_remote_links_failed`.

## D. Events (manifest Observed; delivery Not verified)

Subscribed: `avi:jira:created:issue`, `avi:jira:updated:issue`,
`avi:jira:deleted:issue` (scope `read:jira-work`, per docs). Handler
(`forgeTrigger`/`eventPipeline`): payload id only → `asApp` re-read → hash →
idempotent signal → edge refresh → impact plan. Deleted issue → record kept,
marked deleted, text cleared, **no read attempted**. Not subscribed:
issue-link created/deleted events exist per docs — adding them is a manifest
change (needs coordinator/owner decision, out of Phase 0 scope).
Frequency/errors/latency: **unknown until live capture or a test issue
change by the owner.** No destructive test was performed.
