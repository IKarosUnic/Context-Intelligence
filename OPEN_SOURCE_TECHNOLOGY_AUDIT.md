# Context Intelligence — Open-Source Technology Audit (Phase 0.5)

Date: 10 Dec 2026. Method: each repository was inspected directly (LICENSE,
pyproject/package files, README, releases, commit history). Facts not verified
are marked "not verified". No code was adopted in this phase.

Decision words: ADOPT = use as-is in the product. ADAPT = reuse code/patterns
with changes. REFERENCE ONLY = read and learn, ship no code. DEFER = possibly
later, not now. REJECT = do not use.

Constraints applied to every candidate (from the brief):

1. Forge is the Atlassian integration layer.
2. The deterministic core stays independent of LLMs.
3. The graph engine must not be the sole source of truth.
4. Every finding keeps evidence provenance.
5. Tenant isolation and source permissions are enforced by CI, not assumed.
6. An external backend is optional until necessity is proven.
7. No mandatory paid LLM APIs.
8. Small, independently deployable MVP.
9. No dependency without measurable benefit.
10. Contextual Readiness and Context Change Propagation stay the differentiators.

## Summary of decisions

| Candidate | License | Decision | One-line reason |
|---|---|---|---|
| getzep/graphiti | Apache-2.0 | **DEFER** (reference for data model) | Strong temporal model, but Python + external graph DB + mandatory LLM extraction breaks constraints 2, 6, 7 today |
| topoteretes/cognee | Apache-2.0 | **DEFER** (reference for ingestion/provenance patterns) | Rich memory platform and local mode, but large surface, beta status, still a Python service, not a Forge fit |
| atlassian-labs/forge-inspired | Apache-2.0 (Atlassian) | **ADAPT** (patterns only, re-typed in TypeScript) | Official Forge patterns for triggers, Rovo agents, human-confirmed writes. Ship no copied JS as-is |
| ibuchanan/explore-jira-agent-assignment | Apache-2.0 (Atlassian) | **REFERENCE ONLY** | Remote-agent connector with FIT validation. Useful only if a remote agent is ever needed; the sample itself is a simulator |
| leomariga/ProactiveAgent | BSD-3-Clause | **REJECT** for code; note the timing idea | One-release Python library (last release Oct 2025), OpenAI-only provider shipped, in-memory state, no propagation machinery |

No candidate is ADOPT. That is deliberate: the MVP must stay small, Forge-native,
and LLM-independent. Two candidates are worth a measured spike later (Section 9).

---

## 1. getzep/graphiti

| Field | Verified fact |
|---|---|
| License | Apache License 2.0. No project NOTICE file at repo root. LICENSE appendix keeps the generic template copyright line; package authors are listed in `pyproject.toml`. |
| Latest version | `graphiti-core 0.32.1` (24 Nov 2026); MCP server release `mcp-v1.1.5` (24 Nov 2026) |
| Activity | Push on 7 Dec 2026; ~33.4k stars, ~3.5k forks. Exact 6-month commit count: not verified (API rate limit). |
| Language | Python (primary). Not TypeScript. |
| Direct dependencies | `pydantic`, `neo4j`, `openai` (base dep), `httpx`, `tenacity`, `numpy`, `python-dotenv`, `posthog`, `certifi` |
| Storage | Neo4j, FalkorDB, Amazon Neptune (+ OpenSearch), Relate (embedded). You supply and operate the database. |
| LLM/embedding | Required for ingestion. Defaults to OpenAI; Anthropic, Gemini, Groq, Azure, Voyage and OpenAI-compatible (incl. local) endpoints documented. |
| Telemetry | On by default via PostHog: anonymous UUID, OS/Python/arch, version, provider labels. No content, keys, queries, IPs, paths. Disable with `GRAPHITI_TELEMETRY_ENABLED=false`. |
| Security duties | README assigns auth, authorisation, tenant isolation, and input controls to the service builder. SECURITY.md is minimal. |
| Commercial use | Permitted under Apache-2.0 with notice/attribution duties (see COMMERCIAL_LICENSE_COMPLIANCE.md). No trademark grant. |

