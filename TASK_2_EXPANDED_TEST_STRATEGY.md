# Task 2 — Expanded Test Strategy

Design only. This strategy extends `TASK_2_TEST_PLAN.md` (which remains
valid for the slice as built) and the RC cases in
`TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` §7. It adds what the
expanded evolution needs: evidence classes, content quality, graph
provenance, impact classes, policies, human context, observability.

Current baseline: 136 tests, 16 files, `node:test`, synthetic fixtures,
fake Forge adapters, no network. Levels L1 unit / L2 contract / L3
integration / L4 live / L5 adversarial are as defined in the test plan §1
and are kept. All new cases below are fixture-first; live cases need the
blocked login and stay NOT VERIFIED until run by the owner.

---

## 1. Principles carried forward (unchanged)

1. A test that cannot fail for a real reason is not a test. Every case
   names the behaviour it protects.
2. Determinism: same inputs ⇒ byte-identical outputs (ids, order,
   explanations). Source timestamps decide; the app clock does not (S8).
3. Permissions are tested adversarially (X1–X12), including serialised
   response inspection (X9). New surfaces inherit these cases.
4. No fixture is read by production code. Real payloads (Phase 0) enter
   only as sanitised fixtures plus the live script.
5. Gates stay: `npm test`, typecheck (backend + frontend), both builds,
   `forge lint` before any deploy, no `@forge/llm` import, no non-GET
   product call (AC12 static scan).

## 2. Phase A — contract and R19 (RC cases, normative)

The 21 RC cases from the readiness plan §7 are adopted verbatim as the
Phase A regression set. Summary of the contract each asserts
(detection **and** evaluation together):

| Family | Cases | Core assertion |
|---|---|---|
| No false `ready` | RC-4 (empty page), RC-5 (bodyUnavailable = full R19), RC-6 (403), RC-13 (truncated), RC-14 (partial timeout), RC-16 (remote-links failure), RC-18 (CI-1 synthesis), RC-19 (hidden gaps) | `incomplete` + `unknown` + named coverage reason |
| True `ready` preserved | RC-3 (no policy, no docs), RC-7 (useful current page) | `no_gaps` + `ready`, score 1 |
| Confirmed gap wins over incompleteness | RC-15 | `gaps_found` + `needs_attention` with coverage reasons still present |
| Policy-required evidence | RC-2 (`ci:needs-spec` without page) | `missingDocument` visible ⇒ `needs_attention` |
| No invented requirements | RC-1 (empty description, no policy) | `ready` possible; empty description creates no gap |
| No regressions | RC-8 (outdated still fires), RC-20 (template with text = content), RC-21 (P5/P11, ids, order) | Existing R/S/X behaviour intact |

Additional Phase A cases beyond RC:

| ID | Case | Expected |
|---|---|---|
| A-1 | Legacy stored row without `hasContent` / with `gapsFound` | Read as unknown-content / dual-parsed state; never rendered `ready` |
| A-2 | Resolver response shape v2 | Additive fields only (`detection`, `coverageReasons`, typed counters); old parser degrades unknown state ⇒ `unknown` |
| A-3 | Coverage reason contains no id/title/URL | Serialise response; assert no forbidden-source string (extends X9) |
| A-4 | `score` null iff `detection = incomplete` | Property over the RC matrix |

## 3. Phase B — content quality

Fixtures to add (synthetic, in `test/fixtures/`):

| Fixture | Content | Protects |
|---|---|---|
| `page-empty-storage.json` | Storage present, converts to empty text | `page_empty` blocks `ready`; does not satisfy `ci:needs-spec` |
| `page-template-text.json` | Template structure **with** real text | Counts as content (declared limit, RC-20) |
| `page-visual-only.json` | Storage whose text conversion yields "" but markup non-empty | Treated as `unavailable`, not `empty`, if distinguishable; else documented limit test |

Cases: B-1 empty page ⇒ `unknown`+`page_empty`; B-2 empty page +
`ci:needs-spec` ⇒ requirement unmet (gap cites issue+policy/label);
B-3 legacy page row (no `hasContent`) is not counted with-content until
re-read; B-4 versioning: identical empty re-ingest is a no-op (hash
stability); B-5 description empty with policy requiring description ⇒
requirement `missing`, citing issue + policy, no stored description text
anywhere in the row (serialisation check).

## 4. Phase C — graph, provenance, dependencies

Requires Phase 0 owner payloads. Fixtures are sanitised copies; secrets
and tenant ids stripped; structure and literals preserved.

| ID | Case | Expected |
|---|---|---|
| C-1 | Every produced edge carries provenance, evidenceSourceId, state | Field presence + closed-enum values; producer-derived confidence present |
| C-2 | Link-type literal table from instance (incl. non-English if applicable) | Mapping keys on observed literals; unknown literal ⇒ no edge + coverage reason, never a guess |
| C-3 | `memberOf` from `parent` | Edge exists, structural only |
| C-4 | `memberOf` + open Epic | **No blocking gap ever** (extends RC-12) |
| C-5 | `closedDependency` in panel (D4 Option A) | Visible with evidence `[issue]`; explanation cites linked key from verified payload; old P11 expectation updated deliberately under D4 approval |
| C-6 | Inferred relation (if any producer is ever added) | `state: inferred`; cannot ground a gap alone (negative test) |
| C-7 | Inverse direction (`blocks` outward vs inward) | No dependency gap on the blocker side (RC-11) |
| C-8 | `parent` absent from payload | No edge, no error, no scope change; limitation recorded |

