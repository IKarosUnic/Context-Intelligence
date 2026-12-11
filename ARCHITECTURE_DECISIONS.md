# Architecture Decision Records — Context Intelligence

Append-only record. New decisions get the next number. Phase 0.5 decisions are
ADR-004 to ADR-008. Evidence: OPEN_SOURCE_TECHNOLOGY_AUDIT.md,
GRAPH_ENGINE_COMPARISON.md, ATLASSIAN_REFERENCE_IMPLEMENTATIONS.md,
COMMERCIAL_LICENSE_COMPLIANCE.md, UPDATED_TECHNICAL_ARCHITECTURE.md.

## ADR-001 — Forge-native deterministic core (Phase 0, restated)

- **Decision:** Build on Forge + TypeScript. Deterministic rules own facts,
  scores, gaps, propagation, and permissions. LLMs only explain/summarise.
- **Why:** Install-by-link for judges; data stays in Atlassian; core works with
  no LLM credits; permissions enforced by platform identity, not prompts.
- **Status:** Accepted (Phase 0). Task 1 implements the contract.

## ADR-002 — Forge storage is the source of truth (Phase 0, restated)

- **Decision:** Custom Entity Store + KVS hold authoritative records.
  Any future graph engine is a derived, rebuildable copy.
- **Why:** Constraint 3. Evidence and audit must survive any engine outage.
- **Status:** Accepted.

## ADR-003 — Minimum scopes, staged by capability (Phase 0, restated)

- **Decision:** One scope per capability, added with its implementing task,
  reason stated in `manifest.yml`. No assumed cross-product access.
- **Why:** Least privilege; install grants stay reviewable (forge-guru pattern).
- **Status:** Accepted. Enforced in Task 1 (read:jira-work only).

## ADR-004 — No graph engine in the MVP; Graphiti/Cognee DEFERRED

- **Decision:** DEFER both getzep/graphiti and topoteretes/cognee.
  Adopt neither now; never both. Trial at most one, later, behind an adapter.
- **Evidence:** Both are Python services requiring an external store and
  (for quality) LLM extraction; Cognee is Beta-classified with a large pinned
  dependency tree; neither was measured on CI-SYNTH-1. Temporal/provenance
  value is real but unproven against Forge storage at MVP scale.
  See GRAPH_ENGINE_COMPARISON.md.
- **Entry criteria for reconsideration:** shipped + measured Forge core;
  a query class proven unservable in Forge storage; single-engine spike with
  telemetry off, cost recorded, LLM toggle proven inert when off.
- **Consequences:** Task 2 stays TypeScript-only. `DATA_MODEL.md` gains three
  cheap fields (validity windows, previousHash, supersededById) instead.
- **Status:** Proposed in Phase 0.5 — needs human approval.

## ADR-005 — No remote agent in the MVP (`rovo:agent` only)

- **Decision:** Use Forge `rovo:agent` + `action`s. Do not build a
  `rovo:agentConnector`/A2A remote agent (ibuchanan pattern) in the MVP.
- **Evidence:** The reference repo is a scenario simulator with in-memory
  state and tunnel hosting, self-labelled not production. A remote agent adds
  hosting, secrets, and durable-state duties with no MVP benefit.
- **Revisit when:** a capability demonstrably outgrows Forge Functions
  (long-running analysis, custom models) AND stable hosting + FIT validation
  + durable task storage are designed and approved.
- **Status:** Proposed in Phase 0.5 — needs human approval.

## ADR-006 — Evidence and conflict semantics borrow Cognee's model, not its runtime

- **Decision:** Adopt as CI model rules: content-hash revisions with
  `previousHash`; provenance chain ending at source records; supersede-never-delete
  for gaps (`supersededById`, loser kept as evidence); contradictions shown to
  humans as gaps. Defer the hash-chained audit ledger until audit volume is real.
- **Why:** These semantics protect constraint 4 (provenance) at zero runtime cost.
- **Status:** Proposed in Phase 0.5 — needs human approval.

## ADR-007 — forge-inspired patterns ADAPTED clean-room; ProactiveAgent REJECTED

- **Decision:** (a) Adapt four patterns from atlassian-labs/forge-inspired —
  trigger→policy→effect with storage settings; read/write action split;
  propose→confirm→execute; `asUser()` reads + staged scopes — re-implemented
  in strict TypeScript. Ship no copied JavaScript.
  (b) REJECT leomariga/ProactiveAgent for code. Its wake-timer idea is already
  covered by Forge scheduled triggers.
- **Evidence:** ATLASSIAN_REFERENCE_IMPLEMENTATIONS.md. forge-inspired is
  Apache-2.0 demo/workshop code; ProactiveAgent is a single-release (0.1.1,
  Oct 2025) OpenAI-only Python library with in-memory state.
- **Consequences:** No new dependencies. No attribution duties arise from
  pattern-level adaptation; COMMERCIAL_LICENSE_COMPLIANCE.md checklist applies
  the moment any file is copied instead.
- **Status:** Proposed in Phase 0.5 — needs human approval.

## ADR-008 — Temporal validity lives in CI's relationship model

- **Decision:** Add `validFrom`/`validTo` to `Relationship` (Graphiti-inspired),
  implemented over Forge storage. Historical questions are answered by CI queries
  over validity windows, not by an external engine, until ADR-004 entry criteria fire.
- **Why:** Q3-style questions ("what was true on 8 Dec?") are core to propagation
  explanations; the fields are cheap now and expensive to retrofit.
- **Status:** Proposed in Phase 0.5 — needs human approval.

## Decision index (Phase 0.5 candidates)

| Candidate | Decision | ADR |
|---|---|---|
| graphiti | DEFER (model reference) | ADR-004, ADR-008 |
| cognee | DEFER (provenance/conflict reference) | ADR-004, ADR-006 |
| forge-inspired | ADAPT (patterns, clean-room) | ADR-007 |
| explore-jira-agent-assignment | REFERENCE ONLY | ADR-005 |
| ProactiveAgent (leomariga) | REJECT (code) | ADR-007 |

No candidate received ADOPT. ADOPT requires: Forge-compatible runtime,
deterministic-core compatibility, measured benefit on CI-SYNTH-1 or a real
tenant, licence inventory clean, and human approval. None met that bar today.
