# PHASE_0_DECISION_RESOLUTION.md

Classification per brief §9: Confirmed / Rejected / Pending evidence / Out of scope.
Evidence basis: code (Observed) + official Atlassian docs (cited). **No live
payload exists yet**, so nothing that needs site literals can be "Confirmed".

## D4 — Closed dependency visible in panel?

**Pending evidence** (gate unchanged). Code today: `closedDependencyGaps`
fires when (a) subject not done, (b) link type/direction reads as dependency,
(c) linked issue embeds `statusCategory=done` and `updated` after the
subject's update. But panel delivery (P11) can **never** show it: the
blocker's id is never in `verifiedSourceIds`, so the gap is always hidden,
counted, and blocks `ready`. Two defects to resolve *after* capture:
1. The link's embedded `fields` may be absent on this site (docs examples
   show only `status.name`, sometimes without `statusCategory`/`updated`) →
   rule may never fire at all. Capture must show one closed-blocker link
   with its raw embedded fields.
2. Even when it fires, labelling it `confirmed` overstates: the blocker was
   not separately verified as this user in this request.

Resolution path (not implemented): either request the linked issue
separately *asUser* when a candidate closed dependency appears (extra read,
permission-checked, then P11 can pass), or keep hidden-but-counted and
relabel evidence class. Choose after capture shows embedded-field shape.

## D8 — Parent / Epic membership verifiable?

**Pending evidence.** Code reads neither `parent` nor any Epic-Link custom
field; `memberOf` is type-only with no producer. Docs: subtask `parent`
appears when requested; Epic membership is `parent` (Team-Managed) or a
site custom field `customfield_*` labelled "Epic Link" (Company-Managed) —
the field id/name is instance configuration, undiscoverable from this repo.
Capture: request `parent` + `?fields=*all` (or field list) on one Epic child
and one subtask, record field ids only (redacted). Safe design if confirmed:
request the field explicitly, map to `memberOf`, never infer from text/priority.

## D5 — Open dependency rule?

**Rejected for now (existing decision stands); reconsider only with evidence.**
Docs + code agree: an open `blocks`/`depends on` link is a real dependency
relation, but "open blocker ⇒ gap" is a *policy* judgement, not a payload
fact. Risks are known: site may use Blocks loosely; direction labels are
UI-configured. If capture confirms literal `Blocks`/`Is blocked by` labels
with consistent direction on both sides, Antigravity/owner may approve a
rule later (Phase B/C gate). Until then: graph edges only, no gap, no
`relates to` ever promoted.

## Open vs closed dependency distinction (brief §9)

**Partially confirmed by docs/code, pending site literals.** Distinguishing
needs three verified facts per link: literal type+labels, direction
(inward/outward occurrence), and target statusCategory. Code already
requires all three before firing (substring approximation of #1). The
substring match is the weak point: rename the site link type and the rule
silently changes meaning. Post-capture requirement: match on the full
label triple (`name`+`inward`+`outward`)es exact site literals, unknown
literals → `linksTo` or dropped, never guessed dependency.

## Cross-product context

**Confirmed by design/docs; live scope behaviour Pending.** Jira panel reads
Confluence pages *as the requesting user* (`asUser` + `read:page:confluence`);
the Jira installation alone grants no Confluence content. What Jira-side
code receives: HTTP outcome + (on 200) storage body. What it can never know:
pages the user cannot view (no record built), pages never referenced from
the issue (no search scope — by design), and Confluence-side references
*from* a page *to* Jira (not followed). Trigger path (`asApp`, both
installs) proves change-by-hash only, symmetrically, without text.

## Permission model (leak prevention)

**Confirmed in code; one live unknown.** Rules enforced (Observed):
403≠404 classification in one place (`authz.classifyStatus`); forbidden
pages create no record and leak no id/title/url — only counters and closed
reason codes; panel shows a gap only when every evidence source was verified
as this user in this request (P11); app reads store no text; tenant mismatch
rejected. **Live unknown:** if this site returns 404 (not 403) for
restricted pages, `brokenLink` could falsely name a page id. Capture records
raw statuses; classifier change only on that evidence. Also verify Jira:
embedded linked-issue fields of an issue the user cannot open — if Jira
embeds key/status anyway, our graph stores ids of inaccessible issues
(currently: ids only ever, text never — acceptable, but confirm no title
is embedded-and-stored; code reads only key/status/updated from embeds).

## Deleted Confluence pages (no delete event)

**Confirmed constraint; handling = Pending evidence.** No delete trigger is
possible within approved scopes (needs write scope — rejected). Current
handling is correct-by-design *if* live 404 is honest: next panel read →
404 → `brokenLink` gap naming the id already present in the issue.
If capture shows deleted pages return 410 or a `status:deleted` 200 body,
add that outcome mapping (410 already classifies as notFound). Trashed vs
deleted distinction needs the live `status` field (currently unread).

## Templates

**Pending evidence.** Nothing in code or fixtures distinguishes a template
page; RC-20 asserts a template-text fixture counts as content (synthetic).
Docs: REST v2 exposes `subtype` — plausibly the template marker, unverified
on this site. Research-only next step: capture one known template page and
record `subtype`, `status`, title pattern. Do **not** build template
detection on title heuristics.

## Summary table

| Decision | Status | Blocker (exact) |
|---|---|---|
| D4 closed dependency | Pending evidence | One closed-blocker link's raw embedded fields + literals |
| D8 parent/Epic | Pending evidence | Field id(s) on this site (parent / Epic Link customfield) |
| D5 open dependency | Rejected for now | Needs D4-class evidence + owner policy approval |
| Cross-product | Confirmed (design) / scope live: Pending | Capture page-read 200/body proof |
| Permission model | Confirmed (code) / 403-vs-404 live: Pending | Capture statuses for restricted + missing pages |
| Deleted pages | Confirmed constraint / mapping: Pending | Capture deleted/trashed page status |
| Templates | Pending evidence | Capture one template's `subtype` |
