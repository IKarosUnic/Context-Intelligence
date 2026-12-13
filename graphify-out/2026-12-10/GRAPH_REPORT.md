# Graph Report - code  (2026-12-10)

## Corpus Check
- 147 files · ~150,875 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: (none) 3, .tsbuildinfo 1)

## Summary
- 1510 nodes · 2560 edges · 99 communities (94 shown, 5 thin omitted)
- Extraction: 90% EXTRACTED · 10% INFERRED · 0% AMBIGUOUS · INFERRED: 265 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ba9be0cc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- context-intelligence/package.json
- FREEBUFF_INTEGRATION_REPORT.md — Freebuff in the Context Intelligence multi-agent ecosystem
- Task 2 Security and Permissions Audit
- shared/context.ts
- impact.ts
- versioning.ts
- rules.ts
- forgeContext.ts
- TASK 2 — PHASE A FINDINGS REMEDIATION REPORT
- assessFrom
- events.ts
- 9. Task 2.6 implementation notes (as built)
- types.ts
- Task 2 — Step 2.7 Design: Reconciliation, Retention and Retry
- propagation.ts
- assess
- Context Intelligence — Atlassian Feasibility
- compilerOptions
- Task 2 — Final Deployment Preparation Report
- 2. Gate B — live Atlassian validation
- Task 2 — Forge Lint Investigation: `avi:confluence:deleted:page`
- PHASE_0_CLOSURE.md — Cierre documental de Phase 0 y siguiente bloque local
- Part 1 — The original eight (readiness plan §10)
- Task 2 Test Plan — Vertical Slice
- eventPipeline.ts
- repositories.test.ts
- ingestJiraIssue
- PHASE_0_CAPTURE.ps1
- Task 2 Architectural Review
- Task 2 — Cross-Product Storage Decision
- panel.test.ts
- Task 2 — Documentation Count Correction Report
- Task 2 Implementation Specification — Vertical Slice
- TASK 2 — PHASE A CLOSURE AUDIT
- policy.ts
- repositories.ts
- ingest.ts
- graph.ts
- ref_node_assert
- compilerOptions
- Context Intelligence — Product Specification
- Task 2 — Expanded Context Intelligence Evolution Plan
- forgeTrigger.ts
- 1. Entities
- Context Intelligence — Implementation Roadmap
- Final Pre-Deployment Audit — Event Removal
- Task 2 — Step 2.6 Report: Triggers, Propagation and Impact Report
- store.ts
- main-custom-ui/package.json
- Task 1 Validation Report — Forge Foundation
- SourceRecord
- adf.ts
- Task 2 — Auditoría de readiness y detección de contexto
- Context Intelligence — Open-Source Technology Audit (Phase 0.5)
- Task 2 — Expanded Test Strategy
- 1. What was implemented
- Context Intelligence (Forge app)
- Task 1 Report — Forge Foundation
- Task 2 Approved Spec — Amendment Sheet
- 4. HUMAN APPROVAL REQUIRED
- Context Intelligence — Updated Implementation Roadmap
- HealthCard.tsx
- Task 2 — Event Removal Implementation Report
- Architecture Decision Records — Context Intelligence
- Commercial License Compliance — Phase 0.5
- Task 2 Code Review — Steps 2.2 to 2.5, and the changes made for 2.6
- ImpactReport
- HealthCard
- Relationship
- MULTI_AGENT_INTEROPERABILITY_REPORT.md — audit + integration result
- PHASE_0_DECISION_RESOLUTION.md
- PHASE_0_IMPLEMENTATION_REQUIREMENTS.md
- EntityStore
- 2. Capability inventory (evidence-based)
- phaseA.test.ts
- PHASE_0_FORGE_VALIDATION.md
- PROJECT_TASKS.md — shared task board
- Task 2 — Step 2.1 Report (core foundations)
- Context Intelligence — Updated Technical Architecture (Phase 0.5)
- AGENTS.md — Context Intelligence (shared agent contract)
- PROJECT_HANDOFF.md — handoff between agents
- PROJECT_STATE.md — Context Intelligence
- Task 2 — Capability Roadmap: from readiness fix to context intelligence
- 8. Correcciones recomendadas (propuesta, sin implementar)
- devDependencies
- pathlib
- MULTI_AGENT_ARCHITECTURE.md — how agents interoperate here
- MULTI_AGENT_CONTRACT.md — common contract for every agent
- PHASE_0_CONFLUENCE_FINDINGS.md
- PHASE_0_JIRA_FINDINGS.md
- PHASE_0_TEST_FIXTURES.md
- PROJECT_DECISIONS.md — Context Intelligence
- PROJECT_VALIDATION.md — commands and results
- MULTI_AGENT_VALIDATION.md — interoperability checks actually run
- dependencies
- scripts
- graphify
- forgeBridgeStub.ts

## God Nodes (most connected - your core abstractions)
1. `ingestJiraIssue()` - 37 edges
2. `SourceRecord` - 34 edges
3. `ingestConfluencePage()` - 31 edges
4. `assessFrom()` - 29 edges
5. `processEvent()` - 27 edges
6. `assess()` - 23 edges
7. `loadIssueContext()` - 20 edges
8. `createEntityStore()` - 20 edges
9. `runRules()` - 20 edges
10. `Task 2 Implementation Specification — Vertical Slice` - 20 edges

