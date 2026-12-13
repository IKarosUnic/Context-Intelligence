# Graph Report - context-intelligence  (2026-12-12)

## Corpus Check
- 109 files · ~78,520 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 1, .tsbuildinfo 1)

## Summary
- 1020 nodes · 2708 edges · 53 communities (50 shown, 3 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 21 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `273607f4`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ref_node_assert
- store.ts
- rovoAction.ts
- discoveryContext.ts
- policy.ts
- ingest.ts
- rules.ts
- main-custom-ui/package.json
- versioning.ts
- eventPipeline.ts
- forgeTrigger.ts
- l2.test.ts
- shared/context.ts
- package.json
- global/App.tsx
- authz.ts
- adfDiff.ts
- ContextPanel.tsx
- Context Intelligence (Forge app)
- repositories.ts
- types.ts
- fuzz.test.ts
- compilerOptions
- panel.test.ts
- adapter.ts
- events.ts
- mcp.ts
- propagation.ts
- resolvers/context.ts
- status.ts
- sandbox.ts
- compilerOptions
- rovo/actions.ts
- forgeContext.ts
- kvsBackend.ts
- adf.ts
- linkLabels.ts
- rovoHydration.test.ts
- graph.ts
- DiscoveryPanel.tsx
- Dlq
- panel.ts
- adversarial.test.ts
- pipeline.test.ts
- impact.ts
- rules.test.ts
- phaseA.test.ts
- hydration.ts
- relevance.ts
- sha256Hex
- xhtml.ts
- forgeBridgeStub.ts

## God Nodes (most connected - your core abstractions)
1. `createEntityStore()` - 40 edges
2. `SourceRecord` - 37 edges
3. `loadIssueContextDetailed()` - 36 edges
4. `ingestJiraIssue()` - 35 edges
5. `sha256Hex()` - 33 edges
6. `processEvent()` - 29 edges
7. `ingestConfluencePage()` - 28 edges
8. `ContextGap` - 27 edges
9. `createRepositories()` - 22 edges
10. `POLICY_V1` - 22 edges

## Surprising Connections (you probably didn't know these)
- `issueWith()` --calls--> `ingestJiraIssue()`  [EXTRACTED]
  test/l1.test.ts → src/core/ingest.ts
- `issueWithPages()` --calls--> `ingestJiraIssue()`  [EXTRACTED]
  test/pageReads.test.ts → src/core/ingest.ts
- `setup()` --calls--> `createDlq()`  [EXTRACTED]
  test/e2ePipeline.test.ts → src/adapters/dlq.ts
- `setup()` --calls--> `createRepositories()`  [EXTRACTED]
  test/e2ePipeline.test.ts → src/adapters/repositories.ts
- `setup()` --calls--> `createRepositories()`  [EXTRACTED]
  test/pipeline.test.ts → src/adapters/repositories.ts

## Import Cycles
- None detected.

## Communities (53 total, 3 thin omitted)

### Community 0 - "ref_node_assert"
Cohesion: 0.08
Nodes (15): IngestContext, appContext, FIXTURES, userContext, BeginsWith, context, FIXTURES, issueWith() (+7 more)

### Community 1 - "store.ts"
Cohesion: 0.06
Nodes (50): assertStorable(), assertStorableRow(), BackendListResult, buildKey(), byteSize(), canonicalJson(), chunkRowBytes(), contentEtag() (+42 more)

### Community 2 - "rovoAction.ts"
Cohesion: 0.05
Nodes (53): applyRemediation(), ApplyRemediationInput, backendFromKvs(), HttpResult, previewRemediation(), RemediationResult, send(), storeFor() (+45 more)

### Community 3 - "discoveryContext.ts"
Cohesion: 0.08
Nodes (44): DiscoveryMatchView, DiscoveryResponse, HttpResult, loadDiscovery(), pageIdOf(), recordText(), storageBodyOf(), LoadIssueContextInput (+36 more)

### Community 4 - "policy.ts"
Cohesion: 0.13
Nodes (22): DeadLetterEntry, DeadLetterInput, dlqIdFor(), DlqOptions, DlqStatus, retryDelayMs(), SweepResult, cutoffIso() (+14 more)

### Community 5 - "ingest.ts"
Cohesion: 0.13
Nodes (23): PageLink, applyEdgeObservation(), walkRelated(), Actor, asArray(), descriptionStateOf(), ingestConfluencePage(), ingestJiraIssue() (+15 more)

### Community 6 - "rules.ts"
Cohesion: 0.14
Nodes (27): sectionEvidenceIds(), millisBetween(), assess(), assessFrom(), brokenLinkGaps(), closedDependencyGaps(), DOCUMENT_RULE_IDS, DOCUMENT_RULES (+19 more)

### Community 7 - "main-custom-ui/package.json"
Cohesion: 0.08
Nodes (24): @types/react, @types/react-dom, dependencies, @forge/bridge, react, react-dom, description, devDependencies (+16 more)

### Community 8 - "versioning.ts"
Cohesion: 0.17
Nodes (22): Capped, capText(), collapseWhitespace(), normaliseLines(), safeSummary(), toExcerpt(), toExplanation(), toTitle() (+14 more)

### Community 9 - "eventPipeline.ts"
Cohesion: 0.16
Nodes (23): deletedRecord(), enqueueDeadLetter(), ingestContext(), outcome(), PipelineOutcome, PipelineStatus, processEvent(), readFailureCode() (+15 more)

### Community 10 - "forgeTrigger.ts"
Cohesion: 0.18
Nodes (19): handleProductEvent(), HttpResult, productTrigger(), readJson(), siteUrlFromPage(), createKvsBackend(), createRepositories(), reprocessEventFor() (+11 more)

### Community 11 - "l2.test.ts"
Cohesion: 0.10
Nodes (18): ActiveRole, CognitiveDensity, CoordinationRecommendation, coordinationRecommendations(), DEFAULT_PROFILE, DEN, FAM, Familiarity (+10 more)

### Community 12 - "shared/context.ts"
Cohesion: 0.13
Nodes (23): AssessmentState, AssessmentView, _CONTEXT_PARSER_MARKER, ContradictionSideView, CoverageView, DescriptionStateView, DetectionResult, DiscoveryEvidenceView (+15 more)

### Community 13 - "package.json"
Cohesion: 0.09
Nodes (22): dependencies, @forge/api, @forge/kvs, @forge/resolver, description, devDependencies, @types/node, typescript (+14 more)

### Community 14 - "global/App.tsx"
Cohesion: 0.15
Nodes (18): @forge/bridge, react, react-dom, App(), RANK, rootElement, rootElement, fetchHealth() (+10 more)

### Community 15 - "authz.ts"
Cohesion: 0.14
Nodes (15): SourceRead, ReadResult, DeliveredImpact, deliverImpactReport(), ImpactDeliveryDeps, ReportRead, denialFor(), DENIALS (+7 more)

### Community 16 - "adfDiff.ts"
Cohesion: 0.16
Nodes (22): asNode(), blockHashOf(), BlockKind, compareBlocks(), comparisonKey(), decideChangeKind(), diffSectionDocuments(), finishSection() (+14 more)

### Community 17 - "ContextPanel.tsx"
Cohesion: 0.14
Nodes (20): App(), BriefGroups(), CausalTracer(), HumanBar(), LEVELS, ROLE_LABEL, SandboxPanel(), BlastView (+12 more)

### Community 18 - "Context Intelligence (Forge app)"
Cohesion: 0.17
Nodes (11): Build, lint, deploy, install, Context Intelligence (Forge app), Current scope (Task 2, step 2.6), Known limitation: Confluence page deletion, Prerequisites, Register the app (one time), Scripts, Two installs are required (+3 more)

### Community 19 - "repositories.ts"
Cohesion: 0.10
Nodes (5): Repositories, SaveSourceResult, StoredSectionDocument, edgePrefix(), Signal

### Community 20 - "types.ts"
Cohesion: 0.13
Nodes (20): PageIngest, PageReads, PanelGap, AssessInput, RulePage, AssessmentCoverage, AssessmentState, BodyState (+12 more)

### Community 21 - "fuzz.test.ts"
Cohesion: 0.18
Nodes (10): COVERAGE, EDGE_TYPES, hostileAdf(), hostileXhtml(), mulberry32(), randomGap(), randomGraph(), randomText() (+2 more)

### Community 22 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, declaration, esModuleInterop, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, lib, module (+12 more)

### Community 23 - "panel.test.ts"
Cohesion: 0.13
Nodes (15): vite, @vitejs/plugin-react, PageReader, buildIssueContextResponse(), evidenceFromRecord(), context, FIXTURES, issueWithPages() (+7 more)

### Community 24 - "adapter.ts"
Cohesion: 0.14
Nodes (14): DocumentSection, SectionChangeKind, CoordinationSignal, BriefInput, BriefSectionInput, Contradiction, ExtractionInput, extractRequirements() (+6 more)

### Community 25 - "events.ts"
Cohesion: 0.16
Nodes (15): ConfluenceEventType, eventPayloadSize(), EventRejectReason, isPayloadWithinLimit(), isRecord(), isTriggerEventType(), JiraEventType, ParsedEvent (+7 more)

### Community 26 - "mcp.ts"
Cohesion: 0.16
Nodes (16): detectTemporalDrift(), getIssueContextBrief(), SectionDiffRequest, asBriefSections(), asSections(), asStringSet(), isRecord(), ROVO_MCP_TOOLS (+8 more)

### Community 27 - "propagation.ts"
Cohesion: 0.18
Nodes (15): sectionChangeRef, WalkResult, blastRadius, causalNext(), edgeWeight(), GapDiff, ImpactPlan, ImpactPlanInput (+7 more)

### Community 28 - "resolvers/context.ts"
Cohesion: 0.17
Nodes (10): @forge/resolver, createDlq(), loadIssueContext(), degradedResponse(), ContextRequest, RecoveryStatusResponse, registerContext(), registerRecoveryStatus() (+2 more)

### Community 29 - "status.ts"
Cohesion: 0.27
Nodes (13): checkIssueReadableAsUser(), registerHealth(), ResolverRequest, APP_NAME, APP_PHASE, buildHealthResponse(), HealthRequest, HealthResponse (+5 more)

### Community 30 - "sandbox.ts"
Cohesion: 0.18
Nodes (14): RecoveryStatusView, pre, runSandboxRovoTool(), SANDBOX_EDGES, SANDBOX_NODES, SANDBOX_ROVO_TOOLS, SandboxEdge, sandboxGap() (+6 more)

### Community 31 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+7 more)

### Community 32 - "rovo/actions.ts"
Cohesion: 0.19
Nodes (12): explainSectionDiff(), sectionLabel(), verifiedBlockKeys(), explainSectionDiff(), ExtractionRequest, extractRequirementsTool(), getBlastRadius, isSectionDocument() (+4 more)

### Community 33 - "forgeContext.ts"
Cohesion: 0.28
Nodes (12): backendFromKvs(), escapeXml(), HttpResult, loadIssueContextDetailed(), readJson(), storageBodyOf(), emptyHydration(), expandVerifiedBlocks() (+4 more)

### Community 34 - "kvsBackend.ts"
Cohesion: 0.15
Nodes (4): CreateKvsBackendOptions, KvsClient, KvsQuery, KvsSetOptions

### Community 35 - "adf.ts"
Cohesion: 0.28
Nodes (11): AdfNode, adfToText(), asNode(), BLOCK_TYPES, collectHrefs(), extractAdfPageLinks(), isRecord(), PAGE_ID_PATTERNS (+3 more)

### Community 36 - "linkLabels.ts"
Cohesion: 0.18
Nodes (12): ACTION_ITEM_LITERALS, BLOCKED_BY_LITERALS, BLOCKS_LITERALS, classifyLink(), CLONES_LITERALS, DEPENDENCY_OF_LITERALS, DEPENDS_ON_LITERALS, fingerprint() (+4 more)

### Community 37 - "rovoHydration.test.ts"
Cohesion: 0.15
Nodes (11): after, before, deps, diff, edges, hydrated, issueRecord, pageRecord (+3 more)

### Community 38 - "graph.ts"
Cohesion: 0.33
Nodes (10): buildGraph(), docEntityId(), edgeFromIssueLink(), edgeId(), GraphBuild, issueKeyOf(), WalkStep, workEntityId() (+2 more)

### Community 39 - "DiscoveryPanel.tsx"
Cohesion: 0.27
Nodes (10): applyRemediation(), ContradictionView, DiscoveryView, fetchDiscovery(), previewRemediation(), DiscoveryPanel(), opKey(), Pending (+2 more)

### Community 41 - "panel.ts"
Cohesion: 0.47
Nodes (9): ReasonCode, HumanProfile, DescriptionState, LinkLiteralTelemetry, BuildIssueContextInput, DegradedOptions, IssueContextResponse, ContextBrief (+1 more)

### Community 42 - "adversarial.test.ts"
Cohesion: 0.20
Nodes (4): assertExtractionGrounded(), REQ_BEFORE, REQ_CHANGED, REQ_COSMETIC

### Community 43 - "pipeline.test.ts"
Cohesion: 0.25
Nodes (4): dependentIssue, FIXTURES, readJson(), setup()

### Community 44 - "impact.ts"
Cohesion: 0.32
Nodes (6): @forge/api, ImpactRequest, ImpactResponse, readableAsUser(), registerImpact(), reportIdFrom()

### Community 45 - "rules.test.ts"
Cohesion: 0.29
Nodes (7): GraphInput, IssueLinkRef, RuleContext, context, FIXTURES, issueContext(), readJson()

### Community 46 - "phaseA.test.ts"
Cohesion: 0.32
Nodes (5): context, FIXTURES, issueFixture(), pageFixture(), readJson()

### Community 47 - "hydration.ts"
Cohesion: 0.48
Nodes (6): SectionDiff, SectionDocument, HydratedIssueContext, SectionTreePair, CausalStep, Relationship

### Community 48 - "relevance.ts"
Cohesion: 0.38
Nodes (5): BriefItem, classifyRelevance(), coalesceGaps(), RelevanceLevel, ROOT()

### Community 49 - "sha256Hex"
Cohesion: 0.43
Nodes (6): IV, K, rotr(), sha256Bytes(), sha256Hex(), toHex()

### Community 50 - "xhtml.ts"
Cohesion: 0.47
Nodes (5): BLOCK_TAGS, decodeEntities(), ENTITIES, xhtmlLinks(), xhtmlToText()

## Knowledge Gaps
- **5 isolated node(s):** `@types/node`, `typescript`, `@types/react`, `@types/react-dom`, `typescript`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 379 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `createEntityStore()` connect `store.ts` to `ref_node_assert`, `forgeContext.ts`, `rovoAction.ts`, `discoveryContext.ts`, `policy.ts`, `forgeTrigger.ts`, `adversarial.test.ts`, `impact.ts`, `l2.test.ts`, `pipeline.test.ts`, `fuzz.test.ts`, `resolvers/context.ts`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **What connects `@types/node`, `typescript`, `@types/react` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ref_node_assert` be split into smaller, more focused modules?**
  _Cohesion score 0.07899159663865546 - nodes in this community are weakly interconnected._
- **Why does `@forge/bridge` connect `global/App.tsx` to `shared/context.ts`, `main-custom-ui/package.json`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `store.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06338028169014084 - nodes in this community are weakly interconnected._
- **Why does `Dlq` connect `Dlq` to `eventPipeline.ts`, `policy.ts`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `rovoAction.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05030181086519115 - nodes in this community are weakly interconnected._