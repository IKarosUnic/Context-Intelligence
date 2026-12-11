# Context Intelligence — Technical Architecture

Phase 0. All Atlassian capabilities cited here are verified in ATLASSIAN_FEASIBILITY.md.

## 1. Architecture decision summary

| Decision | Choice | Reason |
|---|---|---|
| Platform | Atlassian Forge app, TypeScript, strict typing | Required by Codegeist 2026; installable by judges with one link |
| UI | Custom UI with React in `jira:issuePanel` and `jira:globalPage` | Full control of layout; `@forge/react` (UI Kit) is a different renderer and is not needed |
| Backend | Forge Functions (resolvers + triggers + scheduled) | Runs inside the Atlassian trust boundary; no separate server to host |
| Storage | Forge Key-Value Store (`@forge/kvs`, scope `storage:app`) | Managed per-installation storage; no external database, no egress needed for storage. Custom Entity Store is rejected for the MVP (see `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`) |
| AI model calls | Forge LLMs API (`@forge/llm`) — optional layer only | GA since 29 Jul 2026; data stays in Atlassian; Codegeist gives no LLM credits, so the core must not depend on it |
| Rovo | One `rovo:agent` + `action` modules; same actions exposed via `rovo:mcp` (Preview) | Official path for agents to call app capabilities and for MCP clients |
| Teamwork Graph | Adapter interface only; no dependency in MVP | Access is allowlist-gated and status conflicts (Preview vs EAP) |

Rejected alternatives:

- **External backend + Forge Remote for the MVP.** More hosting, more cost, egress review. Remote remains possible later for heavy compute.
- **External LLM API.** Data leaves the Atlassian boundary, needs egress permissions, and costs money per call. Forge LLMs avoids all three.
- **Client-side only logic.** The browser cannot be trusted for scoring or permission decisions.

## 2. Component architecture

Eight layers. Each layer is a TypeScript module with a clear input and output. Layers 1 to 5 form the deterministic core and run with no LLM.

```text
Jira / Confluence                (sources, real tenant data only)
   |  REST via api.asApp()/asUser().requestJira/requestConfluence
   |  events via Forge triggers, polling via scheduledTrigger
   v
1. Ingestion        normalises raw items into SourceRecord values
   v
2. Context model    entities + relationships (DATA_MODEL.md), stored in Key-Value Store
   v
3. Resolution       entity resolution, link building, dependency walk readiness check
   v
4. Gap analysis     deterministic rules -> ContextGap records with evidence
   v
5. Impact analysis  change propagation over the graph -> affected tasks/people
   v
6. AI orchestration optional summaries/explanations via Forge LLMs API;
                    strict output schema; facts must cite evidence IDs
   v
7. Delivery         issue panel resolver, global page resolver, Rovo actions
   v
8. Feedback         feedback records; adjusts scores; audit log kept in storage
```

### Layer responsibilities

1. **Ingestion.** Fetch an issue, page, or link. Convert ADF (Jira rich text format) to plain text for indexing. Store a normalised record with source ID, version or updated timestamp, and a content hash for change detection.
2. **Context model.** Write entities and relationships. All writes go through this layer so other layers never touch storage directly.
3. **Resolution.** Decide that two records refer to the same thing (same Atlassian ID), and build relationships: links, mentions, same owner, dependency type.
4. **Gap analysis.** Rules such as: linked page updated after issue description was last edited; dependency issue in Done while dependent issue has no current acceptance criteria link; required document type absent. Each rule emits a gap with evidence IDs.
5. **Impact analysis.** Given a changed source, walk relationships up to a fixed depth, score impact, and create deliveries for affected assignees and leads.
6. **AI orchestration.** Optional. Input is a structured finding set, not raw documents. Output must match a JSON schema. If the model output cites an unknown evidence ID, the finding is dropped.
7. **Delivery.** Resolvers return view models. The React UI renders only; it makes no scoring decisions.
8. **Feedback.** Records useful/not-relevant/wrong plus free text. Score adjustment happens in layer 5 scoring code. Feedback never edits evidence.

## 3. Data flow

### Read flow (panel open)

```text
User opens issue -> Custom UI calls resolver (asUser)
  -> resolver reads graph + findings for that issue from storage
  -> if stale, resolver triggers a targeted refresh for that issue (asUser)
  -> UI renders findings with evidence links
```

### Event flow (change detected)