## Surprising Connections (you probably didn't know these)
- ``src/adapters/eventPipeline.ts`` --references--> `deletedRecord()`  [INFERRED]
  TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md → context-intelligence/src/adapters/eventPipeline.ts
- `6. Is KVS still the right MVP choice?` --references--> `StorageBackend`  [INFERRED]
  TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md → context-intelligence/src/adapters/store.ts
- `Storage (approved requirement 1)` --references--> `StorageBackend`  [INFERRED]
  TASK_2_STEPS_2_2_TO_2_5_REPORT.md → context-intelligence/src/adapters/store.ts
- `4. Area-by-area answers` --references--> `createEntityStore()`  [INFERRED]
  TASK_2_CODE_REVIEW.md → context-intelligence/src/adapters/store.ts
- `4. Checks (run now)` --references--> `createEntityStore()`  [INFERRED]
  TASK_2_STEP_2_1_REPORT.md → context-intelligence/src/adapters/store.ts

## Import Cycles
- None detected.

## Communities (99 total, 5 thin omitted)

### Community 0 - "context-intelligence/package.json"
Cohesion: 0.06
Nodes (48): dependencies, @forge/api, @forge/kvs, @forge/resolver, description, devDependencies, @types/node, typescript (+40 more)

### Community 1 - "FREEBUFF_INTEGRATION_REPORT.md — Freebuff in the Context Intelligence multi-agent ecosystem"
Cohesion: 0.04
Nodes (35): KvsClient, KvsQuery, walkRelated(), BeginsWith, 1. Configuration detected (Observed), 2. Tools connected (Implemented / Tested), 3. MCP servers available (Observed / Not verified), 4. Access to Graphify (Tested) (+27 more)

### Community 2 - "Task 2 Security and Permissions Audit"
Cohesion: 0.06
Nodes (34): 1. forge-inspired overview, 2. smart-workflow-followup → Task 2 event handling, 3. sprint-ready-agent → Rovo agent + human confirmation, 4. implementation-plan-agent → permission-bounded reads, 5. team-pulse-board → the cross-product install lesson, 6. forge-guru-agent → staged permissions and payload hygiene, 7. explore-jira-agent-assignment → remote-agent boundary (reference only), 8. Pattern → CI implementation map (+26 more)

### Community 3 - "shared/context.ts"
Cohesion: 0.10
Nodes (32): App(), AssessmentState, AssessmentView, _CONTEXT_PARSER_MARKER, CoverageView, currentIssueKey(), DetectionResult, EvidenceView (+24 more)

### Community 4 - "impact.ts"
Cohesion: 0.10
Nodes (24): SourceRead, ReadResult, DeliveredImpact, deliverImpactReport(), ImpactDeliveryDeps, ReportRead, classifyStatus(), denialFor() (+16 more)

### Community 5 - "versioning.ts"
Cohesion: 0.13
Nodes (27): IV, K, rotr(), sha256Bytes(), sha256Hex(), toHex(), Capped, capText() (+19 more)

### Community 6 - "rules.ts"
Cohesion: 0.10
Nodes (30): millisBetween(), brokenLinkGaps(), closedDependencyGaps(), DOCUMENT_RULE_IDS, DOCUMENT_RULES, evidenceFromRecord(), gapId(), hasUsefulContent() (+22 more)

### Community 7 - "forgeContext.ts"
Cohesion: 0.11
Nodes (18): backendFromKvs(), HttpResult, loadIssueContext(), LoadIssueContextInput, readJson(), StoreOptions, appendAudit(), AuditAppendTarget (+10 more)

### Community 8 - "TASK 2 — PHASE A FINDINGS REMEDIATION REPORT"
Cohesion: 0.08
Nodes (27): normaliseCoverage(), CoverageReason, EvidenceClass, F. Evidence and Confidence → one model for every finding, 1. Core modules after Phase A, 2. Contracts a later phase can build on, 3. What Phase A did not build, 4. Verification state (+19 more)

### Community 9 - "assessFrom"
Cohesion: 0.08
Nodes (28): assessFrom(), orderedReasons(), Layers (Observed in code), PROJECT_ARCHITECTURE.md — Context Intelligence, Surfaces (Forge, manifest.yml), Target architecture (Approved direction, not yet built), 2. Findings by severity, 3.1 Combinations produced by `assessFrom` (+20 more)

### Community 10 - "events.ts"
Cohesion: 0.10
Nodes (25): CONFLUENCE_EVENT_TYPES, ConfluenceEventType, eventPayloadSize(), EventRejectReason, isPayloadWithinLimit(), isRecord(), isTriggerEventType(), JIRA_EVENT_TYPES (+17 more)

### Community 11 - "9. Task 2.6 implementation notes (as built)"
Cohesion: 0.08
Nodes (25): 1. Architecture decision summary, 2. Component architecture, 3. Data flow, 4. Event processing, 5. Agent architecture, 5a. Internal AI steps (not platform agents), 5b. Platform agents (Forge Rovo), 6. Atlassian integrations (+17 more)

