# PHASE_0_FORGE_VALIDATION.md

Read-only. Nothing deployed, installed, or changed. No credentials requested.

## What this terminal can and cannot do (Observed, 11 Dec 2026)

| Check | Result here |
|---|---|
| `forge whoami` | FAIL — "Not logged in" (exit 1) |
| `forge install list` | FAIL — Not logged in (prior sessions; same token state) |
| `forge deploy list --environment development` | FAIL — Not logged in |
| `FORGE_EMAIL` / `FORGE_API_TOKEN` env | Absent |
| `forge lint` | Not run here (needs login context in practice); manifest comment records `read:page:confluence` as **not yet confirmed by lint or a live call** |

The owner's authenticated terminal is separate. `forge whoami` proves CLI
identity only — it never yields Jira/Confluence payloads (brief §7, correct).

## Manifest truth (Observed — file is the source until lint/live says otherwise)

- App ID in manifest matches brief: `ari:cloud:ecosystem::app/f5b21a9d-2841-4490-b0d1-5281f5b1c406`.
  Manifest itself warns this "was not created in this session, and no deploy
  has been checked. Confirm it belongs to this app before any deploy."
- Surfaces: issuePanel + globalPage (Custom UI), one resolver function,
  two trigger functions. Runtime nodejs24.x/256MB/arm64.
- Scopes (4): `read:jira-work`, `read:confluence-content.summary`,
  `read:page:confluence`, `storage:app`. No write/search scope (by approval).
- Triggers (5 events): Jira created/updated/deleted issue; Confluence
  created/updated page. No scheduled trigger. No issue-link events.
  No Confluence page-deleted event.
- Licencing enabled. No `allowImpersonation` anywhere (Observed in manifest).

## Installations / deployed version (brief §2 — owner-reported, Not verified here)

| Item | Owner-reported | Verified here? |
|---|---|---|
| Site | one-atlas-xdza.atlassian.net | No |
| Jira install | 23e83ad2-7725-44c5-8321-dceebe889e24, Up-to-date | No (no login) |
| Confluence install | 09a77e5b-74ae-4e5a-8702-79275a88d7cc, Up-to-date | No |
| Deployed version | Development v3 | No |

Capture (`PHASE_0_CAPTURE.ps1`) runs, in the owner's terminal:
`forge whoami`, `forge install list`, `forge deploy list --environment development`,
`forge lint --non-interactive` — outputs saved as text for review. That closes
this table without any deploy/install action.

## Identity model (Observed in code; docs corroborate)

- Panel path: `api.asUser()` for both Jira and Confluence reads. Stored text
  is tagged with the reading account and never delivered to another user (P5/P11).
- Trigger path: `api.asApp()` only; stores ids/versions/timestamps/hashes,
  **no text**. Payload supplies id only; content is always re-read.
- Docs: `asApp` ignores requesting-user restrictions (app permissions govern);
  `asUser(accountId)` impersonation from triggers requires
  `allowImpersonation: true` per scope — absent here, so triggers *cannot*
  read as the event user even if code tried. Bridge `requestJira` from
  Custom UI is always as current user; no `asApp` equivalent.
- Consequence: app-read records can prove *change* (hash/version), never
  *content*. Panel conclusions about content always come from a user read
  in the same request. This is the current design; Phase 0 confirms it is
  also what live permissions allow.

## Storage (Observed design; live limits Not verified)

KVS via `storage:app`; one store per installation (cloudId-keyed rows,
tenant-mismatch rejected in event parsing). POLICY_V1 encodes documented
limits (240 KiB/value, 500-char keys, depth 20/31) from
https://developer.atlassian.com/platform/forge/limits-kvs-ce (verified
10 Dec 2026 per policy comment; re-check not done this session).
Execution limits (resolver budget 20 s in POLICY_V1) are policy, not measured.

## What needs the owner vs what code already proves

| Question | Answerable from code/tests | Needs owner terminal |
|---|---|---|
| Scopes/functions/triggers declared | Yes (manifest) | — |
| Scopes accepted by Atlassian / lint clean | No | `forge lint` output |
| Installs exist, version deployed | No | `forge install list` + `deploy list` |
| `read:page:confluence` returns `body.storage` live | No (docs say scope=View pages) | One GET page read (capture) |
| Event delivery actually fires | No | Owner makes a normal edit; check signals/audit rows |
| asUser 403 vs 404 behaviour for restricted pages | No | Capture statuses |