Fit analysis:

- TypeScript/Forge fit: **none direct.** Python library. It cannot run inside
  Forge Functions. Use would mean a separate Python service (Forge Remote or
  external MCP) plus a graph database — a second deployment, second auth model,
  and data egress for extraction. That directly pressures constraints 1, 6, 8.
- Deterministic core (constraint 2): Graphiti ingestion extracts facts with an
  LLM.-ci's gap rules and propagation must work with no LLM. Graphiti can only
  sit *behind* the deterministic core as an optional enrichment, never inside it.
- Source of truth (constraint 3): acceptable only if Forge storage keeps the
  authoritative records and Graphiti holds a derived copy. That doubles storage
  and sync work for the MVP.
- Provenance (constraint 4): episodes carry source content and timestamps, which
  maps well to evidence. But CI still needs its own evidence IDs for display.
- Cost: graph DB hosting + backups (+ OpenSearch for Neptune) + per-episode LLM
  and embedding calls. No vendor estimate exists; cost scales with ingestion volume.
- Data governance: with hosted providers, episode text leaves for extraction.
  Local/OpenAI-compatible endpoints change that path but add ops work.
  Telemetry must be disabled (`GRAPHITI_TELEMETRY_ENABLED=false`) in any trial.

**Decision: DEFER.** Use its temporal fact model (valid-from / valid-to edges,
episode provenance, hybrid search) as a reference for `DATA_MODEL.md` evolution.
Revisit only after the Forge-native MVP proves a measured need for temporal
graph queries that Custom Entity Store cannot serve. Entry condition in Section 9.

## 2. topoteretes/cognee

| Field | Verified fact |
|---|---|
| License | Apache License 2.0, "Copyright 2024 Topoteretes UG". No root NOTICE file found. |
| Latest version | `v1.6.12` (4 Dec 2026). Package classifier: Development Status :: 4 - Beta. |
| Activity | Push 10 Dec 2026; ~33.9k stars. Exact 6-month commit count: not verified. |
| Language | Python primary (TypeScript/JS also present in repo). |
| Core dependencies | Large pinned set: FastAPI, SQLAlchemy + aiosqlite, LanceDB, Ladybug, LiteLLM, `openai`, GLiNER (local extraction, downloads models on first use), onnxruntime embeddings, `cryptography`, `rdflib`, `pypdf`, `structlog`, and many more. PostHog is an optional extra. |
| Storage defaults | SQLite (relational), LanceDB (vectors), Ladybug (graph). No separate server needed by default. Other backends via config/extras (Neo4j, Postgres+pgvector, etc.). |
| LLM/embedding | Not required for the local quickstart (GLiNER + local embeddings). With a key, OpenAI is default; many providers documented (Anthropic, Gemini, Azure, Bedrock, Groq, Ollama, LM Studio, llama.cpp, HF). |
| Modes | Python library/CLI, REST API, UI, MCP server. Docker not needed for library use; API demo uses Docker; MCP service needs Docker. |
| Telemetry/governance | PostHog listed as optional extra. Full payload/defaults/retention not verified — must be checked before any trial. Self-hosting is documented; that alone is not a compliance guarantee. |
| Commercial use | Permitted under Apache-2.0 with standard duties. No source-disclosure duty for the licensed work itself. |

Capability notes (documented): temporal graph with time-scoped queries; node
versions with created/updated stamps (old copies not generally kept for
rollback); content-hash document revisions; provenance from fact to document,
chunk, and pipeline run; optional append-only hash-chained audit ledger;
conflict records where older facts can be superseded, not deleted, and rejected
facts stay as evidence. Entity-resolution/dedup guarantees: **not verified** in
the sources checked.

Fit analysis:

- Forge fit: **none direct.** Python service/library. Same external-backend
  problem as Graphiti, plus a much larger dependency and configuration surface.
- Constraint 7 (no mandatory paid LLM): Cognee is the better of the two here —
  the local GLiNER + onnxruntime path runs without a paid key. But first-use
  model downloads, CPU/RAM, and pipeline quality on Atlassian text are unmeasured.