### Community 12 - "types.ts"
Cohesion: 0.14
Nodes (23): ReasonCode, BuildIssueContextInput, DegradedOptions, IssueContextResponse, PanelGap, GapDiff, AssessInput, Assessment (+15 more)

### Community 13 - "Task 2 — Step 2.7 Design: Reconciliation, Retention and Retry"
Cohesion: 0.08
Nodes (23): SignalStatus, 10. Retention and deletion, 11. Idempotency and duplicate scheduled invocation, 12. Proposed policy constants, 13. Observability, 14. Test plan (at implementation, fixtures only), 15. Acceptance criteria for step 2.7, 16. Approvals needed before implementation (+15 more)

### Community 14 - "propagation.ts"
Cohesion: 0.15
Nodes (18): diffDocumentGaps(), nextHop(), pathKey(), planImpact(), walkAffected(), WalkOptions, isDocumentRule(), context (+10 more)

### Community 15 - "assess"
Cohesion: 0.11
Nodes (21): assess(), L-1…L-5 — Low findings, 10. Decisiones del propietario (bloqueantes), 11. Criterios verificables de aceptación (para la implementación), 12. Confirmación de restricciones de esta tarea, 1.1. Dependencias del estado `Ready`, 1.2. Defecto central del contrato, 1. Contrato actual (+13 more)

### Community 16 - "Context Intelligence — Atlassian Feasibility"
Cohesion: 0.10
Nodes (13): 1. Verified Forge capabilities, 2. Product APIs via Forge, 3. Rovo feasibility, 4. MCP feasibility, 5. Forge LLMs API (optional AI layer), 6. Teamwork Graph feasibility, 7. Codegeist 2026 constraints (official rules), 8. Blockers and alternatives (+5 more)

### Community 17 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, declaration, esModuleInterop, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, lib, module (+12 more)

### Community 18 - "Task 2 — Final Deployment Preparation Report"
Cohesion: 0.10
Nodes (20): 0. Result, 1. Backup, 2. Final manifest audit, 4. Automated validation, 5. Forge environment verification, 6. Deployment preparation — exact next commands (do not run yet), 7. Outstanding risks and limitations, 8. Stop confirmation (+12 more)

### Community 19 - "2. Gate B — live Atlassian validation"
Cohesion: 0.10
Nodes (20): 1.1 Environment inspected, 1.2 Exact failure (state before the correction), 1.3 Cause, 1.4 Applied correction (test-only), 1.5 Results after the correction, 1.6 Production and Forge surface untouched, 1. Gate A — reproducible tests, 2.1 Phase 1 — Forge access (run 10 Dec 2026) (+12 more)

### Community 20 - "Task 2 — Forge Lint Investigation: `avi:confluence:deleted:page`"
Cohesion: 0.11
Nodes (19): deletedRecord(), 5. Jira deleted-issue handling, 0. Summary, 10. Recommended correction, 11. Major version approval, 12. Exact commands for subsequent validation, 13. Remaining unknowns, 14. Recommendation (+11 more)

### Community 21 - "PHASE_0_CLOSURE.md — Cierre documental de Phase 0 y siguiente bloque local"
Cohesion: 0.10
Nodes (18): issue(), 0. Access gate — the decisive fact (Observed, this terminal, 11 Dec 2026), 2. Official documentation evidence (cited, not site-verified), 3. What Phase 0 still needs (exact blocker), PHASE_0_ATLASSIAN_EVIDENCE.md — Context Intelligence Phase 0, 0. Decisión de cierre, 1. Etiquetas de evidencia, 2.1 Inventario técnico (+10 more)

### Community 22 - "Part 1 — The original eight (readiness plan §10)"
Cohesion: 0.10
Nodes (19): D2. Rename `gapsFound` → `needs_attention`, D3. `score: number | null` (null when detection is incomplete), D4. Evidence for `closedDependency`: Option A (this issue only), D5. Open-dependency rule ("this issue is blocked by an open issue"), D6. Empty description, D7. Minimum useful content for a page, D8. Ingest `parent` as `memberOf`, Decision gate summary (+11 more)

### Community 23 - "Task 2 Test Plan — Vertical Slice"
Cohesion: 0.10
Nodes (19): 10. Risks the tests cannot remove, 1. Test levels, 2. Fixtures, 3.1 Versioning (`versioning.test.ts`), 3.2 ADF (`adf.test.ts`), 3.3 Graph (`graph.test.ts`), 3.4 Rules (`rules.test.ts`), 3.5 Assess (`assess.test.ts`) (+11 more)

### Community 24 - "eventPipeline.ts"
Cohesion: 0.19
Nodes (16): ingestContext(), outcome(), PipelineDeps, PipelineOutcome, PipelineStatus, processEvent(), readFailureCode(), refreshIssueEdges() (+8 more)

### Community 25 - "repositories.test.ts"
Cohesion: 0.16
Nodes (11): fixedClock(), dependentIssue, FIXTURES, readJson(), setup(), context, FIXTURES, readJson() (+3 more)

