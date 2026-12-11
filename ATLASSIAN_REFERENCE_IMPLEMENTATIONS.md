# Atlassian Reference Implementations — What CI Takes From Each

Date: 10 Dec 2026. Sources inspected directly on GitHub. All five examples live
in `atlassian-labs/forge-inspired` (Apache-2.0). The sixth item is a personal
Atlassian repo. These are reference/demo apps, not production products.
CI adapts **patterns**, re-implemented in strict TypeScript. CI ships no copied files.

Rules for every pattern below:

- Forge stays the integration layer (constraint 1).
- Reads run as the user (`asUser()`); writes wait for a human (constraints 2, 5).
- Every output keeps evidence provenance (constraint 4).
- No cross-product permission is assumed; installs grant scopes explicitly.

## 1. forge-inspired overview

| Example | Modules (per its README) | Language | CI decision |
|---|---|---|---|
| smart-workflow-followup | `trigger`, `jira:globalPage`, 2× `function` | JavaScript | **ADAPT** pattern |
| sprint-ready-agent | `rovo:agent`, 2× `action`, `function` | JavaScript | **ADAPT** pattern |
| implementation-plan-agent | `rovo:agent`, 2× `action`, 2× `function` | JavaScript | **ADAPT** pattern |
| team-pulse-board | `confluence:macro`, `jira:adminPage`, resolver `function` | JavaScript + `@forge/react` | **REFERENCE ONLY** (install lesson) |
| forge-guru-agent | `rovo:agent`, `function`; lab adds `action` (`write:jira-work`) | JavaScript | **ADAPT** pattern (staging lesson) |

Repo facts: Apache-2.0, "Copyright (c) 2026 Atlassian US., Inc.", no NOTICE file,
no releases, latest commit 23 Oct 2026. Exact `@forge/*` versions not verified
(reads rate-limited) — re-check versions in `package.json` before copying any
version number into CI.

## 2. smart-workflow-followup → Task 2 event handling

What it does: when a Jira issue reaches an admin-selected status, the app posts a
configurable comment. Project admins opt in per project on a global page; settings
live in app storage (`storage:app`); comments are auditable in the app.

Patterns CI adapts:

1. **Trigger → policy → write.** Event arrives, a stored per-project policy decides,
   only then does side-effect code run. CI version: trigger → signal → propagate →
   update assessments. The *posting* becomes a delivery record + panel finding;
   any comment post waits for human approval (CI is stricter than the example).
2. **Settings on the global page, values in Forge storage.** CI's dashboard later
   holds per-project toggles (e.g. which gap rules are on) the same way.
3. **Template with placeholders** for message text. CI analogue: finding text built
   from evidence fields by code, never free-form LLM text as the record of truth.
4. **Audit surface in-app.** Every automated comment can be listed. CI's
   `AuditRecord` + dashboard "last checked" follows this.

Do not take: its always-write behaviour. CI constraint: consequential actions need
a human click. Also note it uses a write scope — CI MVP stays read-only.

## 3. sprint-ready-agent → Rovo agent + human confirmation

What it does: a Rovo agent reads a ticket, drafts a structured rewrite, and waits
for the user to type `apply`. Only then does the one write action update the
description.

Patterns CI adapts (this is the canonical CI agent pattern):

1. **Read/write action split.** Separate `action`s for reads and writes, so the
   manifest itself shows the blast radius. CI: `getIssueContext`, `listGaps`,
   `explainGap` (read) vs any future write action (separate, off in MVP).
2. **Propose → confirm → execute.** The agent's draft is not an action. A human
   gesture is the gate. CI uses the same shape in the panel: "Propose update"
   button → review screen → confirm. Stronger than chat-typing, same principle.
3. **Prompt/reasoning separated from output template.** Markdown template owns the
   format; the model fills content. CI: evidence IDs + rule text own the facts;
   any LLM summary only explains inside a fixed schema (Phase 0 rule).
4. **Narrowest possible write.** One field, one action. CI keeps this if writes
   ever arrive: one approved action per run, no generic "edit issue" tool.

## 4. implementation-plan-agent → permission-bounded reads

What it does: Rovo agent reads one Jira issue, drafts a four-part plan, posts it as
one comment. Workshop form: `starter/` baseline vs `solution/`.

Patterns CI adapts:

1. **`asUser()` reads.** Jira calls are bounded by the invoking user's permissions.
   CI Task 1 already does this; this example validates the choice for Rovo actions.
2. **One narrow write** (post one comment) behind the read/write split.
3. **Starter/solution proof checklist.** CI analogue for Codegeist judging:
   a written "what to click, what you must see" checklist per surface
   (Task 1 report Section 7 already starts this).