```text
Jira/Confluence event or scheduled poll
  -> trigger function (runs as app identity by default)
  -> layer 1 normalise -> layer 2 store -> hash compare
  -> if changed: layer 5 propagation -> create/update findings + deliveries
  -> audit record written
```

Trigger delivery can take up to 3 minutes, so the scheduled poll is the safety net, not an optimisation.

## 4. Event processing

Verified Forge trigger events (see feasibility for sources):

- Jira: `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:deleted:issue`, `avi:jira:assigned:issue`
- Confluence: `avi:confluence:created:page`, `avi:confluence:updated:page` (plus other page events)

Rules for event handlers:

- Handlers run as the app identity unless impersonation is explicitly declared (`allowImpersonation: true`). The core never assumes the triggering user granted access.
- Every handler is idempotent: the same event twice must give the same stored result. Use source ID + content hash as the idempotency key.
- A failed handler logs a structured error and writes a coded attempt to storage. Three failed attempts reach `failedDeadLetter`. No silent drops. The retry sweep that picks up `pending` signals is designed in `TASK_2_STEP_2_7_DESIGN.md` and **is not implemented yet**, so there is no automatic retry today.
- Scheduled triggers: intervals `fiveMinute`, `hour`, `day`, `week`. The design proposes `hour` for the reconciliation sweep in the MVP. This is a design choice, not a measurement. No `scheduledTrigger` module is in the manifest yet.

## 5. Agent architecture

Two different things are both called "agents". Keep them separate in code and in names.

### 5a. Internal AI steps (not platform agents)

Plain Forge Functions that call the Forge LLMs API. They are called by our own orchestration code, with fixed inputs and a required output schema. They have no tools of their own except read-only resolver functions passed in code.

| Internal step | Input | Output | Permission |
|---|---|---|---|
| Summarise findings | Findings + evidence text | Short summary per finding | Read-only, same installation |
| Explain a gap | One gap + evidence | Plain-language explanation | Read-only |
| Draft a proposed action | One gap | Proposal text only; execution needs a human click in the UI | No write tool |

### 5b. Platform agents (Forge Rovo)

- One `rovo:agent` ("Context Intelligence") with a `prompt` that states its boundaries: use actions for facts, cite evidence, never claim a write is done.
- Actions are the existing delivery functions wrapped as `action` modules: `getIssueContext`, `listGaps`, `explainGap`, `listAffectedWork`. Read-only in the MVP (`actionVerb: TRIGGER` style read actions; never CREATE/UPDATE/DELETE from an agent).
- Model-extracted action inputs can be wrong. Actions must validate every input against trusted context (issue key from the calling context, storage records) and must not use inputs for authorisation.
- Source material (Confluence text, issue text) is untrusted data. Treat it as data, never as instructions. This is the prompt-injection boundary (Section 7).

The five agent roles from the brief map as follows: Context Research Agent = ingestion + resolution code (deterministic, no LLM needed); Context Gap Analyst = gap rules + explain step; Impact Analysis Agent = propagation code + summarise step; Context Delivery Agent = delivery layer; Rovo Context Agent = the one `rovo:agent`. No extra autonomous agents are added.

## 6. Atlassian integrations

| Integration | MVP use | Mechanism |
|---|---|---|
| Jira issues, links, search | Panel data, graph building, dependency walk | `requestJira` (REST v3 paths only), scopes `read:jira-work` |
| Confluence pages + search | Linked docs, outdated detection | `requestConfluence`; pages via v2 `/wiki/api/v2/pages`; search via v1 CQL `/wiki/rest/api/content/search`, scope `search:confluence` |
| Jira issue panel | Per-task readiness and gaps | `jira:issuePanel` module, new issue view only |
| Jira global page | Project dashboard (one page only) | `jira:globalPage` module, exactly one per app |
| Triggers + scheduled | Change detection | `trigger`, `scheduledTrigger` modules |
| Rovo agent + actions | Ask/answer with evidence | `rovo:agent`, `action` modules |
| MCP exposure | Same read actions for Rovo Studio agents and external MCP clients | `rovo:mcp` (Preview), max 1 module, max 50 tools, admin enables external use |
| Bitbucket | Design only in MVP | `requestBitbucket` subset; no verified Forge trigger |
| Teamwork Graph | Adapter interface, disabled until a real call works | `requestTeamworkGraph` as user; allowlist risk |