### Community 26 - "ingestJiraIssue"
Cohesion: 0.18
Nodes (17): descriptionStateOf(), ingestConfluencePage(), ingestJiraIssue(), isRecord(), statusCategoryOf(), trimSiteUrl(), readReferencedPages(), context (+9 more)

### Community 27 - "PHASE_0_CAPTURE.ps1"
Cohesion: 0.23
Nodes (16): Add-Log(), Add-Query(), ConvertTo-IssueEvidence(), ConvertTo-PageEvidence(), ConvertTo-RemoteLinksEvidence(), Get-CustomFieldInventory(), Get-HostOf(), Get-HttpCategory() (+8 more)

### Community 28 - "Task 2 Architectural Review"
Cohesion: 0.11
Nodes (18): 1. Method and limits of this review, 2. The slice in review, 3. Decision-by-decision review, 4.1 Coverage of the ten required demonstrations, 4.2 Missing acceptance criteria, 4.3 Unnecessary complexity in the slice, 4.4 Hidden dependencies, 4. Slice review (Part 3) (+10 more)

### Community 29 - "Task 2 — Cross-Product Storage Decision"
Cohesion: 0.11
Nodes (18): 10. Approved baseline (unchanged by the review), 11. Next steps and gates, 12. Not verified, 1. The fact, 2. What this breaks, and what it does not, 3. Options compared, 4. Chosen design, 5. Consequences the user must accept (+10 more)

### Community 30 - "panel.test.ts"
Cohesion: 0.18
Nodes (13): buildIssueContextResponse(), RuleContext, runRules(), context, FIXTURES, issueWith(), context, FIXTURES (+5 more)

### Community 31 - "Task 2 — Documentation Count Correction Report"
Cohesion: 0.12
Nodes (16): 0. Result, 1. Files changed, 2. Every corrected reference, 3. References checked and left unchanged, 4. Test result after the changes, 5. Git repository investigation, 6. Untouched confirmation, `context-intelligence/README.md` (+8 more)

### Community 32 - "Task 2 Implementation Specification — Vertical Slice"
Cohesion: 0.12
Nodes (16): 10. Context graph construction, 11. Gap rules (v1), 12. Context change propagation, 14. Scheduled reconciliation (fallback), 15. Delivery contract (panel and global page), 16. Build order, 17. Defaults, 18. Decisions that need your approval before build (+8 more)

### Community 33 - "TASK 2 — PHASE A CLOSURE AUDIT"
Cohesion: 0.12
Nodes (16): 1. General result, 5.2 Global page, 5.3 Resolvers, 5.4 Persistence and old data, 5.5 Remaining `gapsFound` consumers, 5. Compatibility audit, 6.1 Suite shape, 6.2 Mapping to the required Phase A cases (+8 more)

### Community 34 - "policy.ts"
Cohesion: 0.15
Nodes (9): CreateKvsBackendOptions, KvsSetOptions, BackendListResult, StorageBackend, ENTITY_TYPES, Policy, POLICY_V1, FakeStorage (+1 more)

### Community 35 - "repositories.ts"
Cohesion: 0.15
Nodes (5): createRepositories(), applyEdgeObservation(), edgePrefix(), applySourceVersion(), Phase B — Quality and sufficiency signals (P0/P1)

### Community 36 - "ingest.ts"
Cohesion: 0.18
Nodes (13): PageLink, Actor, asArray(), DescriptionState, IssueIngest, missingPageRecord(), toUrlValue(), BLOCK_TAGS (+5 more)

### Community 37 - "graph.ts"
Cohesion: 0.18
Nodes (15): BLOCKED_BY_LITERALS, BLOCKS_LITERALS, buildGraph(), CLONES_LITERALS, DEPENDENCY_OF_LITERALS, DEPENDS_ON_LITERALS, docEntityId(), edgeFromIssueLink() (+7 more)

### Community 38 - "ref_node_assert"
Cohesion: 0.17
Nodes (10): IngestContext, build(), context, FIXTURES, readJson(), appContext, FIXTURES, userContext (+2 more)

### Community 39 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+7 more)

### Community 40 - "Context Intelligence — Product Specification"
Cohesion: 0.12
Nodes (15): 1. Vision, 2. Problem statement, 3. Target users, 4. Core capabilities (six engines), 5. User journeys, 6. MVP boundaries, 7. Success criteria for the demo scenario, 8. Product principles (+7 more)

### Community 41 - "Task 2 — Expanded Context Intelligence Evolution Plan"
Cohesion: 0.12
Nodes (15): 10. Owner decisions required before implementation, 1. Governing principle, 3. The six dimensions, evolved, 4. Readiness contract, revised (summary), 5. Phases, 6. Prioritisation for Codegeist (deadline 22 Dec 2026, 12:00 PT), 7. Vertical slice (the demonstrable path), 8. Technical constraints (unchanged, restated as binding) (+7 more)

### Community 42 - "forgeTrigger.ts"
Cohesion: 0.25
Nodes (11): handleProductEvent(), HttpResult, productTrigger(), readJson(), siteUrlFromPage(), createKvsBackend(), cloudIdFromContext(), siteUrlFromSelf() (+3 more)

