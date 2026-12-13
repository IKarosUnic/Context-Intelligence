# PROJECT_ARCHITECTURE.md — Context Intelligence

Each claim: Observed / Implemented / Tested / Not verified.

## Surfaces (Forge, manifest.yml)

- `jira:issuePanel` (Custom UI): readiness panel for one issue.
- `jira:globalPage` (Custom UI): health card only.
- One resolver function (`resolver`) for both; two trigger functions
  (`jira-events`, `confluence-events`) for product events.
- Scopes: `read:jira-work`, `read:confluence-content.summary`,
  `read:page:confluence`, `storage:app`. No write, no search scope.

## Layers (Observed in code)

- `src/core/` — deterministic, pure: `types` (SourceRecord, Relationship,
  ContextGap, Assessment v2, EvidenceClass), `ingest` (Jira ADF + Confluence
  storage XHTML → SourceRecord with hashes), `graph` (work/document nodes;
  `dependsOn`/`blocks`/`linksTo`/`documentsWorkItem` edges; validity
  windows, never delete), `rules` (outdatedDocument, missingDocument,
  brokenLink, closedDependency [hidden], noOwner; `assessFrom` precedence),
  `panel` (P11: show only fully-verified evidence; count hidden gaps),
  `propagation` (bounded walk, document-gap diff, impact plan),
  `pageReads` (per-outcome counters), `authz` (403≠404 classification),
  `versioning`, `audit`, `events`, `policy` (POLICY_V1 thresholds).
- `src/adapters/` — Forge binding only: `forgeContext` (asUser panel flow),
  `eventPipeline` (validate → re-read as app, no text → idempotent signal →
  edges → impact), `kvsBackend` (documented `@forge/kvs` calls),
  `repositories`, `store`, `forgeTrigger`, `impactDelivery`.
- `src/resolvers/` — `getHealth`, `getIssueContext`, impact report.
- `static/main-custom-ui/src/` — panel/global React; `shared/context.ts`
  tolerant parser (dual-read `gapsFound`, cross-checks v2 combinations,
  degrades contradictions to unknown/incomplete/null).

## Target architecture (Approved direction, not yet built)

Context Ingestion → Context Graph (confirmed/inferred/pending/invalidated
relations with provenance, validity, confidence) → Contextual Readiness
(no_gaps ≠ complete ≠ sufficient ≠ ready) → Gap Analysis → Change
Propagation (confirmed vs potential impact) → Human Context & Relevance
(role, responsibility, experience, preference, workload; transparent,
correctable) → Evidence-first delivery (what was detected, source, what
was read, what could not be checked, what is inference, what human
action may be needed).

Principles: deterministic core; interchangeable AI; no mandatory paid
models; permissions/privacy by design; Jira+Confluence as sources of
truth; Forge for integration/identity/execution; Graphify is an external
engineering tool, never a production engine.

Graph query evidence: see `graphify-out/graph.json` (573 nodes, 1427 edges).
