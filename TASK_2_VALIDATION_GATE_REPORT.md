# Task 2 Validation Gate Report

Date: 10 Dec 2026. Scope: Gate A (reproducible tests) and Gate B (live
Atlassian validation) before Task 2.7.

No application behavior, scope, trigger, webhook, relay or `asApp` fallback was
added. Task 2.7 and Task 3 were not started. `app.id` was not changed.

## 1. Gate A — reproducible tests

**Status: PASS.** `npm test` now runs the full suite: 135 tests, 135 pass, 0 fail,
exit 0.

> **Clarification, 10 Dec 2026:** the 135 count below is the Gate A result at
> that time. The approved Confluence delete-event removal later made the suite
> 136 tests. See `TASK_2_EVENT_REMOVAL_IMPLEMENTATION_REPORT.md` and
> `TASK_2_DOCUMENTATION_CORRECTION_REPORT.md`.

The failure was diagnosed first. The test-only correction was then applied with
explicit approval on 10 Dec 2026 at 12:07.

### 1.1 Environment inspected

| Item | Value |
|---|---|
| Node.js | `v24.22.3` |
| Forge CLI | `16.1.0` |
| Package type | no `"type"` field in `context-intelligence/package.json` |
| TypeScript | 5.9.3, `module: "CommonJS"`, `moduleResolution: "node"` |
| TS import flags | `allowImportingTsExtensions: true`, `rewriteRelativeImportExtensions: true` |
| Test runner | built-in `node:test`; script `node --experimental-strip-types --test test/*.test.ts` |
| Test framework | none; no `tsx`, no `ts-node`, no Jest, no Vitest |

### 1.2 Exact failure (state before the correction)

```text
$ npm test
Error [ERR_MODULE_NOT_FOUND]: Cannot find module
'C:\GIT HUB\code\context-intelligence\src\core\adf'
imported from C:\GIT HUB\code\context-intelligence\src\core\ingest.ts
```

Node reports one failing test file. In fact zero tests ran: the module graph fails
at load time.

### 1.3 Cause

The cause is **module resolution**, not the test runner:

1. The test files load `.ts` sources directly, so Node uses type stripping.
2. Because the package has no `"type": "module"`, Node sees `import` syntax,
   reparses the file as an ES module, and prints `MODULE_TYPELESS_PACKAGE_JSON`.
3. Under ESM, Node requires a file extension in every relative import.
4. `src/core/ingest.ts` imports `./adf` with no extension. Node does not map that
   to `./adf.ts`. The load stops with `ERR_MODULE_NOT_FOUND`.
5. No test is registered, so the count is `tests 1 / fail 1` for the file, not
   for an assertion.

Checks that rule out the other candidates:

- **Not the test-runner configuration.** `node:test` starts and reports correctly.
- **Not emitted JavaScript.** No emit happens; Node strips types at load time.
- **Not the TS config.** `module: CommonJS` is correct for the Forge build and
  `tsc` compiles clean. This failure only affects the Node test command.
- **`--experimental-specifier-resolution=node`** was tried. It does not help;
  Node 24 ignores it for this case (exit 1, same error).
- **Adding `"type": "module"`** would not help; it makes extensionless imports
  fail earlier and changes the build.

### 1.4 Applied correction (test-only)

**Exact files changed:**

| File | Change |
|---|---|
| `context-intelligence/test/ts-resolve-loader.mjs` | new, 766 bytes, test-only loader |
| `context-intelligence/package.json` | one line: the `test` script only |

**Exact script change:**

```diff
- "test": "node --experimental-strip-types --test test/*.test.ts"
+ "test": "node --experimental-strip-types --import ./test/ts-resolve-loader.mjs --test test/*.test.ts"
```

No other key in `package.json` changed. The loader is the exact implementation
proven in the temporary copy. No `src/` file, no `tsconfig`, no dependency, no
type check and no behavior changed.

New file `context-intelligence/test/ts-resolve-loader.mjs`:

```js
import { existsSync } from "node:fs";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

register(import.meta.url);

// Node type stripping needs a file extension. Resolve extensionless relative
// imports to a .ts file, as tsc does in CommonJS mode.
export async function resolve(specifier, context, next) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier);
  if (relative && !hasExtension && context.parentURL !== undefined) {
    const candidate = new URL(specifier + ".ts", context.parentURL);
    if (existsSync(fileURLToPath(candidate))) {
      return next(candidate.href, context);
    }
  }
  return next(specifier, context);
}
```

Changed script in `context-intelligence/package.json`:

```json
"test": "node --experimental-strip-types --import ./test/ts-resolve-loader.mjs --test test/*.test.ts"
```

Why this is safe:

- it loads only when `npm test` runs;
- it resolves only relative extensionless specifiers that have a real `.ts` file;
- it cannot change how Forge packages or runs the app;
- it does not relax strict TypeScript checks.

### 1.5 Results after the correction

