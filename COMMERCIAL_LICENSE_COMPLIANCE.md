# Commercial License Compliance — Phase 0.5

Engineering summary, not legal advice. For a commercial release, have counsel
review the final NOTICE/attribution bundle against the exact files shipped.

## 1. License facts (verified from each repository, 10 Dec 2026)

| Repository | License | Copyright line | NOTICE file | Latest version seen |
|---|---|---|---|---|
| getzep/graphiti | Apache-2.0 | Generic template line in LICENSE appendix; authors in pyproject | None at root | graphiti-core 0.32.1 |
| topoteretes/cognee | Apache-2.0 | "Copyright 2024 Topoteretes UG" | None found at root (404) | v1.6.12 (Beta classifier) |
| atlassian-labs/forge-inspired | Apache-2.0 | "Copyright (c) 2026 Atlassian US., Inc." (README) | None at root | No releases |
| ibuchanan/explore-jira-agent-assignment | Apache-2.0 | "Copyright (c) 2025 Atlassian US., Inc." | None at top level | n/a (exploration repo) |
| leomariga/ProactiveAgent | BSD-3-Clause | "Copyright (c) 2025, Leonardo Mariga" | None at root | 0.1.1 (Oct 2025) |

All five permit commercial use. None requires source disclosure of CI's own code,
and none charges a licence fee for the licensed work. The duties are attribution
duties (below). No candidate is copyleft. That removes the largest commercial risk.

## 2. What Apache-2.0 requires if CI redistributes code

(Applies to Graphiti, Cognee, forge-inspired, explore-jira-agent-assignment —
only if their code is actually redistributed. Pattern-only adaptation with
clean-room re-implementation is the lowest-duty path and is what CI plans.)

1. Include a copy of the Apache-2.0 license text with the distribution.
2. Retain copyright, patent, trademark, and attribution notices.
3. Mark modified files with prominent change notices.
4. If the original work ships a NOTICE file, reproduce its attribution notices
   in CI's NOTICE (or docs). None of the five repos ships a root NOTICE today —
   re-check at adoption time; absence today is not a promise forever.
5. No trademark rights: do not brand CI with upstream names/logos, and do not
   imply upstream endorsement.
6. Patent grant ends for a party that files patent litigation over the work.
7. Provided "AS IS" without warranty — upstream support is not owed to CI.

## 3. What BSD-3-Clause requires (ProactiveAgent — REJECTED for code)

1. Retain the copyright notice, the conditions list, and the disclaimer in
   source/binary distributions.
2. Reproduce them in documentation for binary redistribution.
3. Do not use the author's (or contributors') names to endorse or advertise
   products derived from the software without prior written permission.
4. No warranty. Commercial use and redistribution are otherwise permitted.

Because the decision is REJECT for code, these duties do not arise. If a human
later overrides and adapts its scheduling idea into code, the idea itself is not
copyrightable material; any copied code would trigger the three duties above.
Record the decision in ARCHITECTURE_DECISIONS.md before any reuse.

## 4. Dependency-license risk (the quiet part)

Adopting a framework adopts its dependency tree — hundreds of packages (Cognee's
pinned core set alone is large). Before any ADOPT/ADAPT of code:

1. Generate a full licence inventory from the lockfile (e.g. `pip-licenses`,
   `license-checker`), not from the project's marketing page.
2. Flag any copyleft (GPL/AGPL), source-available (SSPL/BSL), or
   "commons clause" component. One AGPL transitive dep can poison redistribution.
3. Check each component's NOTICE duties and aggregate them into CI's NOTICE.
4. Pin versions; re-run the inventory on every upgrade. Licences change between versions.
5. For the Atlassian platform itself: Forge apps also sit under Atlassian's
   Marketplace/developer terms (separate from these OSS licences). OSS-clean
   does not automatically mean Marketplace-clean; check data-egress and
   "Runs on Atlassian" rules before listing (Phase 0 feasibility, Section 5).

Hint from the audit: both Python engines pin security-fixed versions carefully
(e.g. Cognee excludes vulnerable pydantic ranges; Graphiti floors `certifi`).
That is good practice to copy — but it also means their trees move often.
Licence + vulnerability review is recurring work, not a one-time check. This is
an operational cost the MVP does not pay while it stays Forge-native.

## 5. Trademark and naming

- Apache-2.0 and BSD-3-Clause grant **no trademark rights**.
- Do not use "Graphiti", "Cognee", "Zep", "ProactiveAgent", or Atlassian marks
  in CI's product name, logo, or Marketplace listing beyond factual attribution.
- Atlassian's own marks (Jira, Confluence, Rovo, Forge) follow Atlassian's
  Marketplace branding rules — separate check at listing time.

## 6. Telemetry and data terms (licence-adjacent duties)

Not licence conditions, but commercial blockers if ignored:

- **Graphiti:** telemetry on by default (PostHog, no content). Any trial must set
  `GRAPHITI_TELEMETRY_ENABLED=false` and record that setting. Hosted LLM/embedder
  terms then govern tenant text sent for extraction — review each provider's
  data-retention terms before a tenant pilot.
- **Cognee:** PostHog is an optional extra; payload/defaults not verified in this
  audit. Verify from source/config before any trial; document the result here.
- **forge-inspired / ibuchanan:** no telemetry described. Ibuchanan's pattern
  moves tenant context to a customer-hosted remote — data-residency and hosting
  terms become CI's responsibility if ever used.
- **ProactiveAgent:** messages go to OpenAI by default. Moot under REJECT.

## 7. CI compliance checklist (apply before any code reuse)

- [ ] Exact repo, commit SHA, and version pinned in ARCHITECTURE_DECISIONS.md.
- [ ] LICENSE copied/attributed; modified files marked (Apache-2.0 §4).
- [ ] NOTICE aggregated from upstream NOTICE files + dependency inventory.
- [ ] Dependency licence inventory reviewed (no copyleft/source-available surprises).
- [ ] Trademark check: no upstream names in CI branding/listing.
- [ ] Telemetry off and verified (config evidence kept).
- [ ] Data-egress per tenant documented (model providers, hosts, regions).
- [ ] Atlassian Marketplace terms checked separately for distribution.
- [ ] Patent-litigation clause noted (Apache-2.0 §3) for legal review.

## 8. Current compliance posture

CI today redistributes **no** third-party OSS code beyond standard npm
dependencies (`@forge/api`, `@forge/resolver`, `@forge/bridge`, React, Vite —
each under its own licence, inventoried at release time). Phase 0.5 adds zero
code. Therefore zero new attribution duties arise from this phase. The ADAPT
decision for forge-inspired is pattern-level (clean-room TypeScript), which
keeps duties at zero while still requiring the checklist above if that ever changes.

Sources: LICENSE files at each repository root (URLs in OPEN_SOURCE_TECHNOLOGY_AUDIT.md §10).
