# Context Intelligence — Product Specification

Phase 0. Status: for review. No application code is written in this phase.

## 1. Vision

Context Intelligence (CI) is a proactive context layer for Atlassian teams.

- Traditional systems store information.
- Search systems retrieve information when a person asks.
- AI assistants answer questions when a person asks.
- CI works before a person asks. It finds the information a task needs, finds gaps in that information, and warns the people that a change may affect their work.

Plain meaning of key terms used in all Phase 0 documents:

- **Context:** the information a person needs to do a task correctly. Example: the linked design document, the dependency ticket, and the latest API decision.
- **Context gap:** missing, old, contradictory, or weak information. Example: a ticket links to a design document, but the document changed last week and the ticket still describes the old design.
- **Evidence:** a traceable link to the source of a finding. Example: "Jira issue PROJ-42, changed 9 Dec." A finding without evidence is not shown to users.
- **Change propagation:** when information changes, find the other tasks and people that the change may affect.

## 2. Problem statement

Software teams lose time and make errors because needed information is scattered across Jira, Confluence, and code, and because changes in one place do not warn people in another place.

Typical failures:

1. A developer starts a task without a relevant requirement, design document, or decision.
2. A linked document changes, but the linked Jira task is not updated.
3. A dependency task changes state, but the dependent task owner does not know.
4. A person searches for information that the system already knows is relevant.
5. An AI assistant gives an answer with no source, so the person cannot trust or check it.

## 3. Target users

First target market: software development teams on Jira Cloud and Confluence Cloud.

| User | Need | Main surface |
|---|---|---|
| Developer | Know if a task is ready to start, and what is missing | Jira issue panel |
| Tech lead / project lead | See gaps and change impact across a project | Jira global page dashboard |
| Reviewer / decision maker | Understand why CI made a recommendation | Issue panel, Rovo agent answer |
| Admin | Control scopes, enable external MCP tools, approve updates | Atlassian admin |

Non-targets for the MVP: business teams, Jira Service Management only sites, self-hosted Data Center, any user role that needs data the app has no permission to read.

## 4. Core capabilities (six engines)

1. **Context Radar.** Detect relevant changes in work items, documents, decisions, and dependencies. Source: Forge triggers and scheduled polling.
2. **Context Graph Engine.** Connect tasks, people, teams, documents, decisions, and objectives in one graph model (Section 5 of TECHNICAL_ARCHITECTURE.md).
3. **Context Gap Analyzer.** Find missing, outdated, contradictory, or insufficient information, with rules (deterministic core) before any AI step.
4. **Context Reasoning Engine.** Score relevance, impact, and urgency from graph distance, recency, dependency type, and assignee role. Scores are computed by code, not by a language model.
5. **Context Delivery Engine.** Deliver findings in the Jira issue panel, the global page dashboard, and on-demand Rovo answers. No unsolicited messages in the MVP.
6. **Context Feedback Engine.** Store user feedback such as "useful", "not relevant", or "wrong". Feedback changes future ranking only. Feedback is never treated as fact and never overrides source evidence.

Cross-cutting capability: **Change Propagation.** When a source changes, walk the graph, list affected tasks and people, and create a delivery for a human to review.

## 5. User journeys

### Journey 1 — Task readiness (MVP core)

1. A developer opens a Jira task.
2. The issue panel shows a readiness state: Ready, Gaps found, or Unknown.
3. Each gap shows evidence: source link, what changed, and when.
4. The developer opens the linked document or asks for an update action. Any write action needs human confirmation.

### Journey 2 — Change propagation (MVP core)

1. A Confluence design page linked to three Jira tasks is updated.
2. CI detects the change within minutes (Forge trigger delivery can take up to 3 minutes).
3. CI marks the three tasks as "context may be outdated" and stores the evidence.
4. Each task owner sees the warning in the issue panel. The lead sees all three on the dashboard.

### Journey 3 — Ask Rovo (MVP, bonus)

1. A user asks the Rovo agent: "What is missing for PROJ-42?"
2. The agent calls a CI action. The action returns facts and evidence from the deterministic core.
3. The agent explains the findings. It does not invent facts. It does not write to Jira without approval.

### Journey 4 — Give feedback (MVP core)

1. A user marks a finding "not relevant" with an optional reason.
2. CI stores the feedback against that finding type and scope.
3. Future scores for similar findings go down. The evidence record stays unchanged.

## 6. MVP boundaries

### In scope for Codegeist 2026 (deadline 22 Dec 2026, 12:00 PT)

- Jira Cloud data: issues, links, status, assignees, comments as evidence.
- Confluence Cloud data: pages found by search and by Jira links; page change events.
- One Jira issue panel and one Jira global page (Forge allows only one global page per app).
- Deterministic gap rules and change propagation over the CI graph in Forge storage.
- Optional AI summaries through the Forge LLMs API, only where the deterministic core has already found the facts. The deterministic core works with no LLM.
- One Rovo agent with read-only actions, plus `rovo:mcp` exposure of the same read actions if time permits (Preview feature, see feasibility).
- Feedback capture in the panel and dashboard.

### Out of scope for the MVP

- Bitbucket ingestion beyond a documented design. Forge exposes only a subset of Bitbucket endpoints, and no Bitbucket Forge trigger was verified. See ATLASSIAN_FEASIBILITY.md.
- Teamwork Graph as a dependency. Access is allowlist/EAP-gated with conflicting official status. It is an optional enhancement only after a real call succeeds on the demo tenant.
- Autonomous writes: no automatic comments, transitions, or edits. Every consequential action needs a human click.
- Standalone MCP server hosting. Use Forge `rovo:mcp` instead.
- Cross-product data that the installation does not have permission to read.

## 7. Success criteria for the demo scenario

The demo in Section 7 of the brief must run on real Jira and Confluence data in a test tenant:

1. Developer opens a task, sees readiness and gaps with evidence links.
2. Lead updates a linked Confluence page.
3. Within a few minutes, affected tasks show an outdated-context warning.
4. Rovo agent answer matches the panel findings and cites the same evidence.
5. A proposed action (for example, add a comment) appears only as a proposal for human approval.

## 8. Product principles

- Evidence first. No evidence, no recommendation.
- Deterministic first. Code decides facts, scores, and permissions. AI explains and summarises.
- Least permission. Request only the scopes the MVP uses.
- No fake data in production logic. Demo data lives in a separate fixture script that creates real test issues and pages.
