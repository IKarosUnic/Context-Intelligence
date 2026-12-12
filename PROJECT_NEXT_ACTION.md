# PROJECT_NEXT_ACTION.md — next executable block

## 1. Live acceptance on one-atlas-xdza.atlassian.net (owner browser)

1. Open a child task under `CI-1` in *In Progress*, linked to a page with
   `##` requirement sections.
2. Edit one requirement section in Confluence.
3. Open the issue panel:
   - check the section change and the drift warning;
   - switch Perspective between Onboarding, Dev and Tech Lead and confirm the
     view changes (startup guide / compact / coordination);
   - open `Create guided subtask…`, read the preview, confirm once.
4. Ask the Rovo agent `Context Intelligence` for the same issue and confirm
   the brief is populated with `sourceId#blockHash` evidence.
5. Paste a Graphify export into *Code index* on the global page and confirm
   related modules appear in the panel.
6. Record the observed payloads for D4/D8 (link literals, `parent`) if needed.

## 2. Only after live acceptance

- Regenerate the graph: `graphify . --code-only --no-cluster`.
- Review the untracked docs and the generated index artefacts before commit.
- Phase B remains not authorised.