- Constraint 8 (small MVP): fails today. Standing up FastAPI + three stores +
  pipelines to serve what Forge storage + rules do in Task 2 is not measurable benefit.
- Constraint 3/4: provenance and audit-ledger ideas are genuinely good references
  for CI's evidence model. Conflict-supersede semantics also match DATA_MODEL.md
  (mark resolved/superseded, never delete audit history).
- Beta status (packaging classifier) matters for an enterprise product claim.

**Decision: DEFER.** Reference its provenance, revision-by-hash, and
conflict-handling patterns now. Revisit only through the same measured spike as
Graphiti (Section 9), and never both at once (see GRAPH_ENGINE_COMPARISON.md).

## 3. atlassian-labs/forge-inspired

| Field | Verified fact |
|---|---|
| License | Apache License 2.0. README: "Copyright (c) 2026 Atlassian US., Inc." No standalone NOTICE at root. |
| Releases | None. Latest commit 23 Oct 2026 ("Rebuild Forge Guru + align Implementation Plan"), with recent fixes. |
| Structure | Collection of independent Forge apps. Two are workshops with `starter/` + `solution/` variants. |
| Languages | JavaScript/JSX in the examples (not TypeScript). Exact `@forge/*` versions: not verified (reads were rate-limited). |
| Status label | Reference/demo and workshop material — **not production-hardened products** (their own framing). |

Per-example findings and reusable patterns (detail in
ATLASSIAN_REFERENCE_IMPLEMENTATIONS.md):

- **smart-workflow-followup** — `trigger` + `jira:globalPage` + functions;
  per-project settings in app storage; posts a templated Jira comment on status
  events; auditable. Pattern: event → policy check → write, with admin settings UI.
- **sprint-ready-agent** — `rovo:agent` + 2 `action`s + function; read/write action
  split; the agent drafts, a human types `apply`, only then does the single write
  action update the description. Pattern: proposal-then-confirm. This matches CI's
  human-approval rule exactly.
- **implementation-plan-agent** — `rovo:agent` + 2 `action`s + 2 functions;
  `asUser()` Jira calls (user-bounded access); sole write posts one comment;
  starter/solution workshop split. Pattern: read actions return facts, write is narrow.
- **team-pulse-board** — `confluence:macro` + `jira:adminPage` + resolver;
  must be installed for **both** Confluence and Jira on one site; JQL search from a
  Confluence macro. Pattern: cross-product install is a real operational step
  (validates Phase 0 constraint: never assume cross-product permission).
- **forge-guru-agent** — `rovo:agent` baseline with no scopes, then a lab adds an
  `action` + `write:jira-work`. Recent fix commits (empty payloads, schema/handler
  issues) show action payload handling is fragile — validate inputs in code.

What is absent across all five (per their READMEs): `rovo:mcp`, `scheduledTrigger`,
direct external LLM calls, storage in most. So they do not solve CI's scheduled
sweep, MCP bonus, or LLM layer. They solve the agent-interaction shape.

Fit analysis: **high pattern fit, zero copy fit.** The modules and flows match
CI's design (Task 1 already uses `asUser()`; Task 2+ agents will reuse the
read/write split and confirm-before-write flow). But the code is JavaScript,
demo-grade, and unversioned here. CI uses strict TypeScript (Task 1), so any
reuse is a rewrite of the pattern, not a copy of files. Apache-2.0 permits both.

**Decision: ADAPT (patterns only).** Adopt the four named patterns into CI's
design docs and later code, re-implemented in strict TypeScript. Do not vendor
these apps, do not deploy them, and fix none of their demo shortcuts by copying.

## 4. ibuchanan/explore-jira-agent-assignment

