# Task 1 Report — Forge Foundation

Date: 10 Dec 2026. Scope: scaffold only. No ingestion, graph, gap analysis,
propagation, AI, Rovo, MCP, or Teamwork Graph code was written.

The five Phase 0 documents remain unchanged in the parent folder and stay the
source of truth:

- `PRODUCT_SPECIFICATION.md`
- `TECHNICAL_ARCHITECTURE.md`
- `ATLASSIAN_FEASIBILITY.md`
- `DATA_MODEL.md`
- `IMPLEMENTATION_ROADMAP.md`

All Task 1 code lives in `context-intelligence/`.

## 1. Files created

Backend (Forge Functions, TypeScript strict):

- `context-intelligence/manifest.yml` — app definition (see Section 2).
- `context-intelligence/package.json` — deps: `@forge/api` 8.6.0, `@forge/resolver` 2.0.2.
  Dev: `typescript` 5.9.3, `@types/node` 24.10.0. No other runtime dependencies.
- `context-intelligence/tsconfig.json` — `strict: true`, `noUncheckedIndexedAccess: true`.
- `context-intelligence/src/index.ts` — entry point, exports `handler`.
- `context-intelligence/src/resolvers/health.ts` — thin Forge adapter. One resolver
  function, `getHealth`. Reads the issue as the current user (`api.asUser()` +
  `route` template). Never falls back to `asApp()` for issue content.
- `context-intelligence/src/shared/status.ts` — deterministic status contract.
  No Forge, React, or LLM dependency. Sanitises issue key, surface, and identity
  mode. Builds the health response. Same inputs always give the same output.

Frontend (Custom UI: Vite + React 19 + TypeScript strict):

- `context-intelligence/static/main-custom-ui/package.json` — deps: `@forge/bridge`
  7.5.0, `react` 19.2.3, `react-dom` 19.2.3. Dev: `vite` 7.3.1, `@vitejs/plugin-react`
  5.1.2, `typescript` 5.9.3.
- `context-intelligence/static/main-custom-ui/tsconfig.json`
- `context-intelligence/static/main-custom-ui/vite.config.ts` — two entries
  (`panel`, `global`), output to `build/`.
- `context-intelligence/static/main-custom-ui/panel.html` — issue panel entry.
- `context-intelligence/static/main-custom-ui/global.html` — global page entry.
- `context-intelligence/static/main-custom-ui/src/panel/index.tsx` + `App.tsx`
- `context-intelligence/static/main-custom-ui/src/global/index.tsx` + `App.tsx`
- `context-intelligence/static/main-custom-ui/src/shared/health.ts` — typed
  contract copy and a validating parser for the resolver response.
- `context-intelligence/static/main-custom-ui/src/shared/HealthCard.tsx` — the
  health card UI. States: loading, operational (shows every evidence field the
  backend returned), error (shows "Not operational" and makes no claim).
- `context-intelligence/static/main-custom-ui/src/vite-env.d.ts`

Tests and docs:

- `context-intelligence/test/status.test.ts` — 7 validation tests (see Section 4).
- `context-intelligence/README.md` — build, login, register, deploy, install, verify.
- `context-intelligence/.gitignore` — `node_modules/`, `dist/`, frontend `build/`.

Generated locally (not source, git-ignored): `context-intelligence/dist/`,
`context-intelligence/static/main-custom-ui/build/`, both `node_modules/`,
`package-lock.json` files.

Files modified: none. The five Phase 0 documents were not touched.
No existing project files existed before this task.

## 2. Forge modules and scopes

Manifest (`context-intelligence/manifest.yml`), verified against official docs:

| Item | Value | Notes |
|---|---|---|
| `app.id` | `ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001` | **Placeholder.** Must be replaced with the assigned ID before deploy (Section 6). |
| `app.runtime` | `nodejs24.x`, 256 MB, `arm64` | Matches current Forge template runtime. |
| `jira:issuePanel` | key `ci-issue-panel`, resource `main-custom-ui/panel`, resolver `resolver`, `viewportSize: medium`, title "Context Intelligence", official Atlassian icon URL | New issue view only (platform rule). |
| `jira:globalPage` | key `ci-global-page`, resource `main-custom-ui/global`, resolver `resolver`, `layout: native`, title "Context Intelligence" | Exactly one global page, per platform rule. |
| `function` | key `resolver`, handler `index.handler` | One function module serves both surfaces. |
| `resources` | key `main-custom-ui`, path `static/main-custom-ui/build`, entries `panel: panel.html`, `global: global.html` | Both HTML entries come from one Vite build. |

Scopes requested (minimum for Task 1):

- `read:jira-work` — one read only: the resolver confirms, as the current user,
  whether the panel issue is readable.

Explicitly NOT requested: any Confluence scope, any write scope, egress, storage
scope, triggers. Task 1 makes no cross-product call and assumes no cross-product
permission. A later task must add scopes deliberately, with a reason per scope.

