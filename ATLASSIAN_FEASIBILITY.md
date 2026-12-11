# Context Intelligence — Atlassian Feasibility

Verified 10 Dec 2026 against official Atlassian documentation. Anything not listed here as verified was not confirmed and must not be claimed.

## 1. Verified Forge capabilities

| Capability | Status | Evidence |
|---|---|---|
| `jira:issuePanel` module (new issue view; button visible only to users who can edit the issue) | Documented, not labelled Preview | https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel |
| `jira:globalPage` module — **only one per app**, extra pages fail deployment | Documented | https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page |
| `function` module (resolvers, handlers) | Documented | https://developer.atlassian.com/platform/forge/manifest-reference/modules/function |
| `trigger` module — Jira events `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:deleted:issue`, `avi:jira:assigned:issue`, each needs `read:jira-work` | Documented | https://developer.atlassian.com/platform/forge/events-reference/jira |
| `trigger` module — Confluence events `avi:confluence:created:page`, `avi:confluence:updated:page` (and more page events) | Documented | https://developer.atlassian.com/platform/forge/events-reference/confluence |
| Trigger delivery may take up to 3 minutes | Documented | https://developer.atlassian.com/platform/forge/manifest-reference/modules/trigger |
| `scheduledTrigger` — intervals `fiveMinute`, `hour`, `day`, `week` | Documented | https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger |
| Key-Value Store + Custom Entity Store via `@forge/kvs`, scope `storage:app` | Documented. Limits verified 10 Dec 2026: 240 KiB per value, 500-char key, 20 entity types per app, 7 indexes and 50 attributes per entity, 100 conditions per query, 1,000 RPS per installation | https://developer.atlassian.com/platform/forge/limits-kvs-ce (page updated 28 Sep 2026), https://developer.atlassian.com/platform/forge/storage-reference/kvs |
| Object Store | **Preview** (max object 1 GB) | https://developer.atlassian.com/platform/forge/storage-reference/object-store |
| Forge SQL | Status conflict in official docs (Preview in one index, unlabelled in another) — **do not depend on it** | https://developer.atlassian.com/platform/forge/manifest-reference/modules/index-common/ |
| Custom UI (iframe, any frontend framework incl. React) | Documented. Distinct from UI Kit `@forge/react` | https://developer.atlassian.com/platform/forge/custom-ui |
| Egress permissions (`permissions.external.fetch`) | Required for any external domain; separate from OAuth scopes | https://developer.atlassian.com/platform/forge/runtime-egress-permissions |
| Direct install by site admin via CLI; Marketplace not required for Codegeist | Documented | https://developer.atlassian.com/platform/forge/distribute-your-apps |

Minimal manifest shape (from official references):

```yaml
modules:
  jira:issuePanel:
    - key: issue-panel
      resource: main
      resolver: { function: resolver }
      render: native
      title: Context Intelligence
  jira:globalPage:
    - key: global-page
      resource: main
      resolver: { function: resolver }
      render: native
      title: Context Intelligence
  trigger:
    - key: issue-changed
      function: main
      events: [avi:jira:created:issue, avi:jira:updated:issue]
    - key: page-changed
      function: main
      events: [avi:confluence:created:page, avi:confluence:updated:page]
  scheduledTrigger:
    - key: sweep
      function: main
      interval: hour
  function:
    - key: main
      handler: index.run
    - key: resolver
      handler: index.resolver
permissions:
  # Approved Task 2 baseline: see TASK_2_APPROVED_SPEC.md Section 1.
  scopes: [read:jira-work, read:confluence-content.summary, read:page:confluence, storage:app]
```

## 2. Product APIs via Forge