### Community 43 - "1. Entities"
Cohesion: 0.13
Nodes (14): 1. Entities, 2. Relationships between entities, 3. Invariants, Assessment, AuditRecord, Context Intelligence — Data Model, ContextEntity, ContextGap (+6 more)

### Community 44 - "Context Intelligence — Implementation Roadmap"
Cohesion: 0.13
Nodes (14): 1. Phases and priorities, 2. Dependencies, 3. Testing strategy, 4. MVP acceptance criteria, 5. Hackathon delivery priorities (cut order), 6. Risks tracked daily, 7. Exact next development task, Context Intelligence — Implementation Roadmap (+6 more)

### Community 45 - "Final Pre-Deployment Audit — Event Removal"
Cohesion: 0.13
Nodes (14): 0. Result, 10. No deployment confirmation, 11. Audit conclusion, 1. Files changed and diff summary, 2. Manifest check, 6. Documentation accuracy, 7. Task 2.7 and Task 3 check, 8. Test results (+6 more)

### Community 46 - "Task 2 — Step 2.6 Report: Triggers, Propagation and Impact Report"
Cohesion: 0.13
Nodes (14): 1. Status summary, 2. Code review result, 3. 403 vs 404 policy, as implemented, 4. What was built, 5. Tests, 7. Deviations and open points, 8. Live checklist (all open), 9. Next step (+6 more)

### Community 47 - "store.ts"
Cohesion: 0.29
Nodes (12): assertStorable(), buildKey(), byteSize(), createEntityStore(), checkTenant(), get(), listWithMeta(), put() (+4 more)

### Community 48 - "main-custom-ui/package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, typescript, name, private, type, version (+4 more)

### Community 49 - "Task 1 Validation Report — Forge Foundation"
Cohesion: 0.14
Nodes (13): 10. Open items, 11. How to close the live gate, 12. Gate decision, 1. Environment observed, 2. Check results, 3. Node and Forge CLI compatibility (check 1), 4. Manifest validity (checks 2 and 3), 5. Module configuration and permissions (checks 3 and 4) (+5 more)

### Community 50 - "SourceRecord"
Cohesion: 0.21
Nodes (12): SaveSourceResult, WalkResult, PageIngest, PageReader, PageReads, ImpactPlanInput, RulePage, PageAccess (+4 more)

### Community 51 - "adf.ts"
Cohesion: 0.28
Nodes (11): AdfNode, adfToText(), asNode(), BLOCK_TYPES, collectHrefs(), extractAdfPageLinks(), isRecord(), PAGE_ID_PATTERNS (+3 more)

### Community 52 - "Task 2 — Auditoría de readiness y detección de contexto"
Cohesion: 0.17
Nodes (12): GraphInput, IssueLinkRef, 10. Confirmación de restricciones, 4.1 Cómo se ingieren los vínculos, 4.2 La Epic pendiente y el vínculo tarea–Epic, 4.3 Fuentes documentales: qué cuenta "Sources read", 4. Dependencias Jira y fuentes documentales, 5. Caso CI-1/CI-2 contra el código (+4 more)

### Community 53 - "Context Intelligence — Open-Source Technology Audit (Phase 0.5)"
Cohesion: 0.15
Nodes (12): 10. Sources, 1. getzep/graphiti, 2. topoteretes/cognee, 3. atlassian-labs/forge-inspired, 4. ibuchanan/explore-jira-agent-assignment, 5. leomariga/ProactiveAgent, 6. Security and data-governance comparison, 7. Operational cost drivers (no invented prices) (+4 more)

### Community 54 - "Task 2 — Expanded Test Strategy"
Cohesion: 0.15
Nodes (12): 10. Phase acceptance gates (summary), 11. Out of scope for this strategy, 1. Principles carried forward (unchanged), 2. Phase A — contract and R19 (RC cases, normative), 3. Phase B — content quality, 4. Phase C — graph, provenance, dependencies, 5. Phase D — propagation and impact classes, 6. Phase E — policies and requirements (+4 more)

### Community 55 - "1. What was implemented"
Cohesion: 0.15
Nodes (12): 1.2 `ready` now means proven-ready, 1.3 R19 completed, 1.4 Coverage reasons (N2) and typed counters (N3), 1.6 Score (D3) and evidence class (N1, Phase A scope), 1.7 UI and resolver compatibility (D2), 1. What was implemented, 3. Decisions applied, 4. Verification (local only) (+4 more)

### Community 56 - "Context Intelligence (Forge app)"
Cohesion: 0.17
Nodes (11): Build, lint, deploy, install, Context Intelligence (Forge app), Current scope (Task 2, step 2.6), Known limitation: Confluence page deletion, Prerequisites, Register the app (one time), Scripts, Two installs are required (+3 more)

### Community 57 - "Task 1 Report — Forge Foundation"
Cohesion: 0.17
Nodes (11): 10. Stopping point, 1. Files created, 2. Forge modules and scopes, 3. Commands executed, 5. Errors hit and fixed during Task 1, 6. Deployment and installation status, 7. Evidence that the panel and global page work, 8. Errors, limitations, and unresolved issues (+3 more)

