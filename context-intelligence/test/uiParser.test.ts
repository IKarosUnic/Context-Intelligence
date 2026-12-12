/**
 * Direct tests of the browser parser (findings H-1, M-3, M-7).
 *
 * The parser module imports `@forge/bridge` at module load; importing it in
 * Node normally fails with the tunnel connection error. This test uses a
 * Node module-resolution hook (--import ./test/support/bridgeStubLoader.mjs)
 * registered from within this file before the dynamic import below.
 *
 * Contract under test:
 * - Only three (state, detection, score) combinations are valid v2:
 *     needs_attention/gaps_found (numeric score)
 *     ready/no_gaps (score 1, no coverage reasons)
 *     unknown/incomplete (score null)
 * - Everything else degrades to unknown/incomplete/null. In particular a
 *   legacy v1 `ready` without a detection field never renders "Ready".
 * - Legacy `gapsFound` dual-reads to needs_attention (D2), but only as a
 *   gap state; it never upgrades anything to ready.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./support/bridgeStubLoader.mjs", import.meta.url);

const { parseIssueContext } = await import(
  "../static/main-custom-ui/src/shared/context.ts"
);

const CHECKED = "2026-12-10T09:00:00.000Z";

function payload(assessment: Record<string, unknown> | null) {
  return {
    issue: { key: "PROJ-42", summary: "T", url: "https://x/browse/PROJ-42", updatedAt: CHECKED },
    assessment,
    gaps: [],
    hiddenGapCount: 0,
    suppressedEvidenceCount: 0,
    coverage: {
      issueRead: 1,
      pagesWithContent: 0,
      pagesEmpty: 0,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 0,
      pagesUnreadable: 0,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    identityMode: "asUser",
    checkedAt: CHECKED,
    lastCheckedAt: null,
  };
}

function parsed(assessment: Record<string, unknown> | null) {
  return parseIssueContext(payload(assessment)).assessment;
}

test("H-1: legacy ready without detection degrades to unknown, never Ready", () => {
  const a = parsed({ state: "ready", score: 1, computedAt: CHECKED, ruleVersion: "v1" });
  assert.ok(a);
  assert.equal(a.state, "unknown");
  assert.equal(a.detection, "incomplete");
  assert.equal(a.score, null);
});

test("H-1: ready with incomplete detection is contradictory and degrades", () => {
  const a = parsed({
    state: "ready",
    detection: "incomplete",
    score: 1,
    coverageReasons: ["page_empty"],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "unknown");
  assert.equal(a.score, null);
});

test("H-1: ready requires detection=no_gaps, score 1 and no reasons", () => {
  const cases: Array<Record<string, unknown>> = [
    { state: "ready", detection: "no_gaps", score: 0.8, coverageReasons: [], computedAt: CHECKED, ruleVersion: "v1" },
    { state: "ready", detection: "no_gaps", score: 1, coverageReasons: ["page_empty"], computedAt: CHECKED, ruleVersion: "v1" },
    { state: "ready", detection: "no_gaps", score: null, coverageReasons: [], computedAt: CHECKED, ruleVersion: "v1" },
  ];
  for (const c of cases) {
    const a = parsed(c);
    assert.ok(a);
    assert.equal(a.state, "unknown", JSON.stringify(c));
  }
});

test("valid v2 ready passes through", () => {
  const a = parsed({
    state: "ready",
    detection: "no_gaps",
    score: 1,
    coverageReasons: [],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "ready");
  assert.equal(a.detection, "no_gaps");
  assert.equal(a.score, 1);
});

test("M-3: needs_attention with no_gaps detection degrades to unknown", () => {
  const a = parsed({
    state: "needs_attention",
    detection: "no_gaps",
    score: 0.8,
    coverageReasons: [],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "unknown");
  assert.equal(a.detection, "incomplete");
});

test("M-3: unknown with a numeric score drops the score", () => {
  const a = parsed({
    state: "unknown",
    detection: "incomplete",
    score: 0.5,
    coverageReasons: ["page_empty"],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "unknown");
  assert.equal(a.score, null);
});

test("M-3: valid needs_attention/gaps_found keeps its numeric score", () => {
  const a = parsed({
    state: "needs_attention",
    detection: "gaps_found",
    score: 0.65,
    coverageReasons: ["page_empty"],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "needs_attention");
  assert.equal(a.detection, "gaps_found");
  assert.equal(a.score, 0.65);
});

test("D2: legacy gapsFound dual-reads to needs_attention", () => {
  const a = parsed({
    state: "gapsFound",
    score: 0.8,
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "needs_attention");
  assert.equal(a.detection, "gaps_found");
});

test("L6: a section gap keeps its heading path and verified block ids", () => {
  const view = parseIssueContext({
    ...payload({
      state: "needs_attention",
      detection: "gaps_found",
      score: 0.65,
      coverageReasons: [],
      computedAt: CHECKED,
      ruleVersion: "v1",
    }),
    gaps: [
      {
        id: "gap:1",
        gapType: "outdatedDocument",
        severity: "high",
        explanation: "Section changed",
        ruleId: "requirementChange",
        ruleVersion: "v1",
        detectedAt: CHECKED,
        evidence: [],
        blockEvidenceIds: ["page:12345#a1b2c3d4e5f6a7b8", "not-a-block"],
        section: {
          sectionId: "sec:1",
          headingPath: ["Acceptance criteria"],
          changeKind: "requirementChanged",
        },
      },
    ],
  });
  assert.equal(view.gaps.length, 1);
  assert.deepEqual(view.gaps[0]?.blockEvidenceIds, ["page:12345#a1b2c3d4e5f6a7b8"]);
  assert.deepEqual(view.gaps[0]?.section, {
    sectionId: "sec:1",
    headingPath: ["Acceptance criteria"],
    changeKind: "requirementChanged",
  });
});

test("L6: a gap with no evidence at all is dropped, never rendered empty", () => {
  const view = parseIssueContext({
    ...payload(null),
    gaps: [
      {
        id: "gap:empty",
        gapType: "outdatedDocument",
        severity: "high",
        explanation: "x",
        ruleId: "requirementChange",
        ruleVersion: "v1",
        detectedAt: CHECKED,
        evidence: [],
      },
    ],
  });
  assert.equal(view.gaps.length, 0);
});

test("M-3: unknown state strings never render as ready", () => {
  const a = parsed({
    state: "something-else",
    detection: "no_gaps",
    score: 1,
    coverageReasons: [],
    computedAt: CHECKED,
    ruleVersion: "v1",
  });
  assert.ok(a);
  assert.equal(a.state, "unknown");
});
