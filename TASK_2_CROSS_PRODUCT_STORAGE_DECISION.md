# Task 2 — Cross-Product Storage Decision

Date: 10 Dec 2026. Updated: 10 Dec 2026 after architecture review (items A–C).
Scope: how a Jira installation and a Confluence installation of Context
Intelligence can share context, given Forge storage partitioning.

Decision owner: this document records the chosen design. No migration and no new
service.

Status labels used in this document: VERIFIED LOCALLY, VERIFIED WITH FIXTURES,
VERIFIED ON LIVE ATLASSIAN SITE, NOT VERIFIED, BLOCKED. No result is promoted
between them.

## 1. The fact

Atlassian documents it plainly:

> Data stored by your Forge app for one Atlassian app is not accessible from other
> Atlassian apps. For example, data stored in Jira is not accessible from
> Confluence or vice versa.
> — https://developer.atlassian.com/platform/forge/storage-reference/kvs
> (checked 10 Dec 2026)

The same page states that keys are unique per installation, and that quotas are
not shared between installations. The tenant isolation guide adds that Forge
storage is "automatically scoped per app installation".

Consequence for this app: installing it in Jira and in Confluence on one site
creates two installations with two separate Key-Value Store namespaces:

| Installation | Sees | Does not see |
|---|---|---|
| Jira install | issues, Jira trigger events, its own KVS | pages, page events, Confluence KVS |
| Confluence install | pages, page events, its own KVS | issues, Jira trigger events, Jira KVS |

A page event is delivered to the Confluence installation. That installation
cannot read the graph rows the Jira installation wrote, and the reverse is also
true. Any design that assumes one shared store is wrong.

## 2. What this breaks, and what it does not

Breaks:

- A Confluence page event cannot, by itself, update rows in the Jira installation.
- A global "impact list" built from stored signals in the Confluence install is
  invisible to the Jira global page.
- Signals and impact reports created on one side are not a shared queue.

Does not break:

- **The issue panel, when the live read works.** It re-reads the issue and its
  linked pages as the requesting user on every open, and it re-runs the rules.
  Its verdict therefore never depends on a cross-product write. The live read
  from the Jira installation is a separate condition, recorded in section 7.
- **Permission safety.** Re-reading as the user is the correct check in both
  products.
- **Determinism, under equal conditions.** See section 8. Two installations do
  not automatically have equal inputs, rules or permissions.

## 3. Options compared

| # | Option | Works with Forge? | Beginner cost | Risks | Verdict |
|---|---|---|---|---|---|
| 1 | One shared store for both products | No | — | Impossible: storage is per installation | Rejected |
| 2 | Custom Entity Store instead of KVS | Yes, but still per installation | High | Undeletable schema; install blocked until indexes are ACTIVE; does not solve sharing | Rejected for this reason |
| 3 | Jira-side canonical projection, Confluence install holds only its own page rows, panel re-derives at delivery | Yes | Low | Proactive page-driven panel pushes are not possible from the Confluence install; panel correctness depends on the live read in section 7 | **Chosen** |
| 4 | Event relay between installations over a Forge web trigger | Yes, documented module | Medium | New public endpoint, shared secret, replay protection, per-tenant configuration, more attack surface | Not built; recorded as fallback |
| 5 | Scheduled reconciliation on each side | Yes (`scheduledTrigger`) | Low | Eventual only; does not cross installations either | Chosen for retention and retry; design only in `TASK_2_STEP_2_7_DESIGN.md`, not implemented |
| 6 | External database or queue | Out of policy | High | Cost, data residency, security review | Rejected, no approval |

RFC-84 ("cross-product apps") in the Atlassian developer community is the
long-term platform answer. It is not a released mechanism this app can rely on
today, and it changes install rules (an app cannot be migrated back to a single
product while installs exist). Not adopted.

## 4. Chosen design

1. **Each installation owns the rows it can read.**
   - Jira install: `ci-source:jira:*`, `ci-entity:work:*`, `ci-edge:*` for work
     edges, `ci-gap`, `ci-assessment`, `ci-signal` for Jira events.
   - Confluence install: `ci-source:page:*`, `ci-signal` for page events, and
     impact rows for the pages it saw.
