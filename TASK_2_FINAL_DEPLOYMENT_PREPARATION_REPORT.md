# Task 2 — Final Deployment Preparation Report

Date: 10 Dec 2026.
Environment target: Forge `development`.
Scope: backup, final verification, deployment preparation only.

**No deployment occurred. No installation upgrade occurred.**
No `forge deploy`, no `forge install --upgrade`, no `forge lint --fix`
was run. Stop here. Wait for explicit project-owner authorisation.

## 0. Result

| Area | Status |
|---|---|
| Backup | VERIFIED LOCALLY: created and byte-checked |
| Manifest | VERIFIED LOCALLY: 4 scopes, 3 + 2 events, no delete-page event |
| Source and security | VERIFIED LOCALLY / WITH FIXTURES |
| `npm test` | VERIFIED LOCALLY: 136 pass, exit 0 |
| Typecheck | VERIFIED LOCALLY: exit 0 |
| Backend build | VERIFIED LOCALLY: exit 0 |
| Frontend build | VERIFIED LOCALLY: exit 0, 974 ms |
| `forge lint` | **BLOCKED: exit 1, Not logged in** |
| `forge deploy list` | **BLOCKED: exit 1, Not logged in** |
| `forge install list` | **BLOCKED: exit 1, Not logged in** |
| Live versions (expect 2 / Up-to-date) | NOT VERIFIED in this session |

The task expected Forge Lint to report zero errors and zero warnings.
It did not run. The CLI is not logged in. This is an exact error, not a pass.
Do not deploy until lint passes on a logged-in CLI.

## 1. Backup

Location:

```text
C:\GIT HUB\backups\context-intelligence-pre-deployment-20261210-144946\
  BACKUP_MANIFEST.md
  SHA256SUMS.txt
  VERIFY.txt
  context-intelligence\        (82 files)
```

Timestamped name was used. No previous backup existed to overwrite.
(`../backups/` did not exist before this run.)

Creation: 10 Dec 2026, 14:49 local time (-0600). File-by-file `cp -p`.
Size of copied tree: 876 KiB.

Verification:

| Check | Result |
|---|---|
| Files copied | 82 |
| Byte comparison source vs copy | MATCH=82, DIFF=0 |
| `sha256sum -c ../SHA256SUMS.txt` | exit 0, 82 lines OK (see `VERIFY.txt`) |
| Hidden file `.gitignore` | Present in backup |
| Readable | Yes. All 82 files read back by checksum and compare |

Full manifest: `BACKUP_MANIFEST.md` inside the backup folder.
Summary:

| Content | Decision |
|---|---|
| `src/` (34 files), `test/` (22 files incl. fixtures), `static/main-custom-ui/src/` and config, root `manifest.yml`, `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `README.md` | Included |
| `static/main-custom-ui/build/` (6 built files) | Included |
| `node_modules/` (root and UI) | Excluded. Rebuild: `npm install` in each folder |
| `dist/` (62 generated files) | Excluded. Rebuild: `npm run build:backend` |

Note: the backup covers `context-intelligence/` only, as specified.
Project reports in `C:\GIT HUB\code\*.md` are outside that folder and are
not in this backup.

## 2. Final manifest audit

File: `context-intelligence/manifest.yml`. Not modified in this task.

| Check | Result |
|---|---|
| `app.id` | `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406` — matches required value |
| Scopes | Exactly four: `read:jira-work`, `read:confluence-content.summary`, `read:page:confluence`, `storage:app` |
| Jira events | Exactly three: `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:deleted:issue` |
| Confluence page events | Exactly two: `avi:confluence:created:page`, `avi:confluence:updated:page` |
| `avi:confluence:deleted:page` | Absent as an event. Only in a comment (line 48) |
| Additional permissions | None. No write scope, no search scope. `write:confluence-content` only in comments |
| Modules | `jira:issuePanel` (1), `jira:globalPage` (1), `function` (3), `trigger` (2). No extra module |
| Resources | One: `main-custom-ui` |

These values were read from the current file in this session.

## 3. Source and security audit

Inspected without modification: `src/core/events.ts`,
`src/core/propagation.ts`, `src/adapters/eventPipeline.ts`,
`src/adapters/forgeTrigger.ts`, `src/index.ts`, and the test files named below.

| Check | Result |
|---|---|
| Confluence deleted-page events rejected before reads/writes | Yes. `parseTriggerEvent` rejects by allow-list return `UNSUPPORTED_EVENT` before any product read or storage write. `deleted: false` for all accepted page events |
| Jira deleted-issue handling operational | Yes. `avi:jira:deleted:issue` accepted, `deleted: true`, signal `deleted` |
| Deleted Jira issues retain source and audit rows | Yes. `deletedRecord` keeps the row, marks `deleted: true`; pipeline appends one audit row per processed event; gap resolve sets `resolvedAt` only |
| Deleted content remains null | Yes. Title, excerpt and text owner set to `null` on delete; impact report `triggerTitle: null` always |
| Propagation closes only genuine dependent gaps | Yes. Branch needs `changed.deleted && changed.id === workItemId`, then only open document-rule gaps (`outdatedDocument`, `brokenLink`) of that work item. Then `continue` (no new gaps) |
| No unrelated gaps resolved | Yes. Other work items blocked by id check. Non-document rules blocked by rule check. Normal diff path resolves only gaps whose document was seen in the run |
| No `asApp` fallback introduced | Yes. Only `forgeTrigger.ts` calls `asApp()` (trigger re-reads, pre-existing). Panel and context paths use `asUser()` only. No fallback to app identity for user-visible data |
| No write operations introduced | Yes. Scan of `src/` found no POST/PUT/DELETE/PATCH product call. All product calls are GET |
| No Task 2.7 code | Yes. No `scheduledTrigger` in `src/` or manifest. `src/index.ts` exports only resolver and the two event handlers |
| No Task 2.7 design change | Design file untouched in this task |
| No Task 3 code | Yes. No `@forge/llm`, no `webTrigger` in `src/`. `mentions` is comment-only |

Occurrences of `avi:confluence:deleted:page` in source/tests/manifest are
comments and the two rejection tests only:
`src/core/events.ts:23`, `src/events/confluence.ts:6`,
`test/events.test.ts:64`, `test/pipeline.test.ts:219`, `manifest.yml:48`.

Fixture proof (from the test suite in section 4):

- "a Confluence page delete event is no longer accepted and writes nothing"
- "a deleted issue closes its document gap and keeps every row"
- "only document rules are touched by a document change"

## 4. Automated validation

All commands run from `context-intelligence/` on 10 Dec 2026.
Node warnings `MODULE_TYPELESS_PACKAGE_JSON` appear per test file.
They do not fail the suite.

### Expected vs actual

| Command | Expected | Actual | Exit |
|---|---|---|---|
| `npm test` | 136 pass | 136 tests, 136 pass, 0 fail, 0 skipped, 665.2756 ms | 0 |
| `npm run typecheck` | pass | `tsc -p tsconfig.json --noEmit && tsc -p static/main-custom-ui/tsconfig.json --noEmit`, no errors | 0 |
| `npm run build:backend` | pass | `tsc -p tsconfig.json` | 0 |
| `npm --prefix static/main-custom-ui run build` | pass | `tsc -b && vite build`, 255 modules, built in 974 ms, `panel.html` + `global.html` + 4 assets | 0 |
| `forge lint --non-interactive` | 0 errors, 0 warnings | **Did not run. See below** | **1** |

### Forge Lint output (exact)

```text
$ forge lint --non-interactive

Error: Not logged in. Run forge login, or set the FORGE_EMAIL and FORGE_API_TOKEN environment variables before trying again. See https://go.atlassian.com/dac/platform/forge/getting-started/#log-in-with-an-atlassian-api-token for more.