## 3. Commands executed

Environment found on this machine: Node `v24.16.0` (Forge CLI 16.1.0 rejects it:
needs `^22.23.4 || ^24.22.1 || >=26.12.1`). Forge CLI was not installed.

Commands run (selection, in order):

```bash
node --version; npm --version; forge --version      # forge: not found; node v24.16.0
npm view @forge/cli version                          # 16.1.0
npm install --prefix /tmp/forge-cli-tool @forge/cli@16.1.0
# downloaded official Node v24.22.1 to /tmp/node24 (temp only, nothing installed system-wide)
export PATH="/tmp/node24/node-v24.22.1-win-x64:$PATH"
forge --version                                      # 16.1.0
forge whoami                                         # blocked: analytics prompt needs a TTY

# backend
cd context-intelligence && npm install
npm test                                             # 7 pass
npm run typecheck                                    # pass after route fix (Section 5)
npm run build:backend                                # pass

# frontend
cd static/main-custom-ui && npm install && npm run build   # pass, 4 files in build/

# forge lint (two attempts; blocked before validation, Section 4)
forge settings set usage-analytics false            # pass
forge lint --non-interactive                         # Error: Not logged in.
```

No `forge create`, `forge deploy`, `forge install`, or `forge tunnel` was run.
Each needs an Atlassian login that this session does not have, and the final
step also needs a human site admin. Nothing was faked: no placeholder login,
no invented app ID presented as real.

## 4. Lint, build, and test results

| Check | Command | Result |
|---|---|---|
| Backend unit tests | `npm test` | **Pass — 7 of 7.** Covers: operational response shape, panel issue key handling, invalid key rejection, key normalisation, safe defaults for unknown surface/identity, determinism for identical inputs, timestamp fallback. |
| Type check | `npm run typecheck` | **Pass (exit 0).** Backend and frontend, strict mode. |
| Backend build | `npm run build:backend` | **Pass.** Emits `dist/index.js`, `dist/resolvers/health.js`, `dist/shared/status.js`. |
| Frontend build | `npm run build` (in `static/main-custom-ui`) | **Pass.** `build/panel.html`, `build/global.html`, entry JS per surface, shared `HealthCard` chunk (267,580 bytes), React chunk (30,045 bytes). Both HTML files reference the `getHealth` calling code. |
| `forge lint` | `forge lint --non-interactive` | **Blocked — not run.** Error: `Not logged in. Run forge login, or set FORGE_EMAIL and FORGE_API_TOKEN.` Lint needs a logged-in account in CLI 16.x, even for local validation. No lint result, pass or fail, is claimed. |

## 5. Errors hit and fixed during Task 1

1. **Forge CLI not installed.** Fixed by installing `@forge/cli@16.1.0` into a temp
   folder (`/tmp/forge-cli-tool`). Nothing was installed globally.
2. **Node version too old for CLI 16.x.** Local Node was `v24.16.0`; CLI needs
   `^24.22.1`. Fixed by downloading official Node `v24.22.1` into `/tmp/node24`
   and putting it first on `PATH` for these commands only. The system Node was
   not changed. **Action for the human:** install Node `^24.22.1` (or newer) and
   run `npm install -g @forge/cli@16.1.0` before login.
3. **Type error in the resolver.** `@forge/api` 8.6 types require a `Route`, not
   a plain string. Fixed with the documented pattern
   `import api, { route } from "@forge/api"` and ``route`/rest/api/3/issue/${issueKey}` ``.
   The `route` template also URL-encodes the interpolated key. Type check then passed.
4. **`forge lint` needs the analytics setting first.** Fixed with
   `forge settings set usage-analytics false`. Lint then stopped at the login error above.

## 6. Deployment and installation status

**Not deployed. Not installed. No live evidence exists yet.** This is stated
plainly because Task 1 asked for build and deployment results:

- `forge create` was not run: it registers the app under an Atlassian account and
  the CLI cannot prompt in this non-interactive session. The scaffold was written
  by hand to the verified manifest shape instead (issue panel + global page +
  resources with named entries + resolver function).
- `app.id` in `manifest.yml` is a placeholder UUID. A real deploy will fail or
  register wrongly until the assigned ID replaces it.
- `forge deploy`, `forge install`, and `forge tunnel` all need `forge login`
  (email + Atlassian API token) and, for install, a site admin on the target site.

### Installation instructions (for the human, after login)

Prereqs: Node `^24.22.1`, Forge CLI 16.x, `forge login` done, Jira Cloud site
where you are a site admin.