### Community 58 - "Task 2 Approved Spec — Amendment Sheet"
Cohesion: 0.17
Nodes (11): 10. What is still unproven after this amendment, 1. Scope set (replaces spec Section 3), 2. Storage limits (corrects spec Section 5 and test K6), 3. Permission model (amends spec Section 8), 4. Data model (amends spec Sections 5 and 11), 5. Install and identity prerequisites (new; blocking), 6. Added acceptance criteria (extend test plan Sections 6 and 7), 7. Retention and deletion wording (new) (+3 more)

### Community 59 - "4. HUMAN APPROVAL REQUIRED"
Cohesion: 0.17
Nodes (11): 1. Scope set, 1. The five decisions, 2. Additional findings that need a decision, 2. Candidate findings and delivery verification, 3. Evidence standard for this milestone, 3. Reconciliation interval, 4. Document requirement, 4. HUMAN APPROVAL REQUIRED (+3 more)

### Community 60 - "Context Intelligence — Updated Implementation Roadmap"
Cohesion: 0.17
Nodes (11): 10. Approval gate, 1. What changed from the Phase 0 roadmap, 2. Schedule, 3. Task 2 milestone definition, 4. Dependency chain, 5. Testing strategy, 6. Cut order, 7. Acceptance criteria status (+3 more)

### Community 61 - "HealthCard.tsx"
Cohesion: 0.29
Nodes (9): fetchHealth(), HealthResponse, IdentityMode, isHealthResponse(), readableLabel(), Surface, HealthCardProps, styles (+1 more)

### Community 62 - "Task 2 — Event Removal Implementation Report"
Cohesion: 0.18
Nodes (10): 0. Result, 2. Manifest diff, 4. Tests, 5. Validation results, 6. Documentation amendments, 7. What the 404 path does and does not do, 8. Remaining limitations and open items, 9. Deployment status (+2 more)

### Community 63 - "Architecture Decision Records — Context Intelligence"
Cohesion: 0.20
Nodes (9): ADR-001 — Forge-native deterministic core (Phase 0, restated), ADR-002 — Forge storage is the source of truth (Phase 0, restated), ADR-003 — Minimum scopes, staged by capability (Phase 0, restated), ADR-004 — No graph engine in the MVP; Graphiti/Cognee DEFERRED, ADR-005 — No remote agent in the MVP (`rovo:agent` only), ADR-006 — Evidence and conflict semantics borrow Cognee's model, not its runtime, ADR-007 — forge-inspired patterns ADAPTED clean-room; ProactiveAgent REJECTED, Architecture Decision Records — Context Intelligence (+1 more)

### Community 64 - "Commercial License Compliance — Phase 0.5"
Cohesion: 0.20
Nodes (9): 1. License facts (verified from each repository, 10 Dec 2026), 2. What Apache-2.0 requires if CI redistributes code, 3. What BSD-3-Clause requires (ProactiveAgent — REJECTED for code), 4. Dependency-license risk (the quiet part), 5. Trademark and naming, 6. Telemetry and data terms (licence-adjacent duties), 7. CI compliance checklist (apply before any code reuse), 8. Current compliance posture (+1 more)

### Community 65 - "Task 2 Code Review — Steps 2.2 to 2.5, and the changes made for 2.6"
Cohesion: 0.20
Nodes (8): 2. Files inspected, 3. Findings, 4. Area-by-area answers, 5. Gate, CRITICAL, LOW, MEDIUM, Task 2 Code Review — Steps 2.2 to 2.5, and the changes made for 2.6

### Community 66 - "ImpactReport"
Cohesion: 0.20
Nodes (10): ImpactPlan, ImpactReport, 4. Phases A–G, Phase A — Contract fix and R19 completion (P0), Phase C — Relations and dependencies, provenanced (P1), Phase D — Change propagation, confirmed vs potential (P1), Phase E — Configurable policies per project and work type (P2), Phase F — Human context and personalised delivery (P3) (+2 more)

### Community 67 - "HealthCard"
Cohesion: 0.27
Nodes (7): App(), rootElement, rootElement, HealthCard(), react, react-dom, 4. Lint, build, and test results

### Community 68 - "Relationship"
Cohesion: 0.31
Nodes (9): ADR-008 — Temporal validity lives in CI's relationship model, Repositories, GraphBuild, ContextEntity, Relationship, Signal, 5. Data model delta, 9. Versioning and evidence provenance (+1 more)

### Community 69 - "MULTI_AGENT_INTEROPERABILITY_REPORT.md — audit + integration result"
Cohesion: 0.22
Nodes (8): 1. Interoperability audit (brief section 1), 2. Contract (brief section 2), 3. Graphify integration (brief section 3), 4. Freebuff integration (brief section 4), 5. Orchestration (brief section 5), 6–7. Continuity drill + checks (brief sections 6–7), 8. Deliverables, MULTI_AGENT_INTEROPERABILITY_REPORT.md — audit + integration result

### Community 70 - "PHASE_0_DECISION_RESOLUTION.md"
Cohesion: 0.22
Nodes (7): Cross-product context, D5 — Open dependency rule?, D8 — Parent / Epic membership verifiable?, Deleted Confluence pages (no delete event), Open vs closed dependency distinction (brief §9), Summary table, Templates

