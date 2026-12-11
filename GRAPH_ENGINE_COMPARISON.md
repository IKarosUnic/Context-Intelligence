# Graphiti vs Cognee — Graph Engine Comparison for Context Intelligence

Date: 10 Dec 2026. Method note: both engines were evaluated against the **same
synthetic CI dataset** (Section 1) using their documented behaviour, not by
running either system. No benchmark was executed in this phase, so performance
rows are architecture-based judgements, marked as such. A runnable spike is
defined in Section 6 if a human wants measured numbers later.

Verdict up front: **adopt neither now.** If a spike is ever approved, trial
**exactly one** — Graphiti if temporal fact queries dominate the proven need,
Cognee if local/no-paid-LLM ingestion and provenance depth dominate. The
deterministic core in Forge stays the source of truth either way.

## 1. Shared synthetic dataset ("CI-SYNTH-1")

One dataset, drawn from the MVP scenario, used for every row below:

- **People:** Ana (developer, assignee), Ben (tech lead), CorpAuth = CI bot identity.
- **Teams/projects:** payments team, project PAY.
- **Jira issues:** PAY-1 "Implement token refresh" (Ana, In Progress),
  PAY-2 "Design token refresh API" (Ben, Done), PAY-3 "Migrate auth client" (Ana, To Do).
  Links: PAY-3 dependsOn PAY-1; PAY-1 relatesTo PAY-2.
- **Confluence:** page P-100 "Token refresh design" v1 (1 Dec) → v2 (9 Dec):
  endpoint changes from `/refresh` to `/oauth/token`, expiry 3600s → 900s.
  Page P-101 "Auth runbook" (unchanged).
- **Events in order:**
  1. 1 Dec — P-100 v1 created; PAY-1 created, links P-100.
  2. 3 Dec — PAY-2 → Done.
  3. 9 Dec — P-100 v2 published (endpoint + expiry change).
  4. 9 Dec — PAY-1 description edited (still says `/refresh`, 3600s) — contradiction.
  5. 10 Dec — Ana views PAY-1.
- **Questions the engines must answer:**
  Q1 (readiness): What context does PAY-1 need, and what is stale?
  Q2 (propagation): Which issues/people are affected by the P-100 v2 change?
  Q3 (historical): What did PAY-1 believe about expiry on 8 Dec vs 10 Dec?
  Q4 (provenance): Show the exact source text behind "expiry is now 900s".
  Q5 (contradiction): PAY-1 text vs P-100 v2 — who wins, and is the loser kept?

## 2. Head-to-head

| Criterion | Graphiti (v0.32.1) | Cognee (v1.6.12) | CI need |
|---|---|---|---|
| Temporal fact representation | **Native strength.** Facts are timestamped edges with valid-from/valid-to windows; episodes anchor facts to source + time. Designed for "what was true when". | Temporal graph: dates from data enter the graph; time-window-scoped queries documented. Nodes carry versions + created/updated stamps. | Q3 needs bitemporal answers. Graphiti models this most directly. |
| Entity resolution | LLM-driven extraction + dedup against existing nodes (documented behaviour; exact merge guarantees not independently verified here). | Extraction documented; a specific dedup/resolution guarantee was **not verified**. | CI keys are deterministic (Jira/Confluence IDs). Neither engine's fuzzy resolution may override source IDs. |
| Relationship tracking | Typed edges between entities; edges themselves temporal. | Entities/relationships/chunks extracted into graph + vector indexes; graph/vector/code queries. | CI needs typed edges (dependsOn, documents, supersedes) with evidence. Both can represent; CI rules must still own edge creation for MVP facts. |
| Document ingestion | Episodes added by your code; extraction pipeline is LLM-based (structured output matters). No Atlassian connectors seen. | `remember/improve/recall/forget` pipelines; many loaders (pypdf etc.); revision records by content hash. Still no Atlassian connector seen. | CI ingestion is Forge triggers + REST + hash compare (already designed). Both engines need custom Atlassian feed code. |
| Change detection | Incremental episode adding; change = new episode invalidating old facts. Detection logic is yours. | Document revisions via content hash; pipeline recovery preserves finished docs after crashes. General auto-change policy per connector not verified. | CI already detects change by source version + hash. Cognee's hash revisions echo this; Graphiti leaves it to CI. |
| Historical queries | **Strong.** As-of queries are the core pitch (hybrid semantic/keyword/graph search over time). | Time-scoped queries documented; but old node/document copies not generally retained for rollback. | Q3: Graphiti stronger on paper. Cognee history is versioning, not full rollback. |
| Evidence provenance | Episodes store source content + timestamps; facts trace to episodes. | Fact → chunk → document → pipeline-run provenance documented; optional append-only hash-chained audit ledger. | Q4: Cognee's chain (incl. ledger) is the richer reference for CI's evidence IDs. |
| Contradiction handling | New facts can invalidate/supersede old ones via validity windows; both sides can remain queryable historically. | Conflict records: competing facts listed, older marked superseded (not deleted), rejected facts retained as evidence; human/API resolution documented. | Q5: Cognee's explicit conflict workflow is closer to a product feature. Graphiti's temporal invalidation is elegant but silent. CI MVP needs a visible "contradictionFlag" gap, not silent supersession. |
| Performance | Not measured. Architecture: LLM call(s) per episode + embedding per fact/node; concurrency configurable. Latency/cost scale with ingestion, not query. | Not measured. Architecture: local GLiNER extraction + onnxruntime embeddings, or LLM pipelines; three local stores by default. | No numbers exist for either on CI-SYNTH-1. Anyone claiming faster today is guessing. Measure in a spike (Section 6). |
| Storage requirements | External graph DB you operate (Neo4j/FalkorDB/Neptune/Relate) + embeddings in DB. Neptune path adds OpenSearch. | Embedded by default: SQLite + LanceDB + Ladybug on local disk; server DBs optional. No DB server required to start. | Cognee starts smaller. Graphiti starts with a database to run, back up, and secure. Both exceed Forge storage ops (zero). |
| LLM/provider independence | LLM + embedder required for ingestion. Provider-swappable (OpenAI default; Anthropic/Gemini/Groq/Azure/local-compatible). OpenAI SDK is a base dependency. | **Best in class here:** local mode needs no paid key (GLiNER + fastembed/onnxruntime). Provider list is long via LiteLLM. | Constraint 7 favours Cognee. But both still need an LLM for quality extraction at scale; local mode quality on Atlassian text is unmeasured. |
| Operational complexity | You build the service: auth, tenancy, ingestion, backups (README states this). Plus telemetry must be disabled for tenants. | You run a library or FastAPI service; large pinned dependency set; beta classifier; three stores to understand. Demo auth-off mode must never reach tenants. | Both are a second product to operate. Forge-native core operates none. |