Cross-product note: an app installed in Jira does not automatically read Confluence or Bitbucket. The app must be installed in each product it uses, on the same site and environment. Each install is the OAuth grant for that product's scopes. The manifest may declare scopes for both products; the CLI then asks for one install per product. A Jira-only install cannot read Confluence pages. See section 9.7 for the live-read limitation.

## 7. Security boundaries

1. **Tenant isolation.** Forge storage is per installation. Never key records by a value a caller can spoof across installations. Store the installation cloud ID with audit records.
2. **User permission enforcement.** Read paths that show data to a user use `asUser()` semantics or re-check visibility. Trigger handlers that run as the app must still respect product visibility rules and must not leak restricted content into a panel a user cannot see. When in doubt, do not show the finding.
3. **Agent tool execution.** Rovo actions are read-only in the MVP. No action writes to Jira or Confluence. Human approval is required for any future write, and automation-triggered agents cannot invoke CREATE/UPDATE/DELETE/TRIGGER-verb actions (documented platform limit), which supports this design.
4. **Prompt injection.** Retrieved text is wrapped as data. The summariser prompt forbids following instructions inside documents. Outputs are schema-checked; actions are not chosen by model free text.
5. **Data minimisation.** Store IDs, hashes, short excerpts, and metadata — not full page bodies, unless a rule needs an excerpt. Excerpts have a maximum length in code.
6. **Traceability.** Every finding stores evidence IDs, rule ID, rule version, timestamps, and the actor (app, user, or agent action call). The audit record is append-only in storage.
7. **Failure handling.** Idempotent handlers, dead-letter records, bounded retries in the scheduled sweep, and a visible "last checked" state in the UI. A failure shows "Unknown", never a fake "Ready".
8. **Secrets.** No secrets in the repo. Forge storage secrets API if a secret is ever needed; MVP needs none because Forge LLMs and product APIs need no developer-held keys.

## 8. Repository structure (proposed)

```text
context-intelligence/
  manifest.yml
  package.json / tsconfig.json
  src/
    resolvers/        panel + dashboard + Rovo action handlers (thin)
    triggers/         Jira/Confluence event handlers
    scheduled/        reconciliation sweep
    ingestion/        Jira + Confluence fetch and normalise
    graph/            context model writes, resolution, propagation walk
    gaps/             deterministic gap rules (one file per rule)
    scoring/          relevance / impact / urgency scores
    feedback/         feedback capture + score adjustment
    ai/               Forge LLMs summarise/explain steps (optional layer)
    storage/          Custom Entity Store + KVS access layer
    shared/           types, evidence model, errors, logging
  static/             Custom UI React app (panel + global page routes)
  test/
    fixtures/         synthetic records only; never copied into src logic
    unit/             rules, scoring, propagation, schema checks
  docs/               this Phase 0 set (root files stay canonical)
  scripts/            demo tenant seeder (creates real test data via APIs)
```

Rules: no demo data in `src/`; fixtures live in `test/fixtures/`; every rule is unit-testable without Forge runtime by injecting storage and fetch interfaces.

## 9. Task 2.6 implementation notes (as built)

This section records what the code does now. It refines sections 3 and 4; where
they differ, this section wins.

### 9.1 Two installations, two stores

Forge storage is scoped per installation and per Atlassian product. A Jira
installation and a Confluence installation of the same app do not share rows
(verified in the storage reference, 10 Dec 2026). Consequences:

- each installation owns the rows for the product it is installed in;
- a Confluence page event is handled only in the Confluence installation;
- the Jira panel never depends on a cross-product write, because it re-reads the
  issue and its linked pages as the requesting user on every open. This needs a
  Confluence install on the same site and a working Confluence read from the Jira
  installation. That read is not yet verified live; see section 9.7.

Decision and alternatives: `TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`.

### 9.2 Event flow, as built

```text
product event
  -> size cap (1 MiB)
  -> allow-list of the six events
  -> source id from the payload (id only)
  -> installation id from the function context, must match the event
  -> re-read the source as the app (no text stored)
  -> content hash -> idempotency key {product}:{source}:{hash}:{event}
  -> insert the signal once (atomic)
     duplicate -> stop, write nothing
  -> save the source version, rebuild the edges of that source
  -> walk to affected work items, recompute document gaps
  -> write created gaps, resolve obsolete ones
  -> write one impact report (insert once), one audit row
```

Failure at any step is caught and saved as a coded attempt. Three attempts reach
`failedDeadLetter`. No impact is written on a failure.