All four checks were run from `C:\GIT HUB\code\context-intelligence` after the
change. None was piped into another command that could hide its exit code.

| Command | Exit code | Result |
|---|---|---|
| `npm test` | 0 | `tests 135`, `pass 135`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, 817.84 ms |
| `npm run typecheck` | 0 | backend and UI, no `error TS` lines |
| `npm run build:backend` | 0 | `tsc -p tsconfig.json` |
| `npm --prefix static/main-custom-ui run build` | 0 | `✓ built in 1.04s`; `panel.html`, `global.html`, 4 assets |

**Test count comparison:** 135 before, 135 after. No test was added, removed or
skipped. The count matches the previously reported total.

### 1.6 Production and Forge surface untouched

| Area | State |
|---|---|
| `src/**` application logic | not edited |
| Production imports | not edited; extensionless imports stay as `tsc` expects |
| `tsconfig.json` strictness | not edited (`strict`, `noUncheckedIndexedAccess` unchanged) |
| `manifest.yml` | not edited; `app.id`, modules, triggers, resources unchanged |
| Scopes | unchanged: four approved scopes |
| Task 2.6 behavior | unchanged |
| Task 2.7 / Task 3 | not started |
| Live environment | not touched; Gate B stays BLOCKED |

## 2. Gate B — live Atlassian validation

**Status: BLOCKED.** The authorized environment is not reachable from this
session. No live check ran. No result was inferred from the fixtures or from the
Jira health resolver.

### 2.1 Phase 1 — Forge access (run 10 Dec 2026)

Commands were run from `C:\GIT HUB\code\context-intelligence`. No login was
attempted, because this task forbids it.

| Check | Output |
|---|---|
| `forge --version` | `16.1.0` |
| `forge settings list` | works; `default-environment: development`; `non-interactive: auto` |
| `forge install list --json` | `Error: Not logged in. Run forge login, or set the FORGE_EMAIL and FORGE_API_TOKEN environment variables...` No rows |
| `forge deploy list --json` | Same error. No rows |
| `FORGE_EMAIL` | not set |
| `FORGE_API_TOKEN` | not set |
| CLI auth state | **not authenticated** |

No sensitive value was read, printed or stored. The CLI printed only the login
instructions, with no identity, account or app data.

### 2.2 Phase 2 — application identity

| Item | Value |
|---|---|
| Manifest app ID (line 13) | `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406` |
| Registered app ID | **not accessible** — needs a logged-in CLI |
| Match | **BLOCKED** — cannot compare |
| Other evidence | The README calls this value a placeholder. The manifest comment says it was not created in this session. Neither proves a mismatch, and neither proves a match. |

The manifest value was not changed. Do not assume it is correct merely because it
is present.

### 2.3 Phase 3 — deployments and installations

**BLOCKED.** `forge deploy list` and `forge install list` fail at the login gate.

| Item | Result |
|---|---|
| Registered app | not accessible |
| Deployed environments | not accessible |
| Latest deployment version | not accessible |
| Installation sites | not accessible |
| Installed products | not accessible |
| Both products on one site and environment | not accessible |
| Expected site `one-atlas-xdza.atlassian.net` | **not confirmed as the active target** |

No deployment, install or upgrade was executed. The order in the task is kept:
inspect the records first.

### 2.4 Phase 4 — issue panel diagnosis (local evidence only)

Local facts, all verified in this session:

| Item | Value |
|---|---|
| Module | `jira:issuePanel` declared in `manifest.yml` |
| Module key | `ci-issue-panel` |
| Resource reference | `main-custom-ui/panel` |
| Resource path | `static/main-custom-ui/build` |
| Entry | `panel: panel.html` |
| Built entry | `build/panel.html` loads `./assets/panel-KLEQMkO6.js` |
| Bundle present | yes, 6.53 kB |
| Title | `Context Intelligence` |
| Icon | `https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg` |
| `displayConditions` | absent |
| Resolver | function `resolver` → `index.handler` (export exists) |
| Last frontend build | 10 Dec 2026, exit 0 |
| Local deploy state | none: no `.forge` directory, no install cache |

Status of the seven questions:

| # | Question | Status |
|---|---|---|
| 1 | Does the deployed version contain `ci-issue-panel`? | BLOCKED — no deployment record |
| 2 | Does the installed version correspond to that deployment? | BLOCKED |
| 3 | Is the panel resource included in the deployment? | BLOCKED — the local path and bundle exist; the uploaded bundle cannot be listed |
| 4 | Is a deployment required? | UNKNOWN — required only if the live deployment is older than the panel module |
| 5 | Is an installation upgrade required? | UNKNOWN — depends on answer 1 and 2 |
| 6 | Is the user on the new issue view? | NOT OBSERVED |
| 7 | Do the user's Jira permissions allow the panel? | NOT OBSERVED |

**Hypothesis, not a finding:** the live deployment may predate the panel module.
The step 2.6 report records that deploy was never verified, while the global page
worked. That fits the symptom but is not evidence. Only `forge deploy list` and
`forge install list` can confirm or reject it.