2. **The panel is the source of truth for a user's view.** It re-reads as the
   user and re-runs the rules, so it is correct in an installation that has only
   part of the history, provided the live read in section 7 succeeds. If that
   read is refused, the panel degrades and does not fall back to `asApp`.
3. **A trigger reports what it changed, not what a user should see.** A
   Confluence-side report is valid only for a Confluence-side reader. A Jira-side
   resolver re-verifies anything it displays.
4. **No cross-product claim.** The app never says "this page change affected
   PROJ-42" unless the requesting user's own read proves both ends. That is what
   `impactDelivery.ts` enforces.
5. **Confluence-side impact rows are local audit records.** They stay inside the
   Confluence installation, they are reachable only from a Confluence surface,
   and they are not Jira-visible reports. No surface shows them today.
6. **Reconciliation is per installation.** The step 2.7 sweep expires rows and
   retries signals inside the installation that owns them. It is designed, not
   built.
7. **The fallback, if proactive Jira-side notification from a page event becomes
   a requirement:** add a Forge web trigger on the Jira installation, call it from
   the Confluence installation with a per-installation secret, and verify it. That
   needs explicit approval, because it adds a public endpoint.

## 5. Consequences the user must accept

- Two installs are needed for both trigger sets. A Jira-only install gets no page
  events; a Confluence-only install gets no issue events.
- A Confluence install must also be present on the same site and environment for
  the Jira panel to read linked pages. This is a platform requirement for a
  cross-product request. See section 7.
- A page change does not push a badge into Jira from the Confluence side. The
  issue panel reflects it on the next open, and the Jira-side sweep (2.7) will add
  freshness after it is built. Neither is an immediate cross-installation
  notification.
- Impact rows created by a Confluence install stay in that install. They are
  local audit records. They are not shown in the Jira panel or the Jira global
  page.

## 6. Is KVS still the right MVP choice?

Yes. The blocker is a platform partitioning rule, not a storage-engine limit.
Custom Entity Store is partitioned the same way, so a migration would add cost
and risk without fixing sharing. `StorageBackend` keeps the door open.

Verified for this decision (documentation, 10 Dec 2026):

- storage is per installation and per Atlassian product;
- one query supports only `key` + `beginsWith`, max 100 rows, with `nextCursor`;
- `kvs.set` supports `keyPolicy: FAIL_IF_EXISTS` and a relative `ttl` (max 1 year,
  deletion asynchronous up to 48 hours).

## 7. Review item A — Jira-to-Confluence live read

**Question:** can the Jira installation call the Confluence REST API with
`requestConfluence` and `asUser()`, using only the four approved scopes
(`read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`,
`storage:app`)?

**Result: BLOCKED.** The five checks were not run on a live site. There is no
Forge login, no deploy and no install in this session. The `app.id` in the
manifest is also unconfirmed.

The panel path already makes the read: `src/adapters/forgeContext.ts` calls
`api.asUser().requestConfluence(/wiki/api/v2/pages/{id}?body-format=storage)` for
each linked page, and it classifies the status with `classifyStatus`. There is no
`asApp` read in that path.

### 7.1 What the platform documents

- An app that works in more than one product must be installed in each product
  it uses. The install in a product is also the OAuth grant for that product's
  scopes.
  — https://www.atlassian.com/blog/developer/how-to-build-a-cross-product-forge-app-for-jira-and-confluence
  (checked 10 Dec 2026)
- An app installed into Jira grants Jira scopes only, and an app installed into
  Confluence grants Confluence scopes only.
  — https://community.developer.atlassian.com/t/creating-a-jsm-issue-in-a-forge-confluence-macro/75586
  (checked 10 Dec 2026)
- The manifest may declare scopes for both products. The CLI then asks for one
  install per product, on the same site.
  — https://developer.atlassian.com/platform/forge/manifest-reference/permissions
  (checked 10 Dec 2026)