```bash
cd context-intelligence

# 1. Register the app and copy the assigned id (one time).
#    Option A: run `forge create context-intelligence` in a scratch folder,
#    read the ARI id it assigns, delete the scratch folder.
#    Option B: follow the first `forge deploy` prompt flow under your login.
#    Then set in manifest.yml:
#      app.id: "ari:cloud:ecosystem::app/<assigned-uuid>"

# 2. Build everything.
npm install && npm test && npm run typecheck && npm run build:backend
cd static/main-custom-ui && npm install && npm run build && cd ../..

# 3. Validate, deploy, install. Grant the read:jira-work scope when prompted.
forge lint --non-interactive
forge deploy
forge install --site <your-site>.atlassian.net
```

## 7. Evidence that the panel and global page work

Honest status: **local build evidence only. No Atlassian-site evidence yet.**

What was verified locally:

- Frontend build produced both entries: `build/panel.html` and `build/global.html`.
- Each HTML file loads its entry script and the shared `HealthCard` chunk.
- The shared chunk contains the `getHealth` bridge call, so both surfaces call
  the same resolver function the manifest declares.
- Backend contract tests (7/7) prove the resolver response shape for both
  surfaces, including the tri-state `jiraReadable` field (true / false / null).
- `dist/resolvers/health.js` exports `handler`, matching `handler: index.handler`.

What is NOT yet verified (needs a logged-in deploy + install):

- The panel button appearing on a real Jira issue (new issue view).
- The global page appearing under Apps in Jira navigation.
- The live `invoke("getHealth")` round trip inside Jira.
- The `asUser()` issue read returning 200 for a permitted user.

To produce live evidence after install: open one Jira issue, click the panel,
screenshot the card (expect `surface: issuePanel`, `jiraReadable: Yes` for an
issue you can read). Open the app page under Apps, screenshot the card (expect
`surface: globalPage`, issue readable = "Not checked on this surface").
Attach both screenshots to this report's follow-up.

## 8. Errors, limitations, and unresolved issues

1. **No login in this session.** `forge lint`, `forge create`, `forge deploy`,
   `forge install`, and `forge tunnel` are all blocked until a human runs
   `forge login` with an Atlassian API token. This is the single blocker for
   live evidence.
2. **Placeholder `app.id`.** Must be replaced with the assigned ARI id at
   registration. Deploy must not be attempted with the placeholder.
3. **System Node is too old for Forge CLI 16.x** (`v24.16.0` vs required
   `^24.22.1`). Temp Node 24.22.1 was used for verification only. Install a
   current Node before login.
4. **Forge CLI was installed only in a temp folder.** Repeat
   `npm install -g @forge/cli@16.1.0` on the human's setup, or run the CLI from
   `/tmp/forge-cli-tool` on this machine while it exists. `/tmp` may be cleared.
5. **`forge create` presets do not offer Custom UI for issuePanel+globalPage
   together** (checked in CLI 16.1.0 source: the `jira-global-page-issue-panel`
   preset uses UI Kit). The hand-written manifest follows the official
   module-command Custom UI shape instead. If `forge lint` disagrees after login,
   adjust the manifest to the linter's message and record the change here.
6. **Panel visibility rule.** Only users who can edit an issue see the panel
   button, and the panel works in the new issue view only. Test accounts must
   have edit permission on the test issue.
7. **No Confluence scope yet, by design.** Adding one later is a deliberate
   scope decision, not an assumption. Cross-product access is never automatic.
8. **npm audit warnings** were reported during installs (moderate severity in
   dev tooling chains). No `npm audit fix --force` was run, to avoid silent
   dependency changes. Review before any public release.
9. **Not a git repository.** The workspace is not under git, so no commit was
   made. Initialise git before Task 2 if you want history.

## 9. How Task 1 respects the Phase 0 constraints

1. **Deterministic core, no LLM.** `src/shared/status.ts` computes the response
   from fixed inputs. A test proves identical inputs give identical output.
   No `@forge/llm` dependency exists in this scaffold.
2. **Permission-aware access.** The only product read runs `asUser()`. Failure
   reads as "not readable as this user", never as an app-level success.
3. **Evidence-based readiness.** Task 1 claims no readiness score. The card shows
   only fields the backend returned, and the error state explicitly makes no claim.
   Gap findings with evidence IDs arrive in the propagation phase.
4. **Propagation-ready shape.** The resolver takes surface + issue context now,
   so Task 2 can add signals and propagation behind the same thin adapter.
5. **No unnecessary dependencies.** Backend runtime deps: `@forge/api`,
   `@forge/resolver`. Frontend: React, `@forge/bridge`, Vite tooling.
6. **No assumed cross-product permission.** One Jira read scope. Zero Confluence calls.

## 10. Stopping point

Task 1 stops here, as instructed. Task 2 does not start without human approval.

Recommended immediate human steps, in order:

1. Install Node `^24.22.1` and Forge CLI 16.1.0. Run `forge login`.
2. Register the app, replace `app.id` in `manifest.yml`.
3. Run `forge lint`, `forge deploy`, `forge install` (Section 6).
4. Capture the two screenshots from Section 7 and confirm live evidence.
5. Approve Task 2 (ingestion + graph + propagation) or request changes.
