# Context Intelligence

**Context Intelligence** is a Runs-on-Atlassian Forge app for **Jira** and **Confluence** that detects context gaps, specification drift, cross-document contradictions, lost decisions in comments, and downstream blast radius — with a deterministic core, strict `asUser()` permission isolation, and human-approved remediation.

## The Problem

Engineering teams lose time and ship defects when:

- Linked Confluence specs evolve after a Jira issue is already **In Progress** (*temporal drift*).
- Critical standards live in **unlinked** Confluence pages and contradict an issue or another spec.
- Normative decisions are buried inside **Jira comments** and never promoted back to the source of truth.
- Changes silently affect downstream **blocked** tickets (*blast radius*) with no owner visibility.

## Architecture (Deterministic Core First)

The core engine lives in `context-intelligence/src/core/` and is **pure TypeScript** with **zero imports** from `adapters`, `rovo`, `intelligence`, or `@forge/*`:

- **Verified Evidence Model (`sourceId#blockHash`):** Every finding, section diff, contradiction, and brief cites verified content hashes. Unverified or restricted (`403`/`404`) sources are suppressed completely — no ID, title, URL, or text leaks.
- **Structural Section Diffing (`adfDiff.ts`):** Parses ADF and Confluence storage XHTML into sections and blocks, classifying changes as `cosmetic`, `contextAdded`, `contextChanged`, or `requirementChanged`, with inline word/line diffs (`diff`).
- **BM25 + Fuzzy Discovery (`discovery.ts`):** Builds an ephemeral in-memory `MiniSearch` index strictly from `asUser()`-verified, unlinked Confluence pages stored in KVS.
- **Contradictions & Comment Decision Mining (`contradictions.ts`, `commentDecisions.ts`):** Detects opposite normative claims across linked/discovered docs and extracts `contradicts` / `extends` decisions from Jira comments, ranking target sections by technical term overlap.
- **Blast Radius & Propagation (`propagation.ts`, `graph.ts`):** Computes multi-hop downstream impact across issue links and supports read-only what-if simulations.
- **Code Context Bridge (`codeContext.ts`):** Matches Jira/Confluence terms against a compact, user-supplied module index or Graphify graph (`src/adapters/codeIndex.ts`). Only indexed paths are ever returned.
- **Tenant-Isolated Storage (`src/adapters/store.ts`, `kvsBackend.ts`):** Persists metadata, section hashes, graph edges, audit records, and optional user profiles in `@forge/kvs` (`storage:app`) partitioned by `cloudId`, with OCC locking and transparent sharding.

## Approved Write Actions (Human-in-the-Loop)

No trigger or read tool ever modifies Jira or Confluence. Every write action requires explicit **`approved: true`**, runs strictly **`asUser()`**, and is idempotent per operation key:

- `create-guided-subtask` — creates a role-adapted remediation subtask citing verified evidence.
- `publish-context-brief` — posts a verified context brief comment to Jira.
- `link-discovered-source` — links a discovered Confluence page to a Jira issue.
- `sync-issue-acceptance-criteria` — appends verified Acceptance Criteria to Jira.
- `apply-confluence-section-patch` — patches a verified block in Confluence storage XHTML (`version + 1`).
- `promote-comment-to-confluence` — appends a rescued Jira comment decision non-destructively with a `[ci-decision:<id>]` idempotency marker.
- `batch-sync-impacted-issues` — cascades Acceptance Criteria syncs across accessible, non-Done linked issues.

## Rovo Agent & MCP Integration

Declared in `context-intelligence/manifest.yml` (`rovo.tag: ctxintel`):

- **`rovo:agent` (`Context Intelligence`)** and **`rovo:mcp` (`ci-mcp-server`)** expose read tools (`get-issue-context-brief`, `analyze-blast-radius`, `detect-temporal-drift`, `explain-section-diff`, `get-agent-handoff-package`, `propose-implementation-sync`, `list-comment-decisions`) plus the approved write actions above.
- `get-issue-context-brief` and `get-agent-handoff-package` surface `codeMatches`, `contradictions`, `discoveredSources` (BM25 matches from `asUser()`-verified KVS pages), and `crossDocContradictions`.
- `analyze-blast-radius` / `get-blast-radius` normalize bare Jira keys (`CI-6` → `jira:CI-6`) and numeric Confluence page IDs (`5210114` → `page:5210114`).

## Quick Evaluation & Testing

### 1. Local Validation

From `context-intelligence/`:

```bash
npm test                                    # 351/351 unit & fuzz tests
npm run typecheck                           # Backend + Custom UI typecheck
npm run build:backend                       # TypeScript backend build
npm --prefix static/main-custom-ui run build # Vite Custom UI build
npx forge lint --non-interactive            # Manifest validation
```

### 2. Interactive Sandbox & Graphify Index (Jira Global Page)

1. Open **Apps → Context Intelligence** in Jira (the `jira:globalPage` surface).
2. Scroll to the **Sandbox** panel to interactively explore the causal graph (`@xyflow/react` + `@dagrejs/dagre`), guided role workflows, block-level diffs, and the **Rovo/MCP Console** with deterministic demo data.
3. Under **Code index (Graphify export)**, paste a compact JSON index (`{ "modules": [{ "path": "...", "symbols": [...] }] }`) or a Graphify graph (`{ "nodes": [{ "id", "label", "source_file" }] }`) and click **Save code index**.
4. Open any Jira issue, expand the **Context Intelligence** issue panel, or open **Ask Rovo → Context Intelligence** to inspect gaps, temporal drift, BM25 discovery, comment decisions, code matches, and blast radius.

## Legal & Support

- [Privacy Policy](PRIVACY.md)
- [Terms of Service](TERMS.md)
- Support: `abregomonrroyrobertoalejandro@gmail.com`