All calls use `api.asApp()` or `api.asUser()` from `@forge/api`: `requestJira`, `requestConfluence`, `requestBitbucket`. Impersonation (`asUser(accountId)`) requires `allowImpersonation: true` for the scopes. (https://developer.atlassian.com/platform/forge/apis-reference/fetch-api-product.requestjira/)

- **Jira REST:** search is `GET /rest/api/3/search/jql`; issue links are a separate documented API group. `forge lint` accepts only `/rest/api/3` paths — v2 paths are not lintable. Content is ADF (Atlassian Document Format, JSON). Scopes: `read:jira-work` (read/search), `write:jira-work` (only if a future approved write needs it; not in MVP). (https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/)
- **Confluence REST v2:** pages at `/wiki/api/v2/pages`, read scope `read:page:confluence`. **v2 has no search endpoint.** Search uses v1 CQL: `GET /wiki/rest/api/content/search?cql=...`, classic scope `search:confluence`. Task 2 uses v2 pages only: CQL is not used and `search:confluence` is not requested. (https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/ , https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-content)

**Separate install and authorisation per product (verified 10 Dec 2026).** An app installed for Jira does not get Confluence data, and an app installed for Confluence does not get Jira data. Each product install has its own scope grant, shown to its own admin. Task 2 needs both: `forge install --product Jira` and `forge install --product Confluence` on the same site. Whether a Confluence page trigger fires at all for a Jira-only install is **not verified**. Assume it does not, and test it. See TASK_2_APPROVED_SPEC.md Section 5.
- **Bitbucket Cloud:** only a subset of endpoints is available to Forge apps; each endpoint must be checked. Relevant scopes include `read:pullrequest:bitbucket` and `read:repository:bitbucket`; scopes never imply other scopes. No Bitbucket Forge trigger event was verified. **MVP decision: design only.** (https://developer.atlassian.com/platform/forge/apis-reference/fetch-api-product.requestbitbucket/)

## 3. Rovo feasibility

- Agent module key is **`rovo:agent`** with a required `prompt` (inline or resource). There is no documented `modelBehavior` key — do not use it. (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent)
- Action module key is **`action`**, not `rovo:action`. An action names a Forge function, an `actionVerb`, a description, and typed inputs. The function gets `payload` and `context` (including user account ID) and returns text or JSON. (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action)
- `rovo:agent` and `action` pages are not labelled Preview. No BYO-LLM or model-choice property is documented for `rovo:agent`; the model provider is not stated. Do not claim either.
- Documented limits: action data up to 5 MB; automation-triggered agents will not invoke actions with verbs CREATE, UPDATE, DELETE, or TRIGGER.
- **Authorisation warning (official):** model-extracted inputs can be wrong; never use them for authorisation checks. Actions re-validate against trusted context.
- Cross-product: an app installed in one product does not gain the other products' data automatically. Configure the app for each product it needs.

## 4. MCP feasibility

Two different things must not be confused:

1. **Atlassian Rovo MCP Server** — Atlassian-hosted, `https://mcp.atlassian.com/v2/mcp` (`?tools=all` for the full catalog). It exposes Atlassian's own Jira/Confluence tools. Auth: OAuth 2.1 (recommended) or admin-enabled API tokens. It is not a registry for arbitrary third-party tools. (https://developer.atlassian.com/cloud/rovo-mcp/guides/getting-started/)
2. **Forge `rovo:mcp` module** — exposes *your Forge actions* as MCP tools. Max 1 module, max 50 tools. Tools work in Rovo Studio custom agents; for external MCP clients the endpoint is `https://mcp.atlassian.com/forge/<appId>`, external exposure is disabled by default, a site/org admin must enable it, and the connecting user goes through OAuth 2.1 consent. **Status: Preview.** No separate MCP server needs hosting. (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)

**Decision:** implement `rovo:mcp` over the read-only actions if time remains after the panel works. Present it honestly as Preview. Do not build a standalone MCP server for the hackathon. (The "Forge MCP Server" for developer documentation is a different product and is not used.)

## 5. Forge LLMs API (optional AI layer)

- GA for all developers since 29 Jul 2026. SDK `@forge/llm`; methods `list()`, `chat()`, `stream()`; enabling it needs the `llm` module in the manifest, which is a major-version change requiring admin re-approval on upgrade. (https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/ , https://developer.atlassian.com/blog/development/forge-llms-api-is-now-ga-heres-how-you-can-build-ai-native-apps-on-atlassian)
- Limits per installation: 100 requests/minute, 500,000 tokens/minute, 5-minute inference ceiling with async events at matching timeout. Model tiers: Haiku (200K in / 64K out), Sonnet and Opus (1M in / 128K out).
- Pricing is in credits. **Codegeist 2026 does not provide Forge LLM credits** (official rules). The MVP must therefore work fully without LLM calls, and demo LLM use must be budgeted by us or disabled for judges.

## 6. Teamwork Graph feasibility

**Verdict: conditional/blocked for the MVP.** Official pages conflict: the API reference says EAP with an interest form and test-organisation-only use; the calling guide says Preview but still requires contacting Atlassian with the app ID when the app is "not allowlisted". Facts that agree:

- Forge apps only; only apps installed in Jira or Confluence.
- Calls run as the current user (`requestTeamworkGraph`); object scopes such as `read:graph:issue:jira`; installing requires an organisation administrator.
- Data: users, teams, work items, Confluence content, goals/projects. A complete org-chart/reporting hierarchy was not verified.

Sources: https://developer.atlassian.com/platform/teamwork-graph/api-reference/overview/ , https://developer.atlassian.com/platform/teamwork-graph/call-the-teamwork-graph-api/ , https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations

**Decision:** build a `TeamworkGraphAdapter` interface with a Jira/Confluence-API fallback implementation. Enable the real adapter only after a successful call on the demo tenant. Never make the demo depend on it. Codegeist lists Teamwork Graph as a bonus category, not a requirement.

## 7. Codegeist 2026 constraints (official rules)

- Window: 27 Oct 2026 09:00 PT – **22 Dec 2026 12:00 PT**. Judging 5 Jan – 3 Feb 2027.
- Forge is required; AI/Rovo are not. App must integrate at least one of Jira, Confluence, Jira Service Management, Bitbucket, Teamwork Graph, or Rovo.
- Bonuses: Best Agents/Rovo, Atlassian MCP, Teamwork Graph, Marketplace-published app.
- Submission: working app via installation link, public YouTube demo under 5 minutes, description, category/bonus selection.
- Judging: pass/fail screen, then five criteria at 20% each — technological implementation, design, potential impact, innovation, presentation.
- Source: https://codegeist2026.devpost.com/rules

Timeline consequence: from 10 Dec 2026 there are **12 days** to submission. The roadmap is built to that date.

## 8. Blockers and alternatives

| Risk | Impact | Alternative in plan |
|---|---|---|
| Teamwork Graph not allowlisted | No org graph data | Fallback adapter from Jira/Confluence APIs; bonus only |
| `rovo:mcp` Preview changes | MCP demo breaks | Panel + Rovo agent still demonstrate the same actions; MCP is a bonus layer |
| No Forge LLM credits for Codegeist | AI summaries fail for judges | Deterministic core is the product; AI layer degrades to rule-based text |
| Trigger delay up to 3 min | Demo edit not seen instantly | Demo script waits; scheduled sweep reconciles; UI shows "last checked" |
| Confluence search only on v1 CQL | Version mix in code | Small Confluence client isolates v1 search from v2 pages |
| Bitbucket endpoint subset, no verified trigger | No code-change context | Excluded from MVP; documented as Phase 1 |
| `llm` module forces admin re-approval on upgrade | Judges on old version stuck | Enable `llm` module from the first submitted version, or not at all |
| Forge SQL status unclear; Object Store Preview | Storage uncertainty | Use Custom Entity Store + KVS only (documented, stable) |

## 9. Not verified — must not be claimed

- Bitbucket Forge trigger events; per-endpoint Bitbucket scope mapping beyond the two scopes above.
- Teamwork Graph rate limits; org-chart completeness; Preview vs EAP final status.
- `rovo:agent` model provider, model choice, or BYO-LLM.
- Total KVS/Custom Entity capacity per installation (only per-operation limits are documented).
- GA status of the hosted Rovo MCP Server (`/v2/mcp`); only Forge `rovo:mcp` has an explicit Preview label.