### Community 71 - "PHASE_0_IMPLEMENTATION_REQUIREMENTS.md"
Cohesion: 0.22
Nodes (7): R2 — Closed-dependency visibility (D4) — trigger: embedded-fields shape, R3 — Parent/Epic (D8) — trigger: site field ids from capture, R4 — Confluence `status` + `subtype` — trigger: capture page objects, R6 — Event completeness (optional, needs approval) — trigger: live delivery proof, R7 — Requested-fields hygiene, R8 — Fixture & evidence discipline, Sequencing for the next block (single integrated block, per brief)

### Community 73 - "2. Capability inventory (evidence-based)"
Cohesion: 0.25
Nodes (8): WalkStep, RelationshipType, 2. Capability inventory (evidence-based), Context Graph, Context Quality, Context Readiness, Evidence and Confidence, Human Context

### Community 74 - "phaseA.test.ts"
Cohesion: 0.32
Nodes (5): context, FIXTURES, issueFixture(), pageFixture(), readJson()

### Community 75 - "PHASE_0_FORGE_VALIDATION.md"
Cohesion: 0.25
Nodes (6): Identity model (Observed in code; docs corroborate), Installations / deployed version (brief §2 — owner-reported, Not verified here), Manifest truth (Observed — file is the source until lint/live says otherwise), Storage (Observed design; live limits Not verified), What needs the owner vs what code already proves, What this terminal can and cannot do (Observed, 11 Dec 2026)

### Community 76 - "PROJECT_TASKS.md — shared task board"
Cohesion: 0.25
Nodes (7): PROJECT_TASKS.md — shared task board, T-AUDIT-001 — Local reality audit + Graphify (previous session), T-FB-001 — Freebuff shared-agent integration + interoperability test, T-MA-001 — Multi-agent interoperability engineering, T-PHASE0-001 — Real Atlassian evidence capture (OPTIONAL, one future owner session), T-PHASE0-002 — Phase 0 investigation (Freebuff independent research), T-PHASEB-001 — Phase B quality & sufficiency (NOT AUTHORISED)

### Community 77 - "Task 2 — Step 2.1 Report (core foundations)"
Cohesion: 0.25
Nodes (7): 1. Documentation corrections (done), 2. Spec alignment changes, 4. Checks (run now), 5. Deviation from the approved spec (1), 6. Blockers and unverified capabilities, 8. Stop state, Task 2 — Step 2.1 Report (core foundations)

### Community 78 - "Context Intelligence — Updated Technical Architecture (Phase 0.5)"
Cohesion: 0.25
Nodes (7): 2. Updated component view, 3. Data-model deltas for Task 2 (forward-compatible, cheap now, costly later), 4. Agent shape after forge-inspired (for Task 3 planning), 5. Security posture additions from the audit, 6. Non-changes worth stating, 7. Approval gate, Context Intelligence — Updated Technical Architecture (Phase 0.5)

### Community 79 - "AGENTS.md — Context Intelligence (shared agent contract)"
Cohesion: 0.29
Nodes (6): AGENTS.md — Context Intelligence (shared agent contract), Graphify (shared code graph), Hard limits (owner authorisation required), Read first, in this order, Validation (local only unless stated), Working rules

### Community 80 - "PROJECT_HANDOFF.md — handoff between agents"
Cohesion: 0.29
Nodes (6): For Antigravity (coordinator/integrator), For any agent resuming cold, Interoperability test result (T-FB-001, step 8 of the brief), Multi-agent interoperability (11 Dec 2026, T-MA-001), Phase 0 investigation (11 Dec 2026, T-PHASE0-002, Freebuff/Buffy), PROJECT_HANDOFF.md — handoff between agents

### Community 81 - "PROJECT_STATE.md — Context Intelligence"
Cohesion: 0.29
Nodes (6): Implemented + Tested (local), Inferred, Not verified (real Atlassian), Observed (checked in this workspace), PROJECT_STATE.md — Context Intelligence, Tested (re-run 11 Dec 2026, this session)

### Community 82 - "Task 2 — Capability Roadmap: from readiness fix to context intelligence"
Cohesion: 0.29
Nodes (6): 1. Relationship to prior roadmaps, 3. Priorities (Codegeist), 5. Vertical slice (Codegeist demo), 6. Phase 0 — evidence gate (before C, informs A/D4), 7. What this roadmap changes vs the readiness plan, Task 2 — Capability Roadmap: from readiness fix to context intelligence

### Community 83 - "8. Correcciones recomendadas (propuesta, sin implementar)"
Cohesion: 0.29
Nodes (7): 8. Correcciones recomendadas (propuesta, sin implementar), P0 — R-1. Dejar de llamar suficiencia a la ausencia de detección, P0 — R-2. Completar R19 y el control de contenido de página, P1 — R-3. Regla separada de dependencia abierta, sólo con semántica real, P1 — R-4. Ingerir la relación padre/Epic sin convertirla en bloqueo, P1 — R-5. Hacer visible el fallo de descubrimiento, P2 — R-6. Descripción vacía sólo bajo política explícita

