# Context Intelligence (Atlassian Forge App)

**Context Intelligence** is a proactive contextual intelligence layer for software teams on Atlassian Forge. It connects Jira issues, Confluence specifications, and codebase context into a permission-isolated causal graph (`asUser()`), surfaces specification drift, normative contradictions, temporal drift, and blast radius, and exposes verified evidence to both human roles and AI agents via **Rovo** (`rovo:agent`) and **Atlassian MCP** (`rovo:mcp`).

---

## Key Capabilities

- **Deterministic, Evidence-First Core:** Pure TypeScript analysis in `src/core/` (ingestion, structural ADF/XHTML section diffing, MiniSearch BM25 discovery, contradiction & comment-decision mining, temporal drift, and multi-hop blast radius propagation). Every finding cites verified `sourceId#blockHash` evidence.
- **Strict Permission Isolation (`asUser()`):** Sources the current user cannot read are never leaked (no title, ID, hash, or URL); restricted nodes appear only as neutral placeholders with suppressed counts.
- **Jira Issue Panel (`jira:issuePanel`):**
  - Readiness assessment (`needs_attention` / `ready` / `not_checked`) and pre-flight check.
  - Role-adapted views (**Onboarding**, **Developer**, **Tech Lead**, **QA**, **PM**) with summary or technical density.
  - Interactive **Causal Map & Diff** (`@xyflow/react` + `@dagrejs/dagre`), **Guided Workflow**, **What-If Simulator**, and self-contained CSP-safe HTML/SVG diagram export.
  - **Discovery, Contradictions & Comment Decisions:** Finds unlinked Confluence pages, flags normative contradictions, and extracts decisions from Jira comments.
  - **Human-Approved Write Actions:** Read-only by default; Jira/Confluence writes (Acceptance Criteria sync, Confluence section patch, comment decision promotion, guided subtask, brief comment) always show a diff/payload preview and require explicit user confirmation (`approved: true` + idempotent `operationKey`).
- **Jira Global Page (`jira:globalPage`):**
  - Site health, storage/DLQ recovery status, **Release & Coordination Radar** (with cascade batch-sync preview), **What-If Sandbox**, **Graphify Code Index** paste panel, and an interactive **Rovo / MCP Sandbox Console**.
- **Rovo Agent & Atlassian MCP (`rovo:agent`, `rovo:mcp`):**
  - Exposes 14 Forge `action` modules (read-only `GET` briefs/blast-radius/drift/diffs/handoffs + human-approved `CREATE`/`UPDATE` remediation actions) via Rovo (`Context Intelligence`) and Atlassian MCP (`ci-mcp-server`).

---

## Forge Architecture & Scopes (`manifest.yml`)

- **Runtime:** `nodejs24.x` (`arm64`, 256 MB)
- **Compatibility:** Cross-app installation (`jira: required`, `confluence: optional`) so Jira and Confluence share one installation and one KVS storage namespace.
- **Modules:** `jira:issuePanel`, `jira:globalPage`, `function` (5), `trigger` (Jira issue created/updated/deleted + Confluence page created/updated), `scheduledTrigger` (hourly DLQ/retention sweep), `action` (14), `rovo:agent` (`ci-context-agent`), `rovo:mcp` (`ci-mcp-server`).
- **Scopes:**
  - `read:jira-work`, `read:jira-user`
  - `read:confluence-content.summary`, `read:page:confluence`
  - `write:jira-work`, `write:page:confluence` *(used only after explicit human confirmation via `asUser()`)*
  - `storage:app`

---

## Judge Setup & Testing Instructions

### 1. Install the App (Jira + Confluence)

Install via the **Forge sharing link** on an Atlassian Cloud site that has both **Jira** and **Confluence** (or via CLI):

```bash
forge install --site <your-site>.atlassian.net --product Jira
forge install --site <your-site>.atlassian.net --product Confluence
```

> Both Jira and Confluence installations are needed so Confluence page events (`avi:confluence:created:page`, `avi:confluence:updated:page`) and Jira issue events flow into the shared `storage:app` namespace.

### 2. Test the Jira Issue Panel

1. Create or open a **Confluence** page with clear requirements (e.g., headings like `## Acceptance criteria` and normative statements using `MUST` / `SHALL` / `NOT`).
2. Create or open a **Jira** issue and link that Confluence page (via Jira's remote/Confluence page link).
3. Open the **Context Intelligence** panel on the Jira issue:
   - Inspect the readiness state, detected gaps, and verified `sourceId#blockHash` evidence.
   - Switch **Role** (`Onboarding`, `Developer`, `Tech Lead`, `QA`, `PM`) and **Density** (`Summary` / `Technical`) to see role-adapted guidance.
   - Click **Open Causal Map & Diff (Fullscreen)** to explore the interactive `@xyflow/react` causal graph, **Guided Workflow**, **What-If Simulator**, and **Export visual map**.
4. **Test Drift & Diff Detection:** Edit a requirement on the linked Confluence page (e.g., change a `MUST` rule), then click **Refresh** in the Jira issue panel. Expect a `Requirement changed in Confluence` finding with a red/green block diff.
5. **Test Human-Approved Sync:** Click **Sync Acceptance Criteria** to preview the exact diff before confirming, then confirm to update the Jira issue's Acceptance Criteria section via `asUser()`.
6. **Test Discovery & Comment Decisions:**
   - Create an unlinked Confluence page mentioning the same topic and check the **Discovery** tab in the panel.
   - Add a Jira comment that contradicts or extends the linked Confluence spec and check the **Comment decisions** tab to preview/promote it to Confluence.
7. **Test Permission Isolation:** View the same Jira issue as a user who does **not** have permission to read the linked Confluence page. Expect restricted placeholders with zero leaked titles, IDs, hashes, or URLs.

### 3. Test the Global Page (`Context Intelligence`)

1. Open **Apps → Context Intelligence** in Jira.
2. Review **Health**, **Recovery / DLQ Status**, and the **Release & Coordination Radar**.
3. Use the **Sandbox** to simulate a spec change and inspect the **Causal Map** / **Guided Workflow**.
4. Use the **Rovo / MCP Console** to run read-only tool payloads locally against demo data.

### 4. Test Rovo Agent & Atlassian MCP

1. Open **Rovo Chat** in Jira/Confluence and select the **Context Intelligence** agent (`ci-context-agent`).
2. Ask: *"What changed in the linked specification page for PROJ-1?"* or *"Which pages look relevant but are not linked?"*
3. Verify that the agent cites `sourceId#blockHash` evidence IDs and asks for explicit confirmation before calling any write action.
4. Connect an MCP-compatible client to the site's **Atlassian MCP server** (`ci-mcp-server`) to invoke `get-issue-context-brief`, `analyze-blast-radius`, `detect-temporal-drift`, `explain-section-diff`, `get-agent-handoff-package`, or `propose-implementation-sync`.

---

## Local Development & Validation

```bash
# From context-intelligence/
npm install
npm test                                    # Unit, contract, fuzz, and E2E pipeline tests
npm run typecheck                           # Strict TypeScript check (backend + Custom UI)
npm run build:backend                       # Compile backend to dist/
npm --prefix static/main-custom-ui run build # Build React Custom UI (panel.html + global.html)
forge lint --non-interactive                # Validate manifest.yml and scopes
```

| Script | Purpose |
|---|---|
| `npm test` | Backend unit, contract, fuzz, and E2E tests (Node test runner) |
| `npm run typecheck` | Strict TypeScript check for backend and Custom UI |
| `npm run build:backend` | Compile TypeScript backend to `dist/` |
| `npm run lint:forge` | Run `forge lint --non-interactive` |