Do not claim the panel is deployed. The local files prove only that the local
manifest and build are correct.

### 2.5 Phase 5 — Jira-to-Confluence live reads

No check ran. No HTTP request was made, so there is no status code to report. No
`asApp` call was used.

| # | Check | Status | Reason |
|---|---|---|---|
| 1 | Read a known linked page from the Jira panel | BLOCKED | No install or user session under test |
| 2 | Read its body with the page-body scope | BLOCKED | Same |
| 3 | Repeat as a user without page permission | BLOCKED live; VERIFIED WITH FIXTURES | No second live user available |
| 4 | Revoke permission after a first successful read | BLOCKED live; VERIFIED WITH FIXTURES | Same |
| 5 | Suppress all inaccessible evidence on the next request | BLOCKED live; VERIFIED WITH FIXTURES | Same |

Fixture evidence is `test/panel.test.ts` only. It is not live verification.

### 2.6 Security

- No credential, token, API key or cookie was viewed, printed or written.
- Neither `FORGE_EMAIL` nor `FORGE_API_TOKEN` is set on this machine.
- No live page id, title, URL, account id or site record was collected, because no
  live call succeeded.
- Permission-loss behaviour is proven with fixtures, not with live users.
- No `asUser()` or `asApp()` call was made, and no scope changed.

### 2.7 Commands the user must run locally

```bash
cd "C:/GIT HUB/code/context-intelligence"
forge login
forge deploy list --json
forge install list --json
forge lint --non-interactive
```

If browser login is not possible, set `FORGE_EMAIL` and `FORGE_API_TOKEN` in the
local shell only. Do not paste the token into chat or a file in the repo.

Send back, with secrets removed:

- the app id in the deploy and install rows;
- each environment name and deployment version;
- each installation site and product;
- the `forge lint` result for `read:page:confluence`;
- whether the site is `one-atlas-xdza.atlassian.net`.

Do not deploy or upgrade until those rows are inspected.

### 2.8 Not verified (must not be claimed)

- Any Jira-to-Confluence read from the Jira installation.
- That the issue panel module appears on the live site.
- That the deployed manifest contains `ci-issue-panel`.
- That the four scopes are granted on the live installations.
- That the Confluence page event reaches a Confluence install.
- That KVS `FAIL_IF_EXISTS` and cursor paging behave as documented live.

## 3. Remaining risks

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| R1 | ~~`npm test` cannot run from a clean checkout~~ | **Closed.** Suite runs: 135/135 | Loader is committed with the tests |
| R2 | The test runner workaround hides a future extensionless import that `tsc` accepts but Node cannot resolve | The loader handles it the same way `tsc` does | Loader resolves only real `.ts` files; build uses `tsc` |
| R3 | Live deploy and install are unconfirmed | The panel may run old code, or not run | Gate B: `deploy list`, `install list`, then the five checks |
| R4 | The Confluence install may be missing or on another environment | Every page read fails; the panel degrades | Confirm both install rows before the checks |
| R5 | `app.id` may not be the live app | A deploy could target a different app | Owner confirms the id; do not change it in code |
| R6 | The `asUser()` Confluence consent screen can loop | Panel shows no page evidence | Record the exact behaviour; do not add `asApp` |
| R7 | No retry exists yet (step 2.7) | A failed signal stays pending | Accepted for the MVP until 2.7 is approved |
| R8 | ~~The 135-test result came from a temp loader~~ | **Closed.** The result is from `npm test` | — |

## 4. Recommendation

**KEEP BLOCKED on Gate B. Gate A passes.**

The overall gate stays closed because Gate B has no live evidence.

- Gate A: closed. `npm test` reports 135/135, exit 0.
- Gate B: run after `forge login`, with both installs confirmed on one site and
  environment, and the five live-read checks recorded verbatim. Do not infer a
  result from the fixtures or from the Jira health resolver.
- Do not start Task 2.7 until Gate B passes, or until the architecture owner
  accepts the Gate B limitation in writing.
- Do not start Task 3.

## 5. Commands run for this report

```bash
node -v                                   # v24.22.3

# Gate A, after the approved test-only fix
npm test                                  # exit 0, 135/135 pass
npm run typecheck                         # exit 0
npm run build:backend                     # exit 0
npm --prefix static/main-custom-ui run build  # exit 0

# Gate B, read-only identity checks only
forge --version                           # 16.1.0
forge settings list                       # default-environment: development
forge install list --json                 # Error: Not logged in (no rows)
forge deploy list --json                  # Error: Not logged in (no rows)
[ -n "$FORGE_EMAIL" ]                     # not set
[ -n "$FORGE_API_TOKEN" ]                 # not set
```

Not run: `forge login`, `forge lint`, `forge deploy`, `forge install --upgrade`,
any Jira or Confluence request. All live checks stay BLOCKED.