| Field | Verified fact |
|---|---|
| License | Apache License 2.0, "Copyright (c) 2025 Atlassian US., Inc." No NOTICE found at top level. |
| Maintenance | 42 commits; dated groups Aug–Sep 2026; latest commit date not exposed in the excerpt; archived flag not verified. Personal (ibuchanan) repo, not an `atlassian-labs` product. |
| What it is | A Jira `rovo:agentConnector` reference: Forge forwards A2A 1.0 JSON-RPC to a remote service. The included remote is a **YAML scenario simulator**, explicitly "not a production agent platform". |
| Stack | TypeScript/JavaScript + Node 24 remote (Express 5, `@a2a-js/sdk`, `@forge-ahead/*` packages). Forge app declares the connector + remote endpoint. |
| Auth | Remote validates Forge Invocation Tokens (FIT) against Atlassian JWKS (app ARI as audience). Manifest also holds `read:jira-work` (the app's Jira scope, separate from FIT auth). |
| Hosting in tutorial | Local remote on port 3000 behind a Cloudflare Quick Tunnel (expiring URL). In-memory task state; no durable storage, event store, or relay — stated in the repo. |
| LLM | None in the sample. A production version would add its own model/tools in the remote. |
| Cost | No inference spend in the simulator. Real cost = remote hosting + model use. No pricing documented. |

Reusable value: the connector-vs-agent decision guide (`rovo:agent` for
Rovo-managed prompt+actions; `rovo:agentConnector` for your own long-running
remote agent), thin-connector manifest shape, FIT validation at the remote
boundary, and task lifecycle handling (polling vs streaming, pause/cancel/resume,
artifacts).

Fit analysis: CI's MVP uses **no remote agent at all** — Forge functions, an
optional `rovo:agent`, and optional Forge LLMs. A remote agent would add hosting,
secrets, durable task storage, and a second security boundary for no MVP benefit
(constraints 1, 6, 8). The repo is also a personal exploration with an in-memory
simulator; none of its runtime code is production material. Its documentation,
however, is the clearest available guide to the connector pattern.

**Decision: REFERENCE ONLY.** Keep the decision rule and FIT notes for the day a
remote agent is justified (e.g. heavy analysis that cannot run in Forge).
Ship none of its code. Revisit only with a written remote-agent business case.

## 5. leomariga/ProactiveAgent

| Field | Verified fact |
|---|---|
| License | BSD 3-Clause, "Copyright (c) 2025, Leonardo Mariga". No NOTICE found at root. |
| Maintenance | 35 commits, Sep–Oct 2025. One release, `0.1.1` (16 Oct 2025; also on PyPI). No activity verified after that date. Single author. |
| What it is | Python library (≥3.12) that makes a conversational agent decide *whether and when* to speak: wake intervals, sleep calculator, decision engine, background thread, in-memory message list. |
| Dependencies | Runtime: `openai>=1.108.0` only. Shipped provider: OpenAI (`gpt-5-nano` in quickstart). Provider interface exists; no other provider shipped. |
| Persistence/security | In-memory conversation state. Messages go to the configured (hosted) provider. No documented persistence, encryption, access-control, or privacy model. No server/deployment stack. |
| Relevance | Addresses agent speaking-time, **not** context monitoring, change detection, entity resolution, impact analysis, or propagation. A different `THUNLP/ProactiveAgent` exists and is unrelated — do not confuse them. |

Fit analysis: the product overlap is one idea — "evaluate on a timer, not only on
a prompt" — which CI already gets from Forge `scheduledTrigger` + triggers with
deterministic rules. The library adds a Python process, an OpenAI dependency, and
in-memory state, while providing none of the Radar/propagation machinery
(connectors, change detection, graph, policy, audit). Maintenance has been quiet
since its single release. BSD-3-Clause would permit reuse, but there is almost
nothing worth reusing beyond a concept we already have natively in Forge.

**Decision: REJECT** (for code adoption in any form). Record the timing concept
as prior art in the Radar design notes. If a future delivery-policy task needs a
reference for wake/quiet-hour logic, re-read it then — do not depend on it.

---

## 6. Security and data-governance comparison

| Concern | Graphiti | Cognee | forge-inspired | ibuchanan remote-agent | ProactiveAgent |
|---|---|---|---|---|---|
| Where tenant data goes | Your graph DB + chosen LLM/embedder (leaves env if hosted) | Your stores; leaves env only via configured hosted providers | Stays in Atlassian (Forge) except declared egress (none described) | Remote service you host; FIT-validated | Hosted OpenAI by default |
| Telemetry | PostHog on by default; disable via `GRAPHITI_TELEMETRY_ENABLED=false`; no content collected | PostHog optional extra; defaults not verified — check before any use | None described | None described (simulator) | None described |
| Tenant isolation | **Your duty** (README says so) | You configure; single-user demo mode disables access control — never use for tenants | Per-installation Forge storage | Your duty; in-memory tasks, no tenancy story | None (single-process memory) |
| Permission enforcement | Your duty | Your configuration | `asUser()` in examples; Forge scopes | FIT auth at boundary; scopes still separate | None |
| Audit/provenance | Episode source + timestamps | Fact→chunk→run provenance; optional hash-chained ledger | Comments auditable in-app (followup example) | Task lifecycle events | None |
| Maturity signal | Active, v0.32.x, SECURITY.md thin | Active, v1.6.x but classifier = Beta | Atlassian Labs demos, no releases | Personal exploration, simulator | 1 release, quiet since Oct 2025 |

## 7. Operational cost drivers (no invented prices)

- **Graphiti:** graph DB hosting + storage/backups; OpenSearch if Neptune;
  LLM tokens per episode for extraction; embedding tokens per fact/node;
  app compute for your own service layer (auth, tenancy, ingestion) — all unpriced here.
- **Cognee:** local mode can avoid paid APIs (GLiNER + onnxruntime on CPU;
  first-use model downloads); costs move to CPU/RAM, disk/object storage, and
  any server DBs or deployed API/UI/MCP. Hosted-provider mode adds token costs.
- **forge-inspired patterns:** none. They run inside Forge; cost stays Forge invocation/storage usage.
- **Remote agent (ibuchanan pattern):** your hosting + (if added) model spend + durable task storage you must build.
- **ProactiveAgent:** OpenAI tokens per evaluation, plus a Python process to run. Moot under REJECT.

## 8. What this means for the MVP (12 days to Codegeist deadline at audit time)

Nothing in this audit changes the Task 2 plan. The Forge-native deterministic
core (ingestion → graph in Forge storage → gap rules → propagation) remains the
product. The two graph frameworks would each add a Python service, a database,
and an LLM dependency — the opposite of "small and independently deployable"
with 12 days left. Their value now is design reference:
Graphiti's temporal edge/episode model and Cognee's provenance, hash revisions,
and supersede-not-delete conflicts all map onto `DATA_MODEL.md` improvements
that cost nothing to adopt as *model ideas* (see UPDATED_TECHNICAL_ARCHITECTURE.md).

## 9. Revisit conditions (measurable entry criteria)

A graph-engine spike may start only when **all** of these are true:

1. The Forge-native core is shipped and measured (gap precision, propagation
   latency, storage growth) on a real tenant.
2. A specific query class is proven unservable within Forge storage limits
   (e.g. bitemporal "as-of" questions over 12+ months of facts at >100k edges).
3. Exactly **one** engine is trialled, behind CI's existing graph adapter
   interface, with Forge storage kept as source of truth and a sync/evidence
   export proven both ways.
4. Telemetry is verifiably off, data egress is documented per tenant, and a
   cost-per-1,000-updates figure is recorded from the trial.
5. LLM extraction is a toggle: with it off, CI behaviour is byte-identical.

Until then: DEFER stands. See GRAPH_ENGINE_COMPARISON.md for the head-to-head
and ARCHITECTURE_DECISIONS.md (ADR-004) for the formal record.

## 10. Sources

- Graphiti: https://github.com/getzep/graphiti (LICENSE, pyproject.toml, README, SECURITY.md),
  https://pypi.org/project/graphiti-core/, telemetry docs https://help.getzep.com/graphiti/other/telemetry
- Cognee: https://github.com/topoteretes/cognee (LICENSE, pyproject.toml), https://docs.cognee.ai
- forge-inspired: https://github.com/atlassian-labs/forge-inspired and per-app READMEs
- explore-jira-agent-assignment: https://github.com/ibuchanan/explore-jira-agent-assignment
- ProactiveAgent: https://github.com/leomariga/ProactiveAgent (LICENSE, pyproject.toml, agent.py)

License summaries here are engineering notes, not legal advice.