- A reported working cross-product request declares `read:page:confluence` in the
  manifest, installs in Jira and Confluence with the CLI, and calls Confluence
  from a Jira module as the user.
  — https://community.developer.atlassian.com/t/cross-app-requests-in-jira-and-confluence-after-migration-to-forge/97272
  (checked 10 Dec 2026)

### 7.2 What is not documented, and is a risk

A Codegeist 2026 report (6 Dec 2026) shows the same setup failing: every
Confluence call as the app from a Jira module returns `401 Unauthorized; scope
does not match` after a clean install of both products, and the `asUser()` call
loops on the consent screen. No cause is documented, and no fix is confirmed.
— https://community.developer.atlassian.com/t/codegeist-2026-jira-required-app-gets-401-scope-does-not-match-calling-confluence-as-the-app/104572

So the design must treat "Jira install reads Confluence as the user" as a platform
condition to prove, not a fact.

### 7.3 Exact limitations for this app

1. **No Confluence install, no read.** Without an install in Confluence on the
   same site and environment, a Confluence call from the Jira install fails. The
   typical codes are `403` "The app is not installed on this instance" or `401`
   "Unauthorized; scope does not match".
2. **Consent is per user and per product.** The first `asUser()` Confluence call
   may show a consent screen. If that screen loops, the read fails. The panel
   then returns a denied or unavailable answer. It does not use `asApp`.
3. **The manifest has no `app.compatibility` block.** That block is a Preview
   feature for multi-product install through the Marketplace. This app is
   installed per product with the CLI. Both installs must be on the same
   environment as the deploy under test.
4. **The scope grant is not per endpoint.** `read:page:confluence` is the declared
   scope for the v2 page body. Confluence page permissions still apply on top of
   the scope, so a user without page permission must get `403`, never a body.
5. **A missing scope cannot be worked around.** No scope may be added without
   explicit approval. The manifest currently declares one unapproved scope,
   `write:confluence-content`; it is removed because the app makes no writes
   (VERIFIED LOCALLY: every product call in `src/` is a GET).

### 7.4 The five checks and their status

| # | Check | Status | What would prove it |
|---|---|---|---|
| 1 | Read a known linked Confluence page from the Jira panel | BLOCKED | Panel shows a page evidence row with a title; no `errorCode` |
| 2 | Read its body with the page-body scope | BLOCKED | `contentHash` follows page version; excerpt present; `truncated=false` |
| 3 | Repeat as a user without page permission | VERIFIED WITH FIXTURES; live BLOCKED | `403` → gap hidden, `hiddenGapCount>=1`, no page id/title/url in the response |
| 4 | Revoke permission after an initial successful read | VERIFIED WITH FIXTURES; live BLOCKED | Second open suppresses all page evidence; no page id in the payload |
| 5 | The next panel request suppresses all inaccessible evidence | VERIFIED WITH FIXTURES; live BLOCKED | `suppressedEvidenceCount>0`, `hiddenGapCount>0`, assessment excludes those gaps |

Fixture evidence: `context-intelligence/test/panel.test.ts`, tests "AC6: a user
without page access sees a count, no page data", "a forbidden page makes no gap
and leaves no id or url", "a permission revoked after ingestion removes the
earlier gap", and "evidence that becomes inaccessible between assessment and
delivery is suppressed". These prove the suppression logic, not the platform
read.

### 7.5 Procedure for the live run

Do these steps on one site, with both installs on the same environment, before
Task 2.7 starts.

1. `forge login`; `forge lint --non-interactive`. Record the output verbatim,
   especially for `read:page:confluence`.
2. `forge deploy`; `forge install -p Jira`; `forge install -p Confluence`.
3. `forge install list`. Both rows must name the same site and environment.
4. Create an issue with a link to a known page in the remote links, and give the
   page an older `version.createdAt` than the issue `fields.updated`.
5. Open the issue panel as user A, who can read the page. Record the response:
   one `outdatedDocument` gap, page evidence with title and excerpt. Check 1 and 2.
6. Remove user B's page permission. Open the panel as user B. Record the response:
   no page id, title, URL or excerpt; a gap count above zero and no gap rows.
   Check 3.