4. **Warning worth keeping:** starter and solution are separate deployable apps.
   Never let a demo variant overwrite the registered app ID. CI has one app ID;
   variants get separate manifests in scratch folders only.

## 5. team-pulse-board → the cross-product install lesson

What it does: a Confluence macro takes terms from the page title, searches Jira by
JQL, groups issues by status. The resolver queries Jira, so the app must be
installed for **both Confluence and Jira** on the same site. An admin-only Jira
page exists to satisfy the Jira-side install.

Patterns CI takes:

1. **Cross-product = explicit install + explicit scopes.** A Confluence-facing
   surface that reads Jira is a two-product install. CI's panel (Jira) reading
   Confluence page data later will need the same deliberate step — planned in
   Phase 0, never assumed (constraint: no automatic cross-product permission).
2. **Admin page as install anchor.** If CI ever needs a Confluence-side settings
   surface, this shows the shape. Not in MVP scope.
3. **Search terms editable in UI** with the query built from user input —
   CI must validate/sanitise any user-supplied JQL/CQL the same way it validates
   issue keys in Task 1 (`sanitizeIssueKey`).

Decision is REFERENCE ONLY because CI MVP has no macro. The lesson is already
priced into the roadmap; no code pattern is needed yet.

## 6. forge-guru-agent → staged permissions and payload hygiene

What it does: workshop. Baseline Rovo agent answers Forge questions using Rovo's
built-in knowledge, with **no scopes**. Lab 2 adds ideation + Jira ticket creation
via an `action` and `write:jira-work`.

Patterns CI adapts:

1. **Stage permissions by lab/task, not up front.** Baseline needs zero scopes;
   each capability earns its scope when it lands. CI Task 1 = one read scope is
   exactly this discipline. Task 2 adds Confluence scopes only with its first
   Confluence read, with the reason written in the manifest comment.
2. **Action payloads are fragile.** Recent commits fix empty action payloads and
   schema/handler mismatches. CI rule (already in Phase 0): validate every action
   input in code against trusted context; never authorise from model-extracted
   input. Treat this repo's bugs as the warning label.
3. **Teachable starter/solution split** for the demo repo: judges get a working
   baseline first, extras clearly fenced.

## 7. explore-jira-agent-assignment → remote-agent boundary (reference only)

What it is: `rovo:agentConnector` in Forge forwards A2A 1.0 JSON-RPC to a remote
TypeScript service. The remote is a YAML scenario simulator (self-described as not
a production platform): in-memory tasks, Cloudflare Quick Tunnel in the tutorial,
no LLM, no durable storage. Auth: the remote validates Forge Invocation Tokens
against Atlassian JWKS (app ARI audience); `read:jira-work` in the manifest is the
app's Jira scope, a separate thing from FIT auth.

Decision rule worth keeping (from its docs):

- Want Atlassian's hosted agent with your prompt + Forge actions → `rovo:agent`.
- Want **your own** long-running agent handling assigned work → `rovo:agentConnector`
  + remote service you host, secure, and give durable task state.

CI uses the first. The second becomes relevant only if a future capability
(long-running impact analysis over large graphs, custom models) outgrows Forge
Functions. Entry conditions: written business case, stable hosting (no tunnels),
durable task store, secrets management, FIT validation kept, scopes still minimal.
Until then: **REFERENCE ONLY**, no code, no dependency on `@forge-ahead/*` or A2A SDK.

## 8. Pattern → CI implementation map

| Pattern (source) | Lands in CI as | Task |
|---|---|---|
| Trigger → policy → effect; settings in Forge storage; in-app audit (smart-workflow-followup) | Signal processing; per-project rule toggles on dashboard; `AuditRecord` list | Task 2–3 |
| Read/write action split; propose→confirm→execute; narrow write (sprint-ready-agent) | Rovo actions read-only in MVP; panel proposal flow for any future write | Task 3+ |
| `asUser()` reads (implementation-plan-agent) | Already in Task 1 resolver; required for all Rovo actions | Task 1 ✔, Task 3 |
| Cross-product install is explicit (team-pulse-board) | Confluence scopes + install step added deliberately with first Confluence read | Task 2 |
| Staged scopes; validate action payloads (forge-guru-agent) | Scope-per-capability manifest comments; input validation in every action | Task 2–3 |
| `rovo:agent` vs `rovo:agentConnector` decision; FIT at remote boundary (ibuchanan) | ADR record only; no remote agent in MVP | Future |

## 9. Sources

- https://github.com/atlassian-labs/forge-inspired (root + per-app READMEs, LICENSE, commits)
- https://github.com/ibuchanan/explore-jira-agent-assignment (README, manifest, docs/explanation)
- Module facts cross-checked against Phase 0 feasibility (ATLASSIAN_FEASIBILITY.md).
