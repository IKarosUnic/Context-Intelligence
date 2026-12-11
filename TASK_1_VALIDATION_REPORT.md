# Task 1 Validation Report — Forge Foundation

Date: 10 Dec 2026. Method: every check was re-run in this session against the
existing `context-intelligence/` project. Nothing here is copied from
`TASK_1_REPORT.md` without a fresh run.

Scope: validation only. No Task 2 code was written.

**Result in one line:** all local checks pass (tests 7/7, typecheck, backend
build, frontend build, manifest structure). `forge lint`, `deploy` and `install`
were **not** run: this session has no Atlassian login. Live evidence is still
missing. Section 9 has the exact commands for the developer.

## 1. Environment observed

| Item | Value |
|---|---|
| OS / shell | Windows, Git Bash |
| System Node | `v24.16.0` — **too old** for Forge CLI 16.1.0 |
| npm | `11.13.0` |
| `forge` on PATH | **not installed** |
| Temp Node used for checks | `v24.22.1` in `/tmp/node24/...` |
| Temp Forge CLI used for checks | `@forge/cli@16.1.0` in `/tmp/forge-cli-tool` |
| `FORGE_EMAIL` / `FORGE_API_TOKEN` | not set |
| `forge whoami` / `forge lint` | blocked: "Not logged in" |

Forge CLI 16.1.0 accepts only `^22.23.4 || ^24.22.1 || >=26.12.1`. Node 24.16.0
falls between 24.22.1 and 26, so the CLI refuses to start on it. The temp Node
24.22.1 fixes this for validation only. The system Node is unchanged.

## 2. Check results

| # | Check | Command | Result |
|---|---|---|---|
| 1 | Node / CLI compatibility | `node --version`, `forge --version` | **Partly pass.** CLI 16.1.0 runs on Node 24.22.1. System Node 24.16.0 is incompatible. |
| 2 | `manifest.yml` validity | YAML parse + structural validator (Section 4) | **Pass** for syntax and internal references. Official Forge schema is **not** checked, because `forge lint` needs a login. |
| 3 | Forge module configuration | same validator | **Pass.** 2 UI modules, 1 function, 1 resource with 2 named entries. No duplicate keys, no dangling references. |
| 4 | Minimum permissions | `manifest.yml` review | **Pass.** `read:jira-work` only. No storage, Confluence, write or egress scope. |
| 5 | Backend + frontend builds | `npm run build:backend`, `npm run build` | **Pass.** 3 backend JS files; 2 HTML entries + 4 assets. |
| 6 | Existing tests | `npm test` | **Pass 7/7**, 0 fail, 118 ms. |
| 7 | Typecheck (strict) | `npm run typecheck` | **Pass**, exit 0, backend and frontend. |
| 8 | `forge lint` | `forge lint --non-interactive` | **Blocked, not run.** No lint verdict is claimed. |
| 9 | Register / deploy / install | — | **Not done.** No login and placeholder `app.id`. |

## 3. Node and Forge CLI compatibility (check 1)

Observed:

```
node --version                                  # v24.16.0
forge --version                                 # not found on PATH
node /tmp/.../cli.js --version                  # 16.1.0 (with Node v24.22.1 first on PATH)
```

Defect found and fixed: both `package.json` files declared `"engines": {"node":
">=22.0.0"}`. That range allows Node 24.16.0, which the Forge CLI rejects, so a
developer who trusts `engines` hits a confusing failure. Both now declare the
CLI range:

```json
"engines": { "node": "^22.23.4 || ^24.22.1 || >=26.12.1" }
```

No dependency changed. `npm test`, typecheck and both builds still pass after
this edit.

Note: Forge CLI 16.1.0 also warns when `package.json` has no `"type"` field.
The test run prints a `MODULE_TYPELESS_PACKAGE_JSON` warning. It is harmless
(Node detects ESM) but noisy. Fixing it would change how `dist/` loads, so it is
left for the developer to decide. See Section 10, item D6.

## 4. Manifest validity (checks 2 and 3)

`manifest.yml` parses as YAML. A local validator checked structure, not the
official schema. Validator output:

```
modules: jira:issuePanel, jira:globalPage, function
module keys: ci-issue-panel, ci-global-page
functions: resolver
scopes: read:jira-work
MANIFEST_STRUCTURE=PASS
```

What the validator confirmed:

- `app.id` is a well-formed ecosystem ARI (it is still the **placeholder** UUID).
- `app.runtime.name` matches `nodejs<major>.x`; `memoryMB` is an integer;
  `architecture` is `arm64`.
- Every UI module names a declared resolver function (`resolver`) and a declared
  resource entry:
  - `ci-issue-panel` → `main-custom-ui/panel` → `resources[main-custom-ui].entry.panel = panel.html`
  - `ci-global-page` → `main-custom-ui/global` → `resources[main-custom-ui].entry.global = global.html`
- Resource path `static/main-custom-ui/build` is relative, has no `..`, and both
  files exist after the frontend build.
- Module keys are unique (`ci-issue-panel`, `ci-global-page`). Exactly one
  `jira:globalPage`, which matches the platform limit.
- Scope list contains only `read:jira-work`.

What the validator did **not** check (only `forge lint` does): the official
module schema, allowed module properties per type, scope-per-module rules, the
icon URL, and the app ID's existence.

Known platform limits that already apply: an issue panel shows only in the new
issue view and only for users who can edit the issue. A global page is limited
to one per app.

## 5. Module configuration and permissions (checks 3 and 4)

| Surface | Module | Resource entry | Resolver | Scope needed |
|---|---|---|---|---|
| Issue panel | `jira:issuePanel` (`ci-issue-panel`) | `panel.html` | `resolver` → `handler: index.handler` | `read:jira-work` |
| Global page | `jira:globalPage` (`ci-global-page`) | `global.html` | `resolver` → `handler: index.handler` | `read:jira-work` |

One handler serves both surfaces. The resolver reads the issue with
`api.asUser()`. There is no `asApp()` fallback in the code, so a failed user read
is reported as "not readable", never as an app-level success.

Permissions are at the minimum for Task 1:

- `read:jira-work` — one read: `GET /rest/api/3/issue/{key}` as the current user.
- No `storage:app`: Task 1 stores nothing.
- No Confluence scope: Task 1 makes no Confluence call.
- No write scope: the app changes nothing in Jira or Confluence.
- No egress: no external endpoint is contacted.

This is deliberate. Task 2 needs extra scopes, and each one needs a stated
reason. See `TASK_2_IMPLEMENTATION_SPEC.md` Section 3.

## 6. Builds and tests (checks 5 and 6)

Backend:

```
npm run build:backend   # exit 0
dist/index.js
dist/resolvers/health.js
dist/shared/status.js
```

Frontend (`static/main-custom-ui`):

```
vite v7.3.1 building client environment for production...
✓ 253 modules transformed.
build/panel.html                       0.43 kB
build/global.html                      0.43 kB
build/assets/panel-KFuhCUqB.js         0.31 kB
build/assets/global-nxCMM2YI.js        0.31 kB
build/assets/index-CtfF5CnW.js        30.05 kB
build/assets/HealthCard-DFDNUVeO.js  267.58 kB
✓ built in 923ms
```

Tests:

```
✔ health response is operational with exact evidence fields
✔ panel response keeps a valid issue key and readability
✔ invalid issue keys are rejected, never passed through
✔ valid issue keys are normalised to upper case
✔ unknown inputs fall back to safe defaults
✔ response stays deterministic for identical inputs (no LLM)
✔ empty timestamp falls back to a generated ISO timestamp
ℹ tests 7   ℹ pass 7   ℹ fail 0   ℹ duration_ms 160
```

Strict typecheck: `tsc -p tsconfig.json --noEmit && tsc -p static/main-custom-ui/tsconfig.json --noEmit` → exit 0.

These tests cover the deterministic status contract. They do not exercise the
Forge runtime, the Jira API, or the browser.

## 7. Forge lint (check 8)

Command and exact result:

```
forge lint --non-interactive
Error: Not logged in. Run forge login, or set the FORGE_EMAIL and FORGE_API_TOKEN
environment variables before trying again.
```

No lint result exists. The manifest is structurally consistent, but the official
Forge schema check has not run. Do not treat Section 4 as a lint pass.

## 8. App registration, deployment and installation (check 9)