## 3. Worked answers on CI-SYNTH-1 (documented behaviour, not executed)

- **Q1 readiness:** Neither engine computes CI readiness. Both would return
  related facts; the gap rules (stale document, broken dependency) are CI code
  in either world. Engine adds nothing to the MVP answer.
- **Q2 propagation:** Graph walk from P-100 v2 finds PAY-1 (documents link) and
  PAY-3 (dependsOn PAY-1) once edges exist. Both engines can store those edges;
  creating them from Atlassian events is CI ingestion work either way.
- **Q3 historical:** Graphiti: query facts valid at 8 Dec → "expiry 3600s";
  at 10 Dec → "900s". Cognee: time-scoped query + node versions point the same
  way, with the rollback caveat. Graphiti cleaner on paper.
- **Q4 provenance:** Cognee: fact → chunk → P-100 v2 → run ID, plus optional
  hash-chained ledger. Graphiti: fact → episode (source text + time). Both
  usable; CI must still mint its own evidence IDs for UI display.
- **Q5 contradiction:** Cognee surfaces a conflict record and keeps the loser
  as evidence — closest to CI's `contradictionFlag`. Graphiti would supersede
  the old expiry fact temporally; the PAY-1 description text still contradicts
  until CI's own rule flags it. Product visibility favours Cognee's model.

## 4. Fit against CI constraints

| Constraint | Graphiti | Cognee |
|---|---|---|
| 1 Forge stays the integration layer | Strained: Python service + DB beside Forge | Strained: Python service beside Forge |
| 2 Deterministic core, no LLM | Extraction needs LLM; core must sit outside/above it | Local extraction exists; still non-deterministic extraction |
| 3 Not sole source of truth | OK only as derived store behind Forge | Same |
| 4 Evidence provenance | Good (episodes) | Very good (chain + ledger reference) |
| 5 Tenant isolation/permissions | CI must enforce; engine has none | CI must enforce; engine has none (demo auth-off is a hazard) |
| 6 External backend optional | Fails "optional" if adopted now | Fails "optional" if adopted now |
| 7 No mandatory paid LLM | Paid/hosted LLM effectively mandatory for quality | Local mode satisfies this on paper |
| 8 Small MVP | No (DB + service + tenancy build) | No (service + 3 stores + pipelines) |
| 9 Measurable benefit | Unmeasured | Unmeasured |
| 10 Readiness/Propagation differentiation | Neutral: both are commodities under CI's rules | Neutral: same |

## 5. Recommendation

**Adopt neither for the MVP. Do not run both.** If the Section 9 entry criteria
in OPEN_SOURCE_TECHNOLOGY_AUDIT.md are ever met, pick by dominant proven need:

- Temporal/as-of query pain → **Graphiti** (accept DB ops + LLM extraction cost,
  telemetry OFF, Forge stays source of truth).
- No-paid-LLM ingestion + provenance/conflict workflow pain → **Cognee**
  (accept beta risk, large dependency surface, verify telemetry defaults first).

Until then, steal only the free parts — documented model ideas, implemented in
TypeScript over Forge storage by CI code:

- From Graphiti: valid-from/valid-to on relationship validity; episode-style
  "source record at a time" anchoring for evidence.
- From Cognee: content-hash revisions; fact→chunk→source provenance chain;
  supersede-not-delete conflicts with the loser kept as evidence; append-only
  audit idea for `AuditRecord`.

These are already compatible with `DATA_MODEL.md` (see UPDATED_TECHNICAL_ARCHITECTURE.md).

## 6. If a measured spike is approved later (exact protocol)

1. Implement CI-SYNTH-1 as fixtures (synthetic records only, per Phase 0 rules).
2. Ingest via each engine **separately** (never both in one stack), telemetry off,
   LLM extraction as a toggle.
3. Record: wall time per event, LLM/embed tokens and cost per 1,000 updates,
   Q1–Q5 correctness against expected answers, store size, and ops minutes.
4. Pass bar: must beat the Forge-storage baseline on a pre-agreed metric
   (e.g. Q3 correctness at 100k edges) without breaking constraint 2 or 5.
5. Fail = delete the spike. The adapter interface keeps the core untouched.

## 7. Sources

Graphiti: https://github.com/getzep/graphiti · https://pypi.org/project/graphiti-core/ ·
telemetry https://help.getzep.com/graphiti/other/telemetry ·
Cognee: https://github.com/topoteretes/cognee · https://docs.cognee.ai (temporal graph,
memory versioning, conflicts, storage, LLM providers).
Performance rows are architectural judgements; no timing was measured in Phase 0.5.