7. Open the panel again as user A and confirm the gap is shown. Then revoke A's
   page permission. Open the panel as A again. Record the response: all page
   evidence is suppressed, and the same evidence is still suppressed on one more
   open. Checks 4 and 5.
8. If any Confluence call fails, record the exact status and body, the console
   output, the install list, and whether a consent screen appeared. Do not change
   the call to `asApp`. Report BLOCKED with the exact limitation.

Do not add a scope, a web trigger or an `asApp` fallback to make this pass.

## 8. Review item B — the corrected determinism statement

**Equivalent assessments require identical verified source inputs, identical rule
versions and identical user permissions.**

The app is deterministic in the narrow sense: for a fixed input set, the same
rules give the same gaps and the same assessment. It does not follow that a Jira
installation and a Confluence installation give the same assessment for the same
issue.

They do not have the same inputs by default:

- a Jira-only installation has no page history, and a Confluence-only
  installation has no issue history;
- a Jira installation reads linked pages only when the requesting user can read
  them, and only on that request;
- two users can have different page permissions, so the verified input set is
  different even on one installation;
- a linked page that is not reachable, or a read that is refused, reduces the
  input set.

The older wording "the same user read gives the same gaps in either install" was
too strong. It is replaced by this section.

## 9. Review item C — propagation guarantees

What the design does guarantee:

1. **Confluence events update Confluence-local state only.** A page event is
   handled in the Confluence installation. It writes the page source row, the
   signal, the impact row and the audit row in that installation. It writes
   nothing to Jira.
2. **Opening the Jira panel performs fresh permission-aware reads.** It reads the
   issue and each linked page as the requesting user, on every open, and rebuilds
   the gaps from those reads. The result is bounded by what that user can read.
3. **Jira scheduled reconciliation is installation-local.** The step 2.7 sweep
   reads and writes rows in the installation that runs it. It makes no
   cross-installation call. It is designed only; see
   `TASK_2_STEP_2_7_DESIGN.md`.
4. **No immediate cross-installation notification is guaranteed.** A page change
   does not notify the Jira installation. The Jira panel sees the change on its
   next open, if the user can read the page and the live read works. No push, no
   badge, no queue and no webhook exists between installations.
5. **A deleted Confluence page sends no event.** The event needs
   `write:confluence-content`, which the approved read-only set excludes, so the
   trigger is removed. There is no deletion impact report. The stored page row is
   not marked deleted at once. A later user-authorized read that returns 404 can
   produce a `brokenLink` gap. A page the user cannot read still reveals no id,
   title, URL or derived gap. No scheduled `asApp` read exists to compensate.
   This is a deliberate MVP limitation.

This is **not** real-time cross-product propagation. Do not describe it as such in
the UI, the demo, the submission text or the documentation.

## 10. Approved baseline (unchanged by the review)

1. `@forge/kvs` Key-Value Store.
2. Jira and Confluence installation storage stay independent.
3. No migration to Custom Entity Store.
4. No external database or queue.
5. The Jira issue panel stays read-only.
6. Evidence is revalidated as the requesting user before delivery.
7. Confluence-side impact rows are local audit records, not Jira-visible reports.

## 11. Next steps and gates

- The deterministic claim, the propagation guarantees and the live-read
  limitation are recorded here and in `TECHNICAL_ARCHITECTURE.md`.
- `TASK_2_STEP_2_7_DESIGN.md` holds the design for scheduled reconciliation,
  retention and retry.
- Task 2.7 implementation must not start until the design is approved and the live
  read in section 7 is either verified on a live site or accepted as a documented
  limitation.
- Task 3 must not start.

## 12. Not verified

- Live delivery of `avi:confluence:*` events to a Confluence install (no site).
- Any Jira-to-Confluence read, by any identity (no site, no login, no install).
- Whether one deployment with two installs behaves as documented for storage
  separation (documented, not observed here).
- Any web trigger relay: not built, not tested.
- Whether the `asUser()` Confluence consent screen resolves on the target site.
