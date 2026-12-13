# PHASE_0_TEST_FIXTURES.md

## Existing fixtures (all synthetic — Observed)

`context-intelligence/test/fixtures/`: `jira-issue-basic.json`,
`jira-issue-needs-spec.json`, `jira-remote-links.json`, `page-v4.json`,
`page-empty-storage.json`, `page-no-body.json`, `page-template-text.json`.
Hand-written to the *assumed* REST shapes in code comments. They prove the
code handles those shapes; they prove **nothing** about this Atlassian site.
Never cite them as ground truth (brief §8: do not invent real payloads).

## Gap analysis vs brief §5/§6 cases

| Needed fixture | Exists? | Source after capture |
|---|---|---|
| Jira issue, all requested fields present | Partial (basic) | Redacted real read (capture script) |
| Link: Blocks (outward) with embedded fields | Synthetic only | Real, redacted |
| Link: Is blocked by (inward) | Synthetic only | Real, redacted |
| Link: Depends on / is depended by | `{}` example in docs only | Real, redacted |
| Link: Relates to | Synthetic | Real |
| Closed blocker (statusCategory done + updated) | Synthetic (rules tests) | Real if owner has one |
| Parent (subtask) | **No** | Real subtask read incl. `parent` |
| Epic child (Epic Link field) | **No** | Real read incl. site field id |
| Inaccessible linked issue | **No** (only null-fields logic) | Real if available; else keep synthetic + label |
| Page useful / empty / no-body | Synthetic three | Real examples |
| Page restricted (real HTTP status) | **No** | Real status capture (body not stored) |
| Page missing vs deleted vs trashed | **No** | Real statuses + `status` field |
| Page template (`subtype`) | **No** | Real template page |
| Page with Jira references | **No** | Real page (redacted body → length/hash only) |
| Event payloads (real) | Synthetic (`events.test.ts`) | Only if owner triggers a normal edit and exports handler logs; else stays synthetic |

## Fixture creation procedure (from capture output)

1. Owner runs `PHASE_0_CAPTURE.ps1` → redacted JSON in `phase0-evidence\`
   (text fields already `{present,length,sha256}`; account ids redacted).
2. Reviewer (Antigravity/Buffy) copies approved files to
   `context-intelligence/test/fixtures/real-*.json`, replaces remaining
   identifiers (project keys may stay — they are structure, not content;
   page ids keep, titles already redacted by script).
3. Add ingest tests asserting field-level extraction (link literals,
   parent key, epic field id, page `status`/`subtype` presence) — tests
   assert *shape*, never private text.
4. Label provenance in each fixture file name/report: `real-anonymised`
   vs `synthetic`. Mixed files are forbidden.

## What capture redaction guarantees / does not

Guarantees: no summary/title/description/body text, no accountId/email/
displayName in output JSON; statuses recorded without bodies on errors.
Does not guarantee: page/issue ids are not sensitive in themselves —
review `phase0-evidence\` before sharing or committing; default is
**do not commit raw capture output**, commit only reviewed fixtures.