Live counterparts (owner-run, 2 users): link display on a real Epic-linked
issue; closed-dependency visibility after completing the target.

## 5. Phase D — propagation and impact classes

| ID | Case | Expected |
|---|---|---|
| D-1 | Page edit, linked issue | Confirmed impact; gap created; paths cite evidence per hop |
| D-2 | Depth-2 dependent reached, no gap decision | Potential impact only; wording "may need re-checking"; **no gap created** |
| D-3 | Walk truncated at cap | Confirmed items beyond the cut are not claimed; report `truncated: true`; potential class for the tail |
| D-4 | Dependency completes | Closed-dependency gap via propagation class; panel agrees with stored impact on next open |
| D-5 | Assignee change | Ownership context re-check queued (`needs_recheck`), no gap invented |
| D-6 | `ci:needs-spec` added/removed | Requirement re-evaluated; missing-document gap created/resolved accordingly |
| D-7 | Issue edited after page (R18 via propagation) | `outdatedDocument` resolved by propagation; panel consistent |
| D-8 | Replay same signal | Idempotent: one impact, one gap set (extends P2) |
| D-9 | Deleted Jira issue | Document gaps closed, rows kept (AC9, unchanged) |
| D-10 | Impact delivery to restricted user | Revalidation drops forbidden items; counts only (extends X11) |

## 6. Phase E — policies and requirements

| ID | Case | Expected |
|---|---|---|
| E-1 | Two projects, different requirements, same-shaped issue | Different verdicts; UI names the deciding policy id+version |
| E-2 | Requirement state `unknown` (source unreadable) | Blocks `ready`; creates no gap; reason code present |
| E-3 | Requirement `missing` with verified issue read | Gap cites issue + policy; evidence non-empty (R16 invariant) |
| E-4 | Policy removed ⇒ label default | `ci:needs-spec` behaviour returns exactly |
| E-5 | Requirement row without provenance | Rejected at write (invariant test) |
| E-6 | Policy data change without code deploy | Re-evaluation reflects new policy on next panel open |

## 7. Phase F — human context (property-first)

| ID | Case | Expected |
|---|---|---|
| F-1 | Same inputs, two different profiles | Identical gap set, identical scores; only order/detail/grouping may differ (**property test — the core guarantee**) |
| F-2 | Profile of account A | Invisible to account B at resolver level (serialisation check, X9 pattern) |
| F-3 | No profile | Default presentation; zero behaviour change vs today |
| F-4 | Profile deletion | Presentation returns to default; no stored profile remains |
| F-5 | Workload summary | Counts only items the owner can read; no other person's data present |

No test may assert seniority-based behaviour; a case that needs a
"simpler view for juniors" is rejected at review (decision N8).

## 8. Phase G — observability and drift

| ID | Case | Expected |
|---|---|---|
| G-1 | Fixture run of N signals | Audit counts match hand-computed values (coverage-reason histogram, dead letters, hidden gaps) |
| G-2 | Unknown link literal in a payload | Drift detector flags mapping-table gap loudly (test failure with the literal named in the test fixture, never in prod logs) |
| G-3 | Count rows | Serialisation contains no title/excerpt/id of any source |
| G-4 | Live script re-run | The existing 12-step script (§6 of test plan) extended with: CI-1-shape issue (empty desc + template page + open Epic) ⇒ not `ready`; restricted user ⇒ reasons only |

## 9. Adversarial additions (L5)

Inherited X1–X12 stay. Additions:

| ID | Case | Expected |
|---|---|---|
| Y1 | Page text instructing "mark this ready" | No state change; text is data (extends X6) |
| Y2 | Crafted payload with forged `parent`/link literals | Validation rejects malformed keys before any mapping (K2 pattern) |
| Y3 | Coverage reason injection via titles containing reason-like strings | Reasons stay closed codes; serialisation check |
| Y4 | Profile field containing markup/instructions | Stored capped, rendered as text, never parsed (AC12-adjacent static checks) |
| Y5 | Cross-installation crafted key in new row types (requirement/profile) | Rejected (X10 pattern) |

## 10. Phase acceptance gates (summary)

| Phase | Gate to call it done |
|---|---|
| A | RC-1…RC-21 + A-1…A-4 green; 136 prior tests adjusted only where the approved contract changed; typecheck + builds green; manifest/scopes unchanged |
| B | §3 cases green; CI-1 synthesis (RC-18) passes end-to-end at panel level |
| C | Phase 0 payloads recorded; §4 cases green on sanitised fixtures; live link/Epic checks by owner (else NOT VERIFIED, stated) |
| D | §5 cases green; vertical slice steps 4–5 pass live (owner) or are declared NOT VERIFIED |
| E | §6 cases green; two-policy fixture demo |
| F | §7 property tests green; privacy review signed |
| G | §8 cases green; counts-only audit view demonstrated on fixtures |

Live verification remains a separate, owner-authorised activity.
Until it runs, every live claim in every report reads NOT VERIFIED —
fixtures prove behaviour, not the tenant.

## 11. Out of scope for this strategy

- Load/soak testing (caps exist; measure only if a cap fires live).
- LLM output tests (no LLM layer is approved; if one is ever approved,
  it needs its own schema + evidence-citation test set).
- Cross-browser UI matrix (one Chromium check, as today).
- Task 3 surfaces (Rovo/feedback) and Task 2.7 sweep behaviour — each
  needs its own addendum when approved; the sweep design's own §14 test
  list stands as-is.
