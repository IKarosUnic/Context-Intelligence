# Graph Report - context-intelligence  (2026-12-10)

## Corpus Check
- 87 files · ~46,678 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 1, .tsbuildinfo 1)

## Summary
- 694 nodes · 1705 edges · 24 communities (21 shown, 3 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 12 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `38ec2d91`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ingest.ts
- shared/context.ts
- l2.test.ts
- eventPipeline.ts
- rules.ts
- repositories.ts
- store.ts
- main-custom-ui/package.json
- authz.ts
- package.json
- versioning.ts
- compilerOptions
- forgeContext.ts
- forgeTrigger.ts
- kvsBackend.ts
- status.ts
- compilerOptions
- adf.ts
- Context Intelligence (Forge app)
- impact.ts
- uiParser.test.ts
- EntityStore
- forgeBridgeStub.ts

## God Nodes (most connected - your core abstractions)
1. `ingestJiraIssue()` - 34 edges
2. `SourceRecord` - 29 edges
3. `ingestConfluencePage()` - 28 edges
4. `processEvent()` - 25 edges
5. `loadIssueContext()` - 24 edges
6. `createEntityStore()` - 21 edges
7. `ContextGap` - 21 edges
8. `runRules()` - 19 edges
9. `compilerOptions` - 18 edges
10. `createRepositories()` - 17 edges

## Surprising Connections (you probably didn't know these)
- `setup()` --calls--> `createRepositories()`  [EXTRACTED]
  test/pipeline.test.ts → src/adapters/repositories.ts
- `setup()` --calls--> `createRepositories()`  [EXTRACTED]
  test/repositories.test.ts → src/adapters/repositories.ts
- `FakeStorage` --inherits--> `StorageBackend`  [EXTRACTED]
  test/support/fakeStorage.ts → src/adapters/store.ts
- `build()` --calls--> `buildGraph()`  [EXTRACTED]
  test/graph.test.ts → src/core/graph.ts
- `setup()` --calls--> `buildGraph()`  [EXTRACTED]
  test/repositories.test.ts → src/core/graph.ts

## Import Cycles
- None detected.

## Communities (24 total, 3 thin omitted)

### Community 0 - "ingest.ts"
Cohesion: 0.06
Nodes (60): Actor, asArray(), descriptionStateOf(), ingestConfluencePage(), IngestContext, ingestJiraIssue(), isRecord(), IssueLinkRef (+52 more)

### Community 1 - "shared/context.ts"
Cohesion: 0.06
Nodes (56): @forge/bridge, react, react-dom, App(), RANK, rootElement, App(), rootElement (+48 more)

### Community 2 - "l2.test.ts"
Cohesion: 0.06
Nodes (48): WalkResult, ActiveRole, CognitiveDensity, CoordinationRecommendation, coordinationRecommendations(), CoordinationSignal, DEFAULT_PROFILE, DEN (+40 more)

### Community 3 - "eventPipeline.ts"
Cohesion: 0.06
Nodes (51): deletedRecord(), ingestContext(), outcome(), PipelineDeps, PipelineOutcome, PipelineStatus, processEvent(), readFailureCode() (+43 more)

### Community 4 - "rules.ts"
Cohesion: 0.07
Nodes (57): Repositories, SaveSourceResult, ReasonCode, GraphInput, millisBetween(), HumanProfile, DescriptionState, PageIngest (+49 more)

### Community 5 - "repositories.ts"
Cohesion: 0.06
Nodes (30): cutoffIso(), RetentionResult, runRetention(), applyEdgeObservation(), buildGraph(), docEntityId(), edgeFromIssueLink(), edgeId() (+22 more)

### Community 6 - "store.ts"
Cohesion: 0.08
Nodes (28): assertStorable(), BackendListResult, buildKey(), byteSize(), createEntityStore(), checkTenant(), get(), listWithMeta() (+20 more)

### Community 7 - "main-custom-ui/package.json"
Cohesion: 0.07
Nodes (26): @types/react, @types/react-dom, vite, @vitejs/plugin-react, dependencies, @forge/bridge, react, react-dom (+18 more)

### Community 8 - "authz.ts"
Cohesion: 0.13
Nodes (16): SourceRead, ReadResult, DeliveredImpact, deliverImpactReport(), ImpactDeliveryDeps, ReportRead, classifyStatus(), denialFor() (+8 more)

### Community 9 - "package.json"
Cohesion: 0.09
Nodes (21): dependencies, @forge/api, @forge/kvs, @forge/resolver, description, devDependencies, @types/node, typescript (+13 more)

### Community 10 - "versioning.ts"
Cohesion: 0.18
Nodes (18): Capped, capText(), collapseWhitespace(), safeSummary(), toExcerpt(), toExplanation(), toTitle(), toUrl() (+10 more)

### Community 11 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, declaration, esModuleInterop, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, lib, module (+12 more)

### Community 12 - "forgeContext.ts"
Cohesion: 0.23
Nodes (15): @forge/kvs, backendFromKvs(), HttpResult, loadIssueContext(), LoadIssueContextInput, readJson(), systemClock, normaliseProfile() (+7 more)

### Community 13 - "forgeTrigger.ts"
Cohesion: 0.24
Nodes (12): handleProductEvent(), HttpResult, productTrigger(), readJson(), siteUrlFromPage(), createKvsBackend(), createRepositories(), cloudIdFromContext() (+4 more)

### Community 14 - "kvsBackend.ts"
Cohesion: 0.14
Nodes (5): CreateKvsBackendOptions, KvsClient, KvsQuery, KvsSetOptions, BeginsWith

### Community 15 - "status.ts"
Cohesion: 0.27
Nodes (13): checkIssueReadableAsUser(), registerHealth(), ResolverRequest, APP_NAME, APP_PHASE, buildHealthResponse(), HealthRequest, HealthResponse (+5 more)

### Community 16 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+7 more)

### Community 17 - "adf.ts"
Cohesion: 0.23
Nodes (13): AdfNode, adfToText(), asNode(), BLOCK_TYPES, collectHrefs(), extractAdfPageLinks(), isRecord(), PAGE_ID_PATTERNS (+5 more)

### Community 18 - "Context Intelligence (Forge app)"
Cohesion: 0.17
Nodes (11): Build, lint, deploy, install, Context Intelligence (Forge app), Current scope (Task 2, step 2.6), Known limitation: Confluence page deletion, Prerequisites, Register the app (one time), Scripts, Two installs are required (+3 more)

### Community 19 - "impact.ts"
Cohesion: 0.23
Nodes (9): @forge/api, @forge/resolver, ImpactRequest, ImpactResponse, readableAsUser(), registerImpact(), reportIdFrom(), handler (+1 more)

### Community 20 - "uiParser.test.ts"
Cohesion: 0.24
Nodes (3): stubUrl, parsed(), payload()

## Knowledge Gaps
- **5 isolated node(s):** `@types/node`, `typescript`, `@types/react`, `@types/react-dom`, `typescript`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 272 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `@forge/bridge` connect `shared/context.ts` to `main-custom-ui/package.json`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **What connects `@types/node`, `typescript`, `@types/react` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ingest.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05708548479632817 - nodes in this community are weakly interconnected._
- **Why does `@forge/api` connect `impact.ts` to `package.json`, `forgeContext.ts`, `forgeTrigger.ts`, `status.ts`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `shared/context.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05501165501165501 - nodes in this community are weakly interconnected._
- **Why does `@forge/kvs` connect `forgeContext.ts` to `package.json`, `impact.ts`, `forgeTrigger.ts`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Should `l2.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.055299539170506916 - nodes in this community are weakly interconnected._