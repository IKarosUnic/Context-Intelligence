# Context Intelligence — Updated Technical Architecture (Phase 0.5)

This document updates `TECHNICAL_ARCHITECTURE.md` after the open-source
evaluation. It does not replace Phase 0. Where they conflict, this file wins
and ARCHITECTURE_DECISIONS.md records why. Phase 0 files remain unchanged.

## 1. What changed and what did not

Did not change:

- Forge is the only Atlassian integration layer. No external backend in the MVP.
- The deterministic core (ingestion → model → resolution → gaps → propagation →
  delivery → feedback) works with no LLM (Task 1 contract already proves the shape).
- Forge storage (Custom Entity Store + KVS) is the source of truth.
- Every finding carries evidence IDs. Reads are `asUser()`. Writes need a human.

Changed (model improvements taken as *ideas*, implemented in TypeScript by CI):

| Idea | Source | Where it lands |
|---|---|---|
| Validity windows on facts/edges (valid-from, valid-to) | Graphiti | `Relationship`: add `validFrom`, `validTo` (nullable). Enables Q3-style "what was true on 8 Dec" without a graph DB. |
| Episode anchoring: each fact traces to a dated source snapshot | Graphiti | `Signal` + `SourceRecord` already carry this; keep `sourceUpdatedAt` on every gap's evidence. No new entity. |
| Content-hash revisions for documents | Cognee | Already the change-detection mechanism (`contentHash`). Add `previousHash` on `SourceRecord` updates so a delivery can say "changed from v1 to v2". |
| Provenance chain fact → chunk/excerpt → source → run | Cognee | `ContextGap.evidenceIds` stays; add `ruleId`/`ruleVersion` display in UI (already in model). Optional later: hash-chained audit — deferred, see ADR-006. |
| Supersede, never delete; loser stays as evidence | Cognee | `ContextGap.resolvedAt` + new `supersededById` (nullable). Contradiction gaps keep both sides linked. Matches DATA_MODEL invariant 4. |
| Read/write action split; propose → confirm → execute | forge-inspired (sprint-ready, implementation-plan) | Rovo actions in Task 3+ are read-only; any future write action is separate and gated by a panel confirmation flow. |
| Trigger → policy → effect; settings in Forge storage | forge-inspired (smart-workflow-followup) | Task 2 handlers follow this shape; dashboard later hosts per-project rule toggles. |
| Staged scopes, one per capability | forge-guru-agent + Phase 0 | Manifest comments state the reason per scope. Task 1 = `read:jira-work` only. |
| `rovo:agent` vs remote `agentConnector` decision rule | explore-jira-agent-assignment | Recorded as ADR-005. MVP: `rovo:agent` only. No remote agent. |

Explicitly not adopted: Graphiti runtime, Cognee runtime, ProactiveAgent code,
ibuchanan simulator/A2A code, any Python service, any external graph database,
any new npm dependency. See OPEN_SOURCE_TECHNOLOGY_AUDIT.md for decisions.

## 2. Updated component view

```text
Jira / Confluence (Forge triggers + scheduled sweep + REST asUser/asApp)
   |
1. Ingestion      SourceRecord (id, url, hash, previousHash, excerpt, sourceUpdatedAt)
   |
2. Context model  ContextEntity + Relationship (validFrom/validTo)
   |               Stored in Custom Entity Store = SOURCE OF TRUTH
3. Resolution     ID-based entity resolution (deterministic; no fuzzy matching in MVP)
   |
4. Gap analysis   Rules -> ContextGap (evidenceIds required; supersededById nullable)
   |
5. Propagation    Graph walk over relationships (bounded depth) -> affected work/people
   |
6. AI (optional)  Forge LLMs summaries only; schema-checked; toggleable; off = same facts
   |
7. Delivery       Panel / dashboard resolvers; Rovo read actions (split from any write)
   |
8. Feedback       Verdicts adjust scores only; audit append-only
```

Optional future adapter (not built): `GraphEngineAdapter` interface between
layer 2 and storage, implemented today by Forge storage. A later Graphiti or
Cognee spike would implement the same interface as a *derived* store. Entry
criteria: OPEN_SOURCE_TECHNOLOGY_AUDIT.md Section 9. The adapter must never
become the source of truth (constraint 3), and evidence export must work both ways.

## 3. Data-model deltas for Task 2 (forward-compatible, cheap now, costly later)

Add to `DATA_MODEL.md` entities when Task 2 implements them — listed here so
Task 2 does not repaint:

- `SourceRecord.previousHash?: string` — hash before the latest change.
- `Relationship.validFrom: datetime`, `Relationship.validTo?: datetime` —
  set `validTo` when a link is replaced/removed; keep the row (history).
- `ContextGap.supersededById?: string` — set when a newer gap replaces this one.
- `Signal.idempotencyKey` — already implied; name it explicitly:
  `{sourceId}:{contentHash}:{eventType}`.

None of these need a framework. They are three optional fields and one naming rule.

## 4. Agent shape after forge-inspired (for Task 3 planning)

- One `rovo:agent` ("Context Intelligence"), read-only actions first:
  `getIssueContext`, `listGaps`, `explainGap`, `listAffectedWork`.
- Writes, when they exist at all, are separate actions behind panel confirmation
  (propose → review evidence → confirm), following sprint-ready-agent.
- Every action validates inputs in code (forge-guru-agent lesson) and re-checks
  visibility as the calling user. Model-extracted input never authorises.
- No `rovo:agentConnector`, no remote A2A service in the MVP (ADR-005).

## 5. Security posture additions from the audit

- Telemetry: CI ships none. If a future spike adds Graphiti/Cognee, telemetry-off
  becomes a release gate with config evidence (GRAPHITI_TELEMETRY_ENABLED=false;
  Cognee defaults verified from source first).
- Egress honesty: with Forge LLMs, tenant text stays in Atlassian. With any future
  external engine/LLM, per-tenant egress documentation is a precondition, not a follow-up.
- Conflict visibility: contradictions surface as gaps to a human. Silent temporal
  supersession (Graphiti-style) must never hide a contradiction from the panel.

## 6. Non-changes worth stating

- Task 1 code needs no modification from this evaluation. Its status contract
  already honours constraints 2, 4, 5.
- Roadmap order is unchanged. The graph-engine question is parked behind
  measurable entry criteria, not scheduled.
- MVP dependencies remain: `@forge/api`, `@forge/resolver`, `@forge/bridge`, React.
  No Python, no graph DB, no A2A SDK, no ProactiveAgent.

## 7. Approval gate

This update takes effect on human approval of Phase 0.5. Task 2 (ingestion,
graph, propagation) is next only after that approval. No integration from this
evaluation is implemented yet, per instructions.
