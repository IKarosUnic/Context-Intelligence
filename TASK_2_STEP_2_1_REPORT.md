# Task 2 — Step 2.1 Report (core foundations)

Date: 10 Dec 2026. Scope: documentation corrections, then step 2.1 only.
Step 2.2 (Jira ingest + panel) has **not** started.

## 1. Documentation corrections (done)

Approved corrections, all applied:

| Requirement | Where | Done |
|---|---|---|
| 128 KiB → 240 KiB | `ATLASSIAN_FEASIBILITY.md`, `DATA_MODEL.md`, `TASK_2_IMPLEMENTATION_SPEC.md` | Yes |
| 20 entity types per app | same three files | Yes |
| Official source + date | both limit statements | Yes: `https://developer.atlassian.com/platform/forge/limits-kvs-ce`, verified 10 Dec 2026 |
| Documents agree with the approved spec | spec, test plan, roadmap, README | Yes (see Section 2) |
| User B permission test | `TASK_2_TEST_PLAN.md` | Yes: resolver-level + global page, not a panel B cannot open |
| Separate Jira and Confluence install | feasibility, README, tests, roadmap | Yes |
| `bodyUnavailable` explicit | types, spec | Yes |
| Retention 30/90/180 | spec `POLICY_V1`, test K11 | Yes |

## 2. Spec alignment changes

- Scope set is now `read:jira-work`, `read:confluence-content.summary`,
  `read:page:confluence`, `storage:app`. `search:confluence` removed, CQL step
  deleted.
- `ci-requirement` entity removed; `missingDocument` is label-only.
- `mentions` edge removed from the slice (spec table and DATA_MODEL type list).
- `excerptSource` removed. Text exists only from a user read (P5).
- P11 (per-request proof) and P12 (dedupe checks) added.
- Rule guards 6 and 7 added: source timestamps only; `bodyUnavailable` never
  looks "unchanged".
- Test cases added: R18, R19, S8, P9, K11, X11, X12. Live step 7 now uses the
  global page.
- `POLICY_V1` gained `maxValueBytes: 245_760` and the three retention periods.

## 3. What was implemented (step 2.1)

| File | Purpose |
|---|---|
| `src/core/types.ts` | All slice entities: source, entity, edge, gap, assessment, signal, impact, audit. `bodyState`, `previousHash`, `validFrom/validTo`, `supersededById`. |
| `src/core/policy.ts` | `POLICY_V1` thresholds, limits and retention. Eight entity types. |
| `src/core/hooks.ts` | Injected `Clock`, `IdFactory`, ISO helpers, millisecond diff. |
| `src/core/sha256.ts` | SHA-256 in plain TypeScript. No `node:crypto`, no dependency. |
| `src/core/text.ts` | Whitespace normalisation, caps, excerpt builder. |
| `src/core/versioning.ts` | Canonical issue/page input, hashes, `applySourceVersion`, text fields. |
| `src/core/adf.ts` | ADF to text, wiki page-link extraction, bounded walks. |
| `src/core/audit.ts` | Append-only audit record builder and append. |
| `src/adapters/store.ts` | Tenant-bound store over an injected backend. Enforces 240 KiB, 500-char keys, depth 31, `cloudId` match. |
| `test/support/fakeStorage.ts` | In-memory backend for tests. |
| `test/sha256.test.ts` | Known vectors, cross-check against `node:crypto`, unicode and boundary sizes. |
| `test/versioning.test.ts` | V1–V7 plus P5 (no title → no excerpt). |
| `test/adf.test.ts` | A1–A6 plus URL parsing. |
| `test/store.test.ts` | K6, K7, K8, `putIfAbsent`, append-only audit. |

No Forge import exists in `core/` or in `adapters/store.ts`. The store talks to a
`StorageBackend` interface; the Forge binding is added at step 2.2.

## 4. Checks (run now)

| Check | Command | Result |
|---|---|---|
| Tests | `npm test` | **Pass, 35 of 35** (was 7) |
| Strict typecheck | `npm run typecheck` | **Pass, exit 0** |
| Backend build | `npm run build:backend` | **Pass, exit 0** |
| Emitted CommonJS loads | `require('./dist/core/versioning.js')` | Pass: hash `ba7816bf…`, `createEntityStore` exported |
| No LLM dependency | `grep -r "@forge/llm" src/` | No matches |

Test coverage of the approved cases: V1–V7, A1–A6, K6–K8, audit append-only,
`putIfAbsent` idempotency, tenant isolation, size and depth guards.

## 5. Deviation from the approved spec (1)

`tsconfig.json` gained:

```json
"allowImportingTsExtensions": true,
"rewriteRelativeImportExtensions": true
```

Why: the tests run through `node --experimental-strip-types`, which needs an
explicit file extension on every relative import. TypeScript 5.9 rewrites the
`.ts` specifier to `.js` at emit, so the Forge build stays correct. Verified:
`dist/core/versioning.js` contains `require("./sha256.js")`.

This is a compiler setting, not a dependency. No runtime package was added.

## 6. Blockers and unverified capabilities

Nothing in step 2.1 needed a Forge permission. Two blockers still stand, both
declared before this work:

1. **No Atlassian login.** `forge lint`, `deploy`, `install` cannot run. The
   approved scope set is therefore unverified against lint.
2. **Body scope not proven.** `read:page:confluence` is documented as the v2 page
   scope, but one live page read must confirm that `body.storage.value` is
   returned. Until then, no one may claim CI reads page bodies.

Per your instruction, I did **not** invent a workaround. No scope was widened, no
proxy was added, and no test pretends the body read works.

## 7. Next step (2.2) and what it needs

Step 2.2 = `adapters/jiraRead.ts` + `getIssueContext` returning the real issue and
an `unknown` assessment.

Needs:

- Forge storage binding: add `@forge/kvs` and map `StorageBackend` to it. This is
  the first new runtime dependency and is required by `storage:app`.
- Manifest change: add the approved scopes, the two trigger functions and the
  scheduled trigger. **Not done yet**, because it is a deploy-visible change and
  step 2.2's exit check needs a site.
- A logged-in CLI and a Jira site for the exit check.

If the login stays unavailable, I can build 2.2–2.5 against fixtures and report
which exit checks are unproven. Say which you prefer.

## 8. Stop state

Step 2.1 is complete and validated. Task 2 continues only on your word, and
Task 3 stays closed.
