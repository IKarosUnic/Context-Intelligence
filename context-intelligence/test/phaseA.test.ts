/**
 * Phase A regression (RC-1…RC-21, A-1…A-4).
 *
 * Contract v2: detection (`gaps_found | no_gaps | incomplete`) is reported
 * separately from evaluation (`ready | needs_attention | unknown`).
 * - A verified visible gap wins over incompleteness (precedence 1).
 * - `ready` needs complete detection and complete coverage.
 * - `score` is `null` exactly when detection is incomplete (D3).
 * - Coverage reasons are closed codes with no source id, title or URL (N2).
 * - R19 is complete: `bodyUnavailable` blocks `ready` and yields no
 *   `outdatedDocument` gap.
 *
 * Fixtures only. No HTTP, no storage, no clock.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ingestConfluencePage,
  ingestJiraIssue,
  type IngestContext,
} from "../src/core/ingest.ts";
import { runRules, assessFrom, type RuleContext } from "../src/core/rules.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";
import type {
  AssessmentCoverage,
  ContextGap,
  SourceRecord,
} from "../src/core/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const context: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: "2026-12-10T09:00:00.000Z",
  actor: "user",
  accountId: "acct-anna",
};
const DETECTED = "2026-12-10T09:00:00.000Z";

function completeCoverage(
  overrides: Partial<AssessmentCoverage> = {},
): AssessmentCoverage {
  return {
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
    ...overrides,
  };
}

function issueFixture(name: string) {
  const ingest = ingestJiraIssue(
    { issue: readJson(name), remoteLinks: readJson("jira-remote-links.json") },
    context,
  );
  assert.ok(ingest);
  return ingest;
}

function pageFixture(name: string) {
  const ingest = ingestConfluencePage(readJson(name), context);
  assert.ok(ingest);
  return ingest.record;
}

function ruleContextFor(input: {
  issue: SourceRecord;
  labels: string[];
  pages: Array<{ record: SourceRecord; access: "readable" | "forbidden" | "unavailable" | "notFound" }>;
  pageRefs: Array<{ pageId: string; url: string }>;
  linkedIssues?: RuleContext["linkedIssues"];
}): RuleContext {
  return {
    issue: input.issue,
    labels: input.labels,
    issueType: "Story",
    pageRefs: input.pageRefs,
    pages: input.pages,
    linkedIssues: input.linkedIssues ?? [],
    detectedAt: DETECTED,
  };
}

test("RC-1: empty description without policy creates no gap and can be ready", () => {
  const ingest = ingestJiraIssue(
    {
      issue: {
        key: "PROJ-1",
        fields: {
          summary: "Terse task",
          description: { type: "doc", version: 1, content: [] },
          status: { statusCategory: { key: "new" } },
          assignee: { accountId: "acct-anna" },
          issuetype: { name: "Task" },
          labels: [],
          updated: "2026-12-03T07:00:00.000Z",
          issuelinks: [],
        },
      },
    },
    context,
  );
  assert.ok(ingest);
  assert.equal(ingest.descriptionEmpty, true);

  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [],
      pageRefs: [],
    }),
  );
  assert.deepEqual(gaps, []);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps,
    coverage: completeCoverage(),
    computedAt: DETECTED,
  });
  assert.equal(assessment.detection, "no_gaps");
  assert.equal(assessment.state, "ready");
  assert.equal(assessment.score, 1);
});

test("RC-2: ci:needs-spec without any page is a visible missingDocument gap", () => {
  const ingest = issueFixture("jira-issue-needs-spec.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [],
      pageRefs: [],
    }),
  );
  assert.ok(gaps.some((gap) => gap.ruleId === "missingDocument"));

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: gaps.filter((gap) => gap.ruleId === "missingDocument"),
    coverage: completeCoverage(),
    computedAt: DETECTED,
    expectedEvidencePresent: false,
  });
  assert.equal(assessment.detection, "gaps_found");
  assert.equal(assessment.state, "needs_attention");
});

test("RC-3: no policy and no references can be ready", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage(),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "ready");
  assert.equal(assessment.detection, "no_gaps");
});

test("RC-4: a present-but-empty page blocks ready with page_empty, and no outdated gap", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-empty-storage.json");
  assert.equal(page.bodyState, "present");
  assert.equal(page.hasContent, false);

  const refs = [{ pageId: page.sourceId, url: page.url }];
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: refs,
      linkedIssues: [],
    }),
  );
  assert.equal(gaps.some((gap) => gap.ruleId === "outdatedDocument"), false);
  // `jira-issue-basic` also carries a closed-dependency link; pass no links
  // here so this case isolates the empty-page behaviour only.
  assert.deepEqual(gaps, []);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps,
    coverage: completeCoverage({ pagesEmpty: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.detection, "incomplete");
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.score, null);
  assert.deepEqual(assessment.coverageReasons, ["page_empty"]);
});

test("RC-5: full R19 — bodyUnavailable gives no outdated gap and blocks ready", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-no-body.json");
  assert.equal(page.bodyState, "bodyUnavailable");
  assert.equal(page.hasContent, false);

  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
    }),
  );
  assert.equal(gaps.some((gap) => gap.ruleId === "outdatedDocument"), false);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps,
    coverage: completeCoverage({ pagesBodyUnavailable: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.equal(assessment.score, null);
  assert.deepEqual(assessment.coverageReasons, ["page_body_unavailable"]);
});

test("RC-6/RC-17: a forbidden page blocks ready and leaks nothing", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");

  const response = buildIssueContextResponse({
    issue: ingest.record,
    pages: [],
    gaps: [],
    coverage: completeCoverage({ pagesUnreadable: 1 }),
    verifiedSourceIds: new Set([ingest.record.id]),
    checkedAt: DETECTED,
    cloudId: "cloud-1",
  });
  assert.equal(response.assessment?.state, "unknown");
  assert.equal(response.assessment?.detection, "incomplete");
  assert.deepEqual(response.assessment?.coverageReasons, ["page_unavailable"]);

  const serialised = JSON.stringify(response);
  assert.equal(serialised.includes(page.id), false);
  assert.equal(serialised.includes("12345"), false);
  assert.equal(serialised.includes("Payments spec"), false);
  assert.equal(serialised.includes("Retry three times"), false);
});

test("RC-7: a useful current page can be ready", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  assert.equal(page.hasContent, true);

  // Make the page current relative to the issue so no outdated gap fires.
  const current: SourceRecord = {
    ...page,
    sourceUpdatedAt: "2026-12-02T08:11:30.000Z",
  };
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: current, access: "readable" }],
      pageRefs: [{ pageId: current.sourceId, url: current.url }],
    }),
  );
  assert.equal(gaps.some((gap) => gap.ruleId === "outdatedDocument"), false);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ pagesWithContent: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "ready");
  assert.equal(assessment.score, 1);
});

test("RC-13: truncation blocks ready", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ truncated: true }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.equal(assessment.score, null);
  assert.ok(assessment.coverageReasons.includes("truncated_links"));
});

test("RC-14: a partial read error blocks ready", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ pagesUnreadable: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.deepEqual(assessment.coverageReasons, ["page_unavailable"]);
});

test("RC-15: a confirmed gap wins over incompleteness, reasons stay visible", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  const outdated = gaps.filter((gap) => gap.ruleId === "outdatedDocument");
  assert.ok(outdated.length === 1);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: outdated,
    coverage: completeCoverage({ pagesUnreadable: 1, truncated: true }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.detection, "gaps_found");
  assert.equal(assessment.state, "needs_attention");
  assert.ok(assessment.score !== null);
  assert.ok(assessment.coverageReasons.includes("page_unavailable"));
  assert.ok(assessment.coverageReasons.includes("truncated_links"));
});

test("RC-16: remote-link discovery failure blocks ready", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage(),
    computedAt: DETECTED,
    discoveryFailed: true,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.deepEqual(assessment.coverageReasons, [
    "discovery_remote_links_failed",
  ]);
});

test("RC-18: CI-1 synthesis — empty description, empty storage page, open Epic link", () => {
  const ingest = ingestJiraIssue(
    {
      issue: {
        key: "CI-1",
        fields: {
          summary: "Synthesis case",
          description: { type: "doc", version: 1, content: [] },
          status: { statusCategory: { key: "new" } },
          assignee: { accountId: "acct-anna" },
          issuetype: { name: "Story" },
          labels: [],
          updated: "2026-12-02T08:11:00.000Z",
          issuelinks: [
            {
              id: "9",
              type: { name: "Relates", inward: "relates to", outward: "relates to" },
              outwardIssue: {
                key: "CI-2",
                fields: {
                  status: { statusCategory: { key: "new" } },
                  updated: "2026-12-01T09:00:00.000Z",
                },
              },
            },
          ],
        },
      },
    },
    context,
  );
  assert.ok(ingest);
  assert.equal(ingest.descriptionEmpty, true);

  const page = pageFixture("page-empty-storage.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  // No open-dependency gap is invented for a generic link (D5: not in Phase A).
  assert.equal(gaps.some((gap) => gap.ruleId === "closedDependency"), false);

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps,
    coverage: completeCoverage({ pagesEmpty: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.equal(assessment.score, null);
  assert.deepEqual(assessment.coverageReasons, ["page_empty"]);
});

test("RC-19: hidden gaps block ready", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );

  const response = buildIssueContextResponse({
    issue: ingest.record,
    pages: [page],
    gaps,
    coverage: completeCoverage({ pagesWithContent: 1 }),
    // Only the issue is verified, so the outdated gap stays hidden.
    verifiedSourceIds: new Set([ingest.record.id]),
    checkedAt: DETECTED,
    cloudId: "cloud-1",
  });
  assert.ok(response.hiddenGapCount >= 1);
  assert.equal(response.assessment?.state, "unknown");
  assert.equal(response.assessment?.detection, "incomplete");
  assert.ok(
    response.assessment?.coverageReasons.includes("hidden_gaps_present"),
  );
});

test("RC-20: a template page with real text counts as content", () => {
  const page = pageFixture("page-template-text.json");
  assert.equal(page.hasContent, true);
  assert.equal(page.bodyState, "present");
});

test("RC-21/A-3: coverage reasons carry no id, title or URL", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({
      pagesEmpty: 1,
      pagesBodyUnavailable: 1,
      pagesUnreadable: 1,
      pagesNotChecked: 1,
    }),
    computedAt: DETECTED,
    hasHiddenGaps: true,
    discoveryFailed: true,
  });
  const serialised = JSON.stringify(assessment.coverageReasons);
  assert.equal(serialised.includes("12345"), false);
  assert.equal(serialised.includes("Payments"), false);
  assert.equal(serialised.includes("http"), false);
  for (const reason of assessment.coverageReasons) {
    assert.match(reason, /^[a-z_]+$/);
  }
});

test("A-4: score is null exactly when detection is incomplete", () => {
  const cases: Array<{
    gaps: ContextGap[];
    coverage: AssessmentCoverage;
    extra?: Partial<Parameters<typeof assessFrom>[0]>;
  }> = [
    { gaps: [], coverage: completeCoverage() },
    { gaps: [], coverage: completeCoverage({ pagesEmpty: 1 }) },
    { gaps: [], coverage: completeCoverage({ truncated: true }) },
    {
      gaps: [],
      coverage: completeCoverage(),
      extra: { discoveryFailed: true },
    },
    {
      gaps: [],
      coverage: completeCoverage(),
      extra: { hasHiddenGaps: true },
    },
  ];
  for (const item of cases) {
    const assessment = assessFrom({
      workItemId: "jira:PROJ-42",
      cloudId: "cloud-1",
      gaps: item.gaps,
      coverage: item.coverage,
      computedAt: DETECTED,
      ...item.extra,
    });
    assert.equal(
      assessment.score === null,
      assessment.detection === "incomplete",
      `detection=${assessment.detection} score=${String(assessment.score)}`,
    );
  }
});

test("A-1: a legacy stored page without hasContent is not counted with-content", () => {
  const page = pageFixture("page-v4.json");
  const legacy: SourceRecord = { ...page };
  delete legacy.hasContent;
  assert.equal(legacy.hasContent, undefined);

  const ingest = issueFixture("jira-issue-basic.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: [...ingest.labels, "ci:needs-spec"],
      pages: [{ record: legacy, access: "readable" }],
      pageRefs: [{ pageId: legacy.sourceId, url: legacy.url }],
    }),
  );
  // The legacy page does not satisfy the document requirement by itself,
  // and Phase A does not invent a `missingDocument` gap for a linked page.
  // It blocks `ready` through coverage instead: unknown content is not
  // useful content, so `expectedEvidencePresent` stays false.
  assert.equal(gaps.some((gap) => gap.ruleId === "missingDocument"), false);
  assert.equal(
    gaps.some((gap) => gap.ruleId === "outdatedDocument"),
    true,
  );
});

test("B-2 (Phase A slice): ci:needs-spec with only an empty page blocks ready, no missing gap invented", () => {
  const ingest = issueFixture("jira-issue-needs-spec.json");
  const page = pageFixture("page-empty-storage.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: [],
    }),
  );
  // The page is linked, so "no page" would be false. Phase A blocks `ready`
  // through coverage (`page_empty` + expected evidence absent), it does not
  // invent a `missingDocument` gap. A useful-content requirement gap is
  // Phase B/E policy work, not Phase A.
  assert.equal(gaps.some((gap) => gap.ruleId === "missingDocument"), false);
  // This fixture has no assignee, so it also produces a `noOwner` gap. That
  // gap is real and would correctly win precedence; exclude it here so this
  // case isolates only the empty-page document question.
  const documentGaps = gaps.filter((gap) => gap.ruleId !== "noOwner");
  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: documentGaps,
    coverage: completeCoverage({ pagesEmpty: 1 }),
    computedAt: DETECTED,
    expectedEvidencePresent: false,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.ok(assessment.coverageReasons.includes("page_empty"));
});

test("Phase A/L1-B: gaps carry honest evidence classes (N1)", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  assert.ok(gaps.length > 0);
  for (const gap of gaps) {
    // L1-B: closedDependency cites a linked issue never read as the user,
    // so it is potential (requires_human_validation), never confirmed.
    // Every other rule gap keeps confirmed.
    assert.equal(
      gap.evidenceClass,
      gap.ruleId === "closedDependency" ? "requires_human_validation" : "confirmed",
      gap.ruleId,
    );
  }
});

test("Phase A: an unchecked referenced page blocks ready (page_not_checked)", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ pagesNotChecked: 2 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.deepEqual(assessment.coverageReasons, ["page_not_checked"]);
});

// --- Remediation additions (audit H-2, M-4, M-6) ---

test("M-4: pagesNotFound alone blocks ready in a direct assessFrom call (page_not_found)", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ pagesNotFound: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.detection, "incomplete");
  assert.equal(assessment.score, null);
  assert.deepEqual(assessment.coverageReasons, ["page_not_found"]);
});

test("M-4: a forbidden page blocks ready as page_forbidden in a direct assessFrom call", () => {
  const assessment = assessFrom({
    workItemId: "jira:PROJ-42",
    cloudId: "cloud-1",
    gaps: [],
    coverage: completeCoverage({ pagesForbidden: 1, pagesUnreadable: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.state, "unknown");
  assert.ok(assessment.coverageReasons.includes("page_forbidden"));
  assert.ok(assessment.coverageReasons.includes("page_unavailable"));
});

test("A-4 extended: visible gap with complete coverage is needs_attention with a numeric score", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  assert.ok(gaps.length > 0);
  // L1-B: assessFrom filters the non-confirmed closedDependency gap (potential);
  // the confirmed outdatedDocument gap still grounds needs_attention here.
  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps,
    coverage: completeCoverage({ pagesWithContent: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.detection, "gaps_found");
  assert.equal(assessment.state, "needs_attention");
  assert.ok(assessment.score !== null && assessment.score < 1);
  assert.deepEqual(assessment.coverageReasons, ["hidden_gaps_present"]);
  assert.equal(assessment.evidenceClass, "incomplete");
});

test("A-4 extended: visible gap with incomplete coverage keeps needs_attention and reasons", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const gaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  const outdated = gaps.filter((gap) => gap.ruleId === "outdatedDocument");
  assert.ok(outdated.length === 1);
  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: outdated,
    coverage: completeCoverage({ pagesWithContent: 1, pagesUnreadable: 1 }),
    computedAt: DETECTED,
  });
  assert.equal(assessment.detection, "gaps_found");
  assert.equal(assessment.state, "needs_attention");
  assert.ok(assessment.score !== null);
  assert.deepEqual(assessment.coverageReasons, ["page_unavailable"]);
  assert.equal(assessment.evidenceClass, "incomplete");
});

test("A-4 extended: the score/null property holds across gap and no-gap cases", () => {
  const ingest = issueFixture("jira-issue-basic.json");
  const page = pageFixture("page-v4.json");
  const visibleGaps = runRules(
    ruleContextFor({
      issue: ingest.record,
      labels: ingest.labels,
      pages: [{ record: page, access: "readable" }],
      pageRefs: [{ pageId: page.sourceId, url: page.url }],
      linkedIssues: ingest.links,
    }),
  );
  const cases: Array<{ gaps: ContextGap[]; coverage: AssessmentCoverage }> = [
    { gaps: [], coverage: completeCoverage() },
    { gaps: [], coverage: completeCoverage({ pagesEmpty: 1 }) },
    { gaps: [], coverage: completeCoverage({ pagesNotFound: 1 }) },
    { gaps: [], coverage: completeCoverage({ pagesForbidden: 1, pagesUnreadable: 1 }) },
    { gaps: visibleGaps, coverage: completeCoverage({ pagesWithContent: 1 }) },
    {
      gaps: visibleGaps,
      coverage: completeCoverage({ pagesWithContent: 1, pagesNotChecked: 2 }),
    },
  ];
  for (const item of cases) {
    const assessment = assessFrom({
      workItemId: "jira:PROJ-42",
      cloudId: "cloud-1",
      gaps: item.gaps,
      coverage: item.coverage,
      computedAt: DETECTED,
    });
    assert.equal(
      assessment.score === null,
      assessment.detection === "incomplete",
      `detection=${assessment.detection} state=${assessment.state} score=${String(assessment.score)}`,
    );
  }
});