### Community 84 - "devDependencies"
Cohesion: 0.33
Nodes (6): devDependencies, @types/react, @types/react-dom, typescript, vite, @vitejs/plugin-react

### Community 86 - "MULTI_AGENT_ARCHITECTURE.md — how agents interoperate here"
Cohesion: 0.33
Nodes (5): Conflict prevention, Flow, MULTI_AGENT_ARCHITECTURE.md — how agents interoperate here, Roles, What really exists (Observed, 11 Dec 2026)

### Community 87 - "MULTI_AGENT_CONTRACT.md — common contract for every agent"
Cohesion: 0.33
Nodes (5): Execution record (owner fills during work), MULTI_AGENT_CONTRACT.md — common contract for every agent, Result record (owner fills at delivery), Rules that make transfer work, Task record (coordinator fills first)

### Community 88 - "PHASE_0_CONFLUENCE_FINDINGS.md"
Cohesion: 0.33
Nodes (4): A. How the app reads pages (Observed), B. Content cases — code behaviour vs live truth, C. Events (manifest Observed; delivery Not verified), Cross-product note (brief §9)

### Community 89 - "PHASE_0_JIRA_FINDINGS.md"
Cohesion: 0.33
Nodes (4): A. Issue payload — what the app reads today (Observed), B. Relations (Observed code mapping + official docs; literals Not verified), C. Dependencies — checkable cases, D. Events (manifest Observed; delivery Not verified)

### Community 90 - "PHASE_0_TEST_FIXTURES.md"
Cohesion: 0.33
Nodes (4): Existing fixtures (all synthetic — Observed), Fixture creation procedure (from capture output), Gap analysis vs brief §5/§6 cases, What capture redaction guarantees / does not

### Community 91 - "PROJECT_DECISIONS.md — Context Intelligence"
Cohesion: 0.33
Nodes (5): Approved and applied (Phase A), Deferred by design (gates), Pending owner answers, PROJECT_DECISIONS.md — Context Intelligence, Rejected / out of scope for now

### Community 92 - "PROJECT_VALIDATION.md — commands and results"
Cohesion: 0.33
Nodes (5): After code changes, Forge (read-only, this terminal), Graphify (repo root, local only), Local (context-intelligence/), PROJECT_VALIDATION.md — commands and results

### Community 93 - "MULTI_AGENT_VALIDATION.md — interoperability checks actually run"
Cohesion: 0.40
Nodes (4): Checks, Honest limits, MULTI_AGENT_VALIDATION.md — interoperability checks actually run, Transfer drill (brief section 6) — executed step by step

### Community 94 - "dependencies"
Cohesion: 0.50
Nodes (4): dependencies, @forge/bridge, react, react-dom

### Community 95 - "scripts"
Cohesion: 0.50
Nodes (4): scripts, build, dev, typecheck

## Knowledge Gaps
- **6 isolated node(s):** `uv`, `@types/node`, `typescript`, `@types/react`, `@types/react-dom` (+1 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 864 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SourceRecord` connect `SourceRecord` to `Task 2 Implementation Specification — Vertical Slice`, `FREEBUFF_INTEGRATION_REPORT.md — Freebuff in the Context Intelligence multi-agent ecosystem`, `Task 2 Security and Permissions Audit`, `repositories.ts`, `Relationship`, `graph.ts`, `ingest.ts`, `forgeContext.ts`, `rules.ts`, `versioning.ts`, `phaseA.test.ts`, `types.ts`, `propagation.ts`, `Task 2 — Auditoría de readiness y detección de contexto`, `Task 2 — Forge Lint Investigation: `avi:confluence:deleted:page``, `eventPipeline.ts`, `repositories.test.ts`, `panel.test.ts`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `ingestJiraIssue()` (e.g. with `1. Technical inventory (from manifest + code + Graphify, Observed)` and `Code inventory (Observed in source)`) actually correct?**
  _`ingestJiraIssue()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `uv`, `@types/node`, `typescript` to the rest of the system?**
  _6 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `context-intelligence/package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.05520614954577219 - nodes in this community are weakly interconnected._
- **Why does `assess()` connect `assess` to `context-intelligence/package.json`, `TASK 2 — PHASE A CLOSURE AUDIT`, `ImpactReport`, `FREEBUFF_INTEGRATION_REPORT.md — Freebuff in the Context Intelligence multi-agent ecosystem`, `rules.ts`, `ref_node_assert`, `TASK 2 — PHASE A FINDINGS REMEDIATION REPORT`, `assessFrom`, `2. Capability inventory (evidence-based)`, `types.ts`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `SourceRecord` (e.g. with `5. Does the approved Task 2 MVP require page deletion handling?` and `5. Data model delta`) actually correct?**
  _`SourceRecord` has 7 INFERRED edges - model-reasoned connections that need verification._
- **Should `FREEBUFF_INTEGRATION_REPORT.md — Freebuff in the Context Intelligence multi-agent ecosystem` be split into smaller, more focused modules?**
  _Cohesion score 0.0425531914893617 - nodes in this community are weakly interconnected._