**Not registered. Not deployed. Not installed. No live Jira evidence.**

Reasons, in order:

1. No Atlassian login in this session. `FORGE_EMAIL` and `FORGE_API_TOKEN` are
   not set, and `forge login` needs an interactive terminal.
2. `app.id` in `manifest.yml` is
   `ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001`, a
   placeholder. A real ID is assigned at registration under the developer's
   account.
3. `forge install` needs a site admin on a Jira Cloud site with the app's scopes
   granted.

Consequence: the panel button, the global page, the live `invoke("getHealth")`
round trip and the real `asUser()` issue read are all **unverified**. The only
claim I can make is: the build artefacts and contract tests are correct.

## 9. Exact commands for the developer

Run these in Git Bash. Replace the site name and use your own Atlassian account.

```bash
# 1. Toolchain (once). Node must satisfy ^22.23.4 || ^24.22.1 || >=26.12.1.
node --version
npm install -g @forge/cli@16.1.0
forge --version

# 2. Log in. Needs an API token from https://id.atlassian.com/manage-profile/security/api-tokens
forge login

# 3. Register the app and get the real ARI id.
#    Run in a scratch folder, copy the id, delete the folder.
forge create ci-registration --template jira-issue-panel
#    Then set in context-intelligence/manifest.yml:
#      app:
#        id: "ari:cloud:ecosystem::app/<assigned-uuid>"

# 4. Build and test.
cd context-intelligence
npm ci || npm install
npm test
npm run typecheck
npm run build:backend
npm --prefix static/main-custom-ui ci || npm --prefix static/main-custom-ui install
npm --prefix static/main-custom-ui run build

# 5. Lint, deploy, install.
forge lint --non-interactive
forge deploy --environment development
forge install --site <your-site>.atlassian.net --product Jira
#    Grant read:jira-work when prompted.

# 6. Verify (Section 11).
```

If `forge lint` reports a manifest error, fix the manifest to the linter's
message and add the change to this report. Do not edit the linter config.

## 10. Open items

| ID | Item | Severity | Status |
|---|---|---|---|
| D1 | `engines` allowed a Node version the CLI rejects | Medium | **Fixed** (Section 3) |
| D2 | Placeholder `app.id` | Blocker for deploy | Open, needs registration |
| D3 | No login, so no lint / deploy / install | Blocker for live evidence | Open, Section 9 |
| D4 | `MODULE_TYPELESS_PACKAGE_JSON` warning in tests | Low | Open, developer decision |
| D5 | `npm audit` reports moderate warnings in dev tooling | Low | Open, review before release |
| D6 | Workspace is not a git repository | Low | Open, `git init` before Task 2 |
| D7 | Temp toolchain in `/tmp` may be cleared | Low | Install globally (Section 9) |
| D8 | Panel visible only to users with edit permission; new issue view only | Informational | Platform rule |

## 11. How to close the live gate

After Section 9, produce this evidence:

1. **Issue panel.** Open a Jira issue you can edit, in the new issue view. Open
   the Context Intelligence panel. Expect status "Operational", surface
   `issuePanel`, `read:jira-work` read as your user, issue readable = Yes.
   Screenshot it.
2. **Negative check.** Repeat with an issue you cannot read (another project).
   Expect issue readable = No, and no issue content. Screenshot it.
3. **Global page.** Open Apps → Context Intelligence. Expect surface
   `globalPage`, issue = —, readable = "Not checked on this surface". Screenshot it.
4. **Uninstall/reinstall.** Uninstall, reinstall, confirm the panel still loads.

Attach the three screenshots and the `forge lint` output to this report.

## 12. Gate decision

| Gate | Status |
|---|---|
| Code quality (strict types, tests, builds) | **PASS** |
| Manifest internal consistency | **PASS** |
| Official Forge schema (`forge lint`) | **NOT RUN** |
| App registered / deployed / installed | **NOT DONE** |
| Live panel + global page evidence | **NOT DONE** |

The Task 1 code gate is passed. The install gate is open and needs one
logged-in human. Task 2 preparation (the other three documents) does not depend
on the install gate, but Task 2 **testing** does: ingestion, triggers and
permission behaviour can only be proven on a real site.