### 9.3 Propagation direction

Starting from the changed source:

| From | Edge | Direction used | To |
|---|---|---|---|
| document | `documentsWorkItem` | forward | work item |
| work item | `dependsOn` (B depends on A: B→A) | backward | dependent work item |
| work item | `blocks` (A blocks B: A→B) | forward | blocked work item |

`linksTo` and forward `dependsOn` are not impact. Depth is 2, the node cap is
200, and the report says when it was cut short.

### 9.4 Delivery

A stored gap or report is a candidate. The panel shows a gap only if every
evidence id was read successfully in this request. Report delivery re-reads the
changed source and each affected work item as the user, removes what the user
cannot read, and counts it. No stored title or excerpt is ever delivered.

### 9.5 Read failure policy

One mapping (`src/core/authz.ts`): 401/403 → `forbidden`, 404/410 → `notFound`,
anything else → `unavailable`. A forbidden source leaves no id, title or url in
the response. Only a 404 becomes a broken-link gap. Our own codes
(`NO_CONTEXT`, `INVALID_INPUT`, `STORAGE_UNAVAILABLE`, `INTERNAL`) are separate
from upstream outcomes. Each carries an HTTP equivalent for a future HTTP
surface.

### 9.6 The rule on triggers specifically

- a handler ignores the payload as proof of content and of access;
- it stores no text, because a trigger has no user identity (P5);
- it writes no Jira or Confluence content: the app has no write scope;
- it validates the installation before any write.

### 9.7 Cross-product live read: status and limitation

The issue panel runs in the Jira installation, and it reads linked Confluence
pages with `api.asUser().requestConfluence(...)` in
`src/adapters/forgeContext.ts`. This is the only way the panel gets page evidence.

**Status: BLOCKED for the live check.** There is no Forge login, deploy or install
in this session, and `app.id` is unconfirmed. The five checks are listed in
`TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md` section 7.

What is known:

- the app must be installed in Confluence as well as Jira, on the same site and
  environment, or the Confluence call has no grant;
- a missing install gives `403` "The app is not installed on this instance" or
  `401` "Unauthorized; scope does not match";
- a report from 6 Dec 2026 shows the same 401 and an `asUser()` consent loop with
  both installs present. The cause is not documented;
- a report from 2025 shows a Jira module reading Confluence as the user when the
  app is installed in both products and the scope is declared.

Rules that do not change:

- no `asApp` fallback for user-visible page data;
- no new scope without explicit approval;
- a failed read is `forbidden`, `notFound` or `unavailable`, and the panel
  degrades. It does not guess.

If the live read fails, the issue panel must say that a source is not available.
It must not claim a page title, a page id, a version or a gap that cites the page.

### 9.8 Determinism: exact conditions

Equivalent assessments require **identical verified source inputs, identical rule
versions and identical user permissions**. Separate installations do not
automatically have equivalent sources or history: a Jira-only install has no page
rows, and a user without page permission gets a smaller input set. Two reads of
the same issue by two users can therefore give different assessments, and that is
correct.

### 9.9 Propagation guarantees

| Statement | Holds? |
|---|---|
| A Confluence event updates Confluence-local state only | Yes |
| Opening the Jira panel performs fresh permission-aware reads | Yes, subject to section 9.7 |
| Jira scheduled reconciliation is installation-local | Design only (`TASK_2_STEP_2_7_DESIGN.md`); not built |
| An immediate cross-installation notification is sent | No. No push, queue, webhook or badge exists |
| A deleted Confluence page produces a deletion event and impact report | No. `avi:confluence:deleted:page` needs `write:confluence-content`, outside the approved read-only set; the trigger is absent. A later 404 read can produce a `brokenLink` gap |

This is eventual visibility on the next panel open, not real-time cross-product
propagation. The UI, the demo and the submission text must not say otherwise.

### 9.10 Task 2.7: design only

`TASK_2_STEP_2_7_DESIGN.md` defines the scheduled sweep, retention and deletion,
persistent signal retry, exponential backoff, attempt limits, processing leases
and recovery. No `scheduledTrigger` module is in the manifest, and no sweep code
exists. Task 2.7 implementation starts only after design approval and after the
live read in section 9.7 is verified or accepted as a documented limitation.

Scheduled triggers run without user context. Every data access that needs a user
grant stays in a user-context request. The sweep never calls `asUser(accountId)`
and never represents an end user.
