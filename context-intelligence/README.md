# Context Intelligence (Forge app)

Proactive contextual intelligence layer for Atlassian software teams.
Phase 0 documents (in the parent folder) are the architectural source of truth:

- `../PRODUCT_SPECIFICATION.md`
- `../TECHNICAL_ARCHITECTURE.md`
- `../ATLASSIAN_FEASIBILITY.md`
- `../DATA_MODEL.md`
- `../IMPLEMENTATION_ROADMAP.md`

## Current scope (Task 2, step 2.6)

- Forge TypeScript backend. Resolvers: `getHealth`, `getIssueContext`,
  `getImpactReport`.
- React Custom UI (Vite): issue panel entry `panel.html`, global page entry
  `global.html`.
- Modules: `jira:issuePanel`, `jira:globalPage`, `function` (3), `trigger` (2).
- Triggers: `avi:jira:{created,updated,deleted}:issue` and
  `avi:confluence:{created,updated}:page`.
- Scopes: `read:jira-work`, `read:confluence-content.summary`,
  `read:page:confluence`, `storage:app`. No write scope, no search scope.
- Read-only. The app never writes to Jira or Confluence.
- The panel shows an assessment, a gap list with evidence, and the previous
  check time. A source the user cannot read leaves no trace in the response.

Read-only storage: identifiers, hashes, versions, timestamps and excerpts up to
500 characters. Signals expire after 30 days, impact reports after 90, audit rows
after 180 (the expiry sweep is step 2.7; TTL support exists in the store API but
is not applied yet).

Not yet: the hourly sweep and retention job (2.7), the global impact list (2.8),
AI, Rovo, MCP, Teamwork Graph.

### Known limitation: Confluence page deletion

The trigger `avi:confluence:deleted:page` needs `write:confluence-content`, which
is outside the read-only scope set. It is intentionally absent.

1. A page deletion does not produce a deletion-event impact report.
2. The stored page row is not marked deleted at once.
3. A later user-authorized page read that returns 404 can produce a broken-link
   finding.
4. An inaccessible page never reveals its identifier, title, URL or derived gap.
5. No scheduled `asApp` read exists to compensate.
6. This is a deliberate MVP limitation, not real-time deletion propagation.

A deleted Jira issue still uses `avi:jira:deleted:issue`: its gaps resolve, its
rows and audit history stay, and the row is marked deleted.

See `../TASK_2_FORGE_LINT_INVESTIGATION.md` and
`../TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md`.

## Two installs are required

Forge storage is scoped per installation, so a Jira install and a Confluence
install do not share rows. Install in both products on the same site. See
`../TASK_2_CROSS_PRODUCT_STORAGE_DECISION.md`.

## Verification status

Local: 136 tests pass, typecheck and both builds pass. Live: **not verified**.
`forge lint` and every deploy, install, trigger and permission check are blocked
until a logged-in CLI is available. Do not read the local results as live
behaviour. See `../TASK_2_STEP_2_6_REPORT.md`.

## Prerequisites

- Node.js `^24.22.1` for Forge CLI 16.x (the CLI rejects older 24.x builds).
- Forge CLI: `npm install -g @forge/cli@16.1.0`
- An Atlassian account with API token: run `forge login`.
- A Jira Cloud site where you are a site admin (to install and grant scopes).

## Register the app (one time)

`manifest.yml` contains a placeholder `app.id`. The real ID is assigned when the app
is registered under your Atlassian account. Run:

```bash
forge create context-intelligence   # in a scratch folder, then copy the assigned id
```

or register on first deploy from this folder after login. Then replace the placeholder in
`manifest.yml`:

```yaml
app:
  id: "ari:cloud:ecosystem::app/<assigned-uuid>"
```

## Build, lint, deploy, install

```bash
# from this folder (context-intelligence/)
npm install
npm test
npm run typecheck

cd static/main-custom-ui
npm install
npm run build        # produces build/panel.html + build/global.html
cd ../..

forge lint --non-interactive
forge deploy
# Task 2 needs both products. Each install has its own scope grant.
forge install --site <your-site>.atlassian.net --product Jira
forge install --site <your-site>.atlassian.net --product Confluence
```

## Verify locally

```bash
cd context-intelligence
npm test            # 136 tests
npm run typecheck
npm run build:backend
npm --prefix static/main-custom-ui run build
```

## Verify live (not done yet)

1. `forge lint --non-interactive`, then `forge deploy`, then both installs.
2. Open an issue you can edit. Expect an assessment and at least one gap with a
   working evidence link, or an honest "not checked" state.
3. Edit the linked page, then reopen the issue. Expect the gap to reflect it.
4. As a user without page access, expect no page title, id, url or excerpt.

## Scripts

| Script | Purpose |
|---|---|
| `npm test` | Backend contract tests (no Forge runtime needed) |
| `npm run typecheck` | Strict TypeScript check, backend + frontend |
| `npm run build:backend` | Compile backend to `dist/` |
| `npm run lint:forge` | `forge lint` |