Rerunning the command with --verbose may give more details.
```

`FORGE_EMAIL` and `FORGE_API_TOKEN` are not set in this shell.
Forge CLI version: `16.1.0`. Default environment: `development`
(from `forge settings list`, which works without login).

Lint status: **BLOCKED**. The scope error is expected to be gone after the
event removal, but that is not proved. `read:page:confluence` is also not
lint-proved. Do not treat lint as passed.

### Major version rule

`MAJOR_VERSION_RULE` was reported by an earlier logged-in lint run
("Change due to scope modification") against deployed version 2.
It was not observed in this session because lint could not start.
Removing an event does not change scopes, so if the deployed version 2
manifest differs in scopes, the requirement likely stays.
Documented here only. Not bypassed. Not approved in this task.

## 5. Forge environment verification

Commands run (read-only):

```powershell
forge deploy list --environment development
forge install list
```

Both returned exit 1 with the same exact error:

```text
Error: Not logged in. Run forge login, or set the FORGE_EMAIL and FORGE_API_TOKEN environment variables before trying again. See https://go.atlassian.com/dac/platform/forge/getting-started/#log-in-with-an-atlassian-api-token for more.
```

Therefore not confirmed in this session:

| Item to confirm | Status |
|---|---|
| Correct application ID on server | NOT VERIFIED (manifest value correct locally) |
| Correct `development` environment | Default is `development` locally. Server list NOT VERIFIED |
| Jira installation exists | NOT VERIFIED |
| Confluence installation exists | NOT VERIFIED |
| Both at version 2, Up-to-date | NOT VERIFIED |

Earlier owner report said: one site, both products installed, development,
version 2, deployed. That report is not re-proved here.
Re-run section 5 commands after `forge login` before any deploy.

## 6. Deployment preparation — exact next commands (do not run yet)

Run from `C:\GIT HUB\code\context-intelligence\` after owner authorisation
and after a successful logged-in lint.

### Step A — log in and prove state

```powershell
forge login
forge lint --non-interactive
forge deploy list --environment development
forge install list
```

Stop if lint reports any error, or if `read:page:confluence` is rejected.
Record the full output.

### Step B — deploy as a major version

```powershell
forge deploy --environment development --major-version --approve MAJOR_VERSION_RULE
```

Notes (from `forge deploy --help`, CLI 16.1.0):

- `-v, --major-version [version]` — specify a major version to update (Preview).
- `--approve <rule...>` — list of validation rules to approve.
- `--non-interactive` may also be used; approval flags above are explicit.

Exact approval string `MAJOR_VERSION_RULE` comes from the earlier lint run.
Confirm the rule name from the new logged-in lint output before use.
If the rule name differs, use the name lint reports. Do not guess.

### Step C — upgrade both installations

```powershell
forge install --upgrade --environment development --site <site>.atlassian.net --product Jira --major-version <new-major-version>
forge install --upgrade --environment development --site <site>.atlassian.net --product Confluence --major-version <new-major-version>
```

- `<site>` is the one Atlassian site with both installs. Do not use a demo site.
- `<new-major-version>` is the version created by Step B. Read it from
  `forge deploy list --environment development` output. Do not guess `3`
  without proving it.
- Each product has its own install and its own scope grant. Upgrade both.
- A site admin may need to approve scope changes during upgrade.
  `forge install --help` shows `--confirm-scopes` to skip confirmation.
  Do not use it unless the owner directs it. Let the admin confirm.

### What the major-version approval means

- Forge treats a scope-set change as a breaking change. It demands a new
  major version instead of a normal deploy.
- `--approve MAJOR_VERSION_RULE` states that the owner accepts the breaking
  change and the new major version.
- Installs are not forced onto the new version. Each install stays on
  version 2 until upgraded. That is why Step C is needed per product.
- Approval here is a CLI flag by the authorised person. This report does
  not approve it. The site admin scope approval is separate and still applies.

### What will be deployed

Compared with deployed version 2 (as far as local records show):

- Removal of `avi:confluence:deleted:page` from manifest and allow-list.
- Rejection of that event with `UNSUPPORTED_EVENT`, no read, no write.
- New propagation branch: a deleted Jira issue closes its open document gaps.
- Test and documentation updates. No scope change in local files.
- No new function, module, trigger, webhook, relay, database or `asApp` fallback.
- No Task 2.7 sweep. No Task 3 work.

Exact deployed-version-2 diff is NOT VERIFIED. Version 2 manifest content
on the server is unknown in this session.

### Installations that may require upgrade

- Jira install on the site: yes, if the owner wants the new code there.
- Confluence install on the site: yes, same reason.
- Both installs run storage separately. Upgrading one does not upgrade
  the other. Do not assume a shared version.

### Downtime, migration and compatibility risks

| Risk | Detail |
|---|---|
| Downtime | No planned downtime is expected for a Forge deploy. State this as expected, not proved. A short function cold-start delay can occur |
| Data migration | None coded. Stored rows use the same entities. Deleted-issue rows gain `deleted: true` and `resolvedAt` on their document gaps after the next delete event. Old rows are not rewritten at deploy |
| Mixed versions | Between Step B and Step C, new code is deployed but installs still run version 2. Old behaviour continues until upgrade |
| Scope grant | If server scopes differ from local, upgrade may pause for admin approval. Jira and Confluence grants are separate |
| Page deletion limit | Continues after deploy. No delete event. A later 404 read can show a broken-link gap. Stored page row is not marked deleted by this change |
| Open stored gaps | A stored `outdatedDocument` gap for a deleted page stays open in storage and is hidden at delivery. The 404 path does not resolve it |
| Rollback | Rollback path is not in this task. Do not improvise during the commanded deploy. Agree the rollback method with the owner before Step B if one is required |

### Verify after deployment (after authorisation only)

1. `forge deploy list --environment development` — new major version present.
2. `forge install list` — both products show the new version, Up-to-date.
3. Open the issue panel as a user who can edit the issue and read the linked page.
4. Edit the linked page. Reopen the panel. Expect a fresh `outdatedDocument` gap.
5. As a second user without page access, expect no page title, id, URL or excerpt.
6. Delete a test Jira issue with a document gap. Expect: gap resolved, rows kept,
   title and excerpt null, audit row written.
7. Confirm no deletion impact row appears for a deleted Confluence page.
   Open the panel. Expect a `brokenLink` gap with no page title or URL.
8. Record exact statuses. Do not claim live success from local tests.

## 7. Outstanding risks and limitations

1. **Lint blocked.** `forge lint`, `forge deploy list` and `forge install list`
   all exit 1 with "Not logged in". Login must happen before deploy.
2. **Live versions unproved.** App ID, both installs, and version 2 /
   Up-to-date state on the server are NOT VERIFIED in this session.
3. **Major version rule unproved.** Rule name and need must be read from a
   logged-in lint run. Do not bypass.
4. **No Git repository.** No baseline diff is possible. Backup checksums
   are the integrity record for this preparation.
5. **Backup scope.** Backup covers `context-intelligence/` only.
   `node_modules/` and `dist/` are excluded by design and rebuildable.
   Project-level reports outside the app folder are not in the backup.
6. **Page deletion limit.** No event, no sweep, stored row not marked
   deleted. Detection needs a later user read that returns 404.
7. **Live behaviour unproved.** Event delivery, scope grants, payload-access
   grant, two-user permissions and KVS behaviour remain NOT VERIFIED.

## 8. Stop confirmation

- `forge deploy`: **not run**.
- `forge install --upgrade`: **not run**.
- `forge lint --fix`: **not run**.
- Source code, tests, manifest, scopes, `app.id`: **not modified**
  (manifest read only; builds regenerated `dist/` and frontend `build/`).
- Git: **not initialised**. No repository configuration changed.
- Task 2.7: **not modified, not started**. Task 3: **not started**.
- Major-version requirement: **documented, not approved, not bypassed**.

Wait for explicit project-owner authorisation before any deployment command.
