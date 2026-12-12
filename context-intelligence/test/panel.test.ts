/**
 * Delivery tests for rules P5, P11 and P4 (steps 2.5 and 2.6).
 * A stored gap is shown only when this user proved every evidence source.
 * A source the user may not read leaves no trace in the response.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ingestConfluencePage,
  ingestJiraIssue,
  missingPageRecord,
  type IngestContext,
} from "../src/core/ingest.ts";
import { runRules, type RuleContext } from "../src/core/rules.ts";
import { buildIssueContextResponse, degradedResponse } from "../src/core/panel.ts";
import type { ContextGap, SourceRecord } from "../src/core/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const context: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: "2026-12-10T09:00:00.000Z",
  actor: "user",
  accountId: "acct-anna",
};
const CHECKED = "2026-12-10T09:00:00.000Z";

function setup() {
  const issueIngest = ingestJiraIssue(
    { issue: readJson("jira-issue-basic.json"), remoteLinks: readJson("jira-remote-links.json") },
    context,
  );
  const pageIngest = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(issueIngest && pageIngest);
  const ruleContext: RuleContext = {
    issue: issueIngest.record,
    labels: issueIngest.labels,
    issueType: issueIngest.issueType,
    pageRefs: issueIngest.pageRefs,
    pages: [{ record: pageIngest.record, access: "readable" }],
    linkedIssues: issueIngest.links,
    detectedAt: CHECKED,
  };
  const gaps: ContextGap[] = runRules(ruleContext);
  return { issue: issueIngest.record, page: pageIngest.record, gaps, ruleContext };
}

function responseWith(input: {
  issue: SourceRecord;
  pages: SourceRecord[];
  gaps: ContextGap[];
  verified: string[];
  unreadable?: number;
})
{
  return buildIssueContextResponse({
    issue: input.issue,
    pages: input.pages,
    gaps: input.gaps,
    coverage: {
      issueRead: 1,
      pagesWithContent: input.pages.filter(
        (page) => page.bodyState === "present" && page.hasContent === true,
      ).length,
      pagesEmpty: input.pages.filter(
        (page) => page.bodyState === "present" && page.hasContent !== true,
      ).length,
      pagesBodyUnavailable: input.pages.filter(
        (page) => page.bodyState === "bodyUnavailable",
      ).length,
      pagesNotFound: 0,
      pagesForbidden: 0,
      pagesUnreadable: input.unreadable ?? 0,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    verifiedSourceIds: new Set(input.verified),
    checkedAt: CHECKED,
    cloudId: "cloud-1",
  });
}

test("P11: a gap is shown only if every evidence source was verified", () => {
  const { issue, page, gaps } = setup();
  const response = responseWith({ issue, pages: [page], gaps, verified: [issue.id, page.id] });

  // `closedDependency` cites PROJ-40, which this request did not read, so P11
  // hides it and counts it.
  assert.deepEqual(response.gaps.map((gap) => gap.ruleId), ["outdatedDocument"]);
    assert.equal(response.hiddenGapCount, 1);
  assert.equal(response.assessment?.state, "needs_attention");
  assert.equal(response.assessment?.detection, "gaps_found");
  assert.equal(response.assessment?.gapIds.length, 1);
});

test("P5: evidence carries user-read title and excerpt only", () => {
  const { issue, page, gaps } = setup();
  const response = responseWith({ issue, pages: [page], gaps, verified: [issue.id, page.id] });
  const outdated = response.gaps.find((gap) => gap.ruleId === "outdatedDocument");
  assert.ok(outdated);
  const pageEvidence = outdated.evidence.find((item) => item.sourceId === page.id);
  assert.equal(pageEvidence?.title, "Payments spec");
  assert.match(pageEvidence?.excerpt ?? "", /Retry three times/);
  assert.equal(pageEvidence?.sourceUpdatedAt, "2026-12-09T10:04:00.000Z");
});

test("AC6: a user without page access sees a count, no page data", () => {
  const { issue, gaps } = setup();
  const response = responseWith({ issue, pages: [], gaps, verified: [issue.id], unreadable: 1 });

  const serialised = JSON.stringify(response);
  assert.equal(serialised.includes("Retry three times"), false);
  assert.equal(serialised.includes("Payments spec"), false);
  assert.equal(serialised.includes("12345"), false);
  assert.equal(response.gaps.length, 0);
  assert.ok(response.hiddenGapCount >= 1);
  assert.ok(response.suppressedEvidenceCount >= 2);
});

test("a forbidden page makes no gap and leaves no id or url", () => {
  const { issue, page, ruleContext } = setup();
  const forbidden: RuleContext = {
    ...ruleContext,
    pages: [{ record: { ...page, title: null, excerpt: null }, access: "forbidden" }],
  };
  const gaps = runRules(forbidden);
  const response = responseWith({
    issue,
    pages: [],
    gaps,
    verified: [issue.id],
    unreadable: 1,
  });

  assert.equal(response.gaps.some((gap) => gap.ruleId === "brokenLink"), false);
  const serialised = JSON.stringify(response);
  assert.equal(serialised.includes("page:12345"), false);
  assert.equal(serialised.includes("Payments"), false);
});

test("a page that answered 404 is a broken link, and only the issue is evidence", () => {
  const { issue, ruleContext } = setup();
  const missing = missingPageRecord("67890", "https://team.atlassian.net/wiki/pages/67890", "cloud-1", CHECKED);
  const gaps = runRules({
    ...ruleContext,
    pages: [...ruleContext.pages, { record: missing, access: "notFound" }],
  });
  const response = responseWith({ issue, pages: [], gaps, verified: [issue.id] });
  const broken = response.gaps.find((gap) => gap.ruleId === "brokenLink");
  assert.ok(broken);
  assert.deepEqual(
    broken.evidence.map((item) => item.sourceId),
    [issue.id],
  );
});

test("a permission revoked after ingestion removes the earlier gap", () => {
  const { issue, page, gaps } = setup();
  // First request: the user could read the page.
  const before = responseWith({ issue, pages: [page], gaps, verified: [issue.id, page.id] });
  assert.ok(before.gaps.some((gap) => gap.ruleId === "outdatedDocument"));

  // Second request: the same stored gap, but the page is now forbidden.
  const after = responseWith({ issue, pages: [], gaps, verified: [issue.id], unreadable: 1 });
  assert.equal(after.gaps.some((gap) => gap.ruleId === "outdatedDocument"), false);
  assert.equal(JSON.stringify(after).includes(page.id), false);
});

test("evidence that becomes inaccessible between assessment and delivery is suppressed", () => {
  const { issue, page, gaps } = setup();
  const gap = gaps.find((item) => item.ruleId === "outdatedDocument");
  assert.ok(gap);
  // The gap was assessed while the page was readable. Delivery cannot verify it.
  const delivered = responseWith({ issue, pages: [], gaps, verified: [issue.id], unreadable: 1 });
  assert.equal(delivered.gaps.length, 0);
  assert.equal(delivered.suppressedEvidenceCount, gaps.reduce((sum, item) => sum + item.evidenceIds.length, 0));
});

test("L6: a section gap cites verified block hashes and shows its section", () => {
  const { issue, page } = setup();
  const sectionGap: ContextGap = {
    id: "gap:jira:PROJ-42:requirementChange:abc",
    cloudId: "cloud-1",
    workItemId: issue.id,
    gapType: "outdatedDocument",
    severity: "high",
    evidenceIds: [issue.id, "page:12345#a1b2c3d4e5f6a7b8"],
    evidenceClass: "confirmed",
    ruleId: "requirementChange",
    ruleVersion: "v1",
    explanation: "Section changed",
    detectedAt: CHECKED,
    sectionId: "sec:1",
    headingPath: ["Acceptance criteria"],
    changeKind: "requirementChanged",
  };

  const shown = responseWith({
    issue,
    pages: [page],
    gaps: [sectionGap],
    verified: [issue.id, page.id],
  });
  assert.equal(shown.gaps.length, 1);
  assert.deepEqual(shown.gaps[0]?.blockEvidenceIds, ["page:12345#a1b2c3d4e5f6a7b8"]);
  assert.deepEqual(shown.gaps[0]?.section, {
    sectionId: "sec:1",
    headingPath: ["Acceptance criteria"],
    changeKind: "requirementChanged",
  });
  assert.equal(shown.suppressedEvidenceCount, 0);

  // Without the page read, the block hash is not verified and the gap hides.
  const hidden = responseWith({ issue, pages: [], gaps: [sectionGap], verified: [issue.id] });
  assert.equal(hidden.gaps.length, 0);
  assert.equal(hidden.hiddenGapCount, 1);
  assert.equal(hidden.suppressedEvidenceCount, 2);
  assert.equal(JSON.stringify(hidden).includes("a1b2c3d4e5f6a7b8"), false);
});

test("a ready issue shows no gaps and a full score", () => {
  const { issue, page } = setup();
  const response = buildIssueContextResponse({
    issue,
    pages: [page],
    gaps: [],
    coverage: {
      issueRead: 1,
      pagesWithContent: 1,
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
    verifiedSourceIds: new Set([issue.id, page.id]),
    checkedAt: CHECKED,
    cloudId: "cloud-1",
  });
  assert.equal(response.assessment?.state, "ready");
  assert.equal(response.assessment?.detection, "no_gaps");
  assert.equal(response.assessment?.score, 1);
  assert.deepEqual(response.gaps, []);
  assert.equal(response.issue?.key, "PROJ-42");
});

test("no issue gives an empty, honest response", () => {
  const response = buildIssueContextResponse({
    issue: null,
    pages: [],
    gaps: [],
    coverage: {
      issueRead: 0,
      pagesWithContent: 0,
      pagesEmpty: 0,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 0,
      pagesUnreadable: 1,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    verifiedSourceIds: new Set<string>(),
    checkedAt: CHECKED,
    cloudId: "cloud-1",
    degradedReason: "Not readable",
    errorCode: "FORBIDDEN",
    httpStatus: 403,
  });
  assert.equal(response.issue, null);
  assert.equal(response.assessment, null);
  assert.equal(response.degradedReason, "Not readable");
  assert.equal(response.errorCode, "FORBIDDEN");
  assert.equal(response.httpStatus, 403);
});

test("a degraded response makes no claim and keeps the error code", () => {
  const response = degradedResponse(CHECKED, "Jira did not answer. Try again later.", {
    code: "UPSTREAM_UNAVAILABLE",
    httpStatus: 503,
    lastCheckedAt: "2026-12-09T09:00:00.000Z",
  });
  assert.equal(response.assessment, null);
  assert.deepEqual(response.gaps, []);
  assert.equal(response.coverage.pagesUnreadable, 1);
  assert.equal(response.lastCheckedAt, "2026-12-09T09:00:00.000Z");
});

test("a stored null title never becomes a page title", () => {
  const { issue, page, gaps } = setup();
  const appReadPage: SourceRecord = { ...page, title: null, excerpt: null, textOwnerAccountId: null };
  const response = responseWith({ issue, pages: [appReadPage], gaps, verified: [issue.id, appReadPage.id] });
  const evidence = response.gaps.flatMap((gap) => gap.evidence);
  const pageEvidence = evidence.find((item) => item.sourceId === appReadPage.id);
  assert.equal(pageEvidence?.title, null);
  assert.equal(pageEvidence?.excerpt, null);
});

// --- Panel-level expectedEvidencePresent derivation (H-2, D6) ---
// These call buildIssueContextResponse with needsSpec only; the function
// itself derives expectedEvidencePresent from the pages. Nothing is
// hand-passed as expectedEvidencePresent.

function specResponse(input: { pages: SourceRecord[]; needsSpec: boolean }) {
  const { issue } = setup();
  return buildIssueContextResponse({
    issue,
    pages: input.pages,
    gaps: [],
    coverage: {
      issueRead: 1,
      pagesWithContent: input.pages.filter((p) => p.hasContent === true).length,
      pagesEmpty: input.pages.filter((p) => p.hasContent === false).length,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 0,
      pagesUnreadable: 0,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    verifiedSourceIds: new Set([issue.id, ...input.pages.map((p) => p.id)]),
    checkedAt: CHECKED,
    cloudId: "cloud-1",
    needsSpec: input.needsSpec,
  });
}

test("panel derivation: needs-spec with a useful page can be ready", () => {
  const { page } = setup();
  const response = specResponse({ pages: [page], needsSpec: true });
  assert.equal(response.assessment?.state, "ready");
});

test("panel derivation: needs-spec with only an empty page blocks ready", () => {
  const empty = ingestConfluencePage(readJson("page-empty-storage.json"), context);
  assert.ok(empty);
  const response = specResponse({ pages: [empty.record], needsSpec: true });
  assert.equal(response.assessment?.state, "unknown");
  assert.ok(response.assessment?.coverageReasons.includes("insufficient_evidence"));
  assert.ok(response.assessment?.coverageReasons.includes("page_empty"));
});

test("panel derivation: needs-spec with no page blocks ready", () => {
  const response = specResponse({ pages: [], needsSpec: true });
  assert.equal(response.assessment?.state, "unknown");
  assert.ok(response.assessment?.coverageReasons.includes("insufficient_evidence"));
});

test("panel derivation: without needs-spec, no page is required", () => {
  const response = specResponse({ pages: [], needsSpec: false });
  assert.equal(response.assessment?.state, "ready");
});

test("panel derivation: needs-spec with a legacy page of unknown content blocks ready", () => {
  const { page } = setup();
  const legacy: SourceRecord = { ...page };
  delete legacy.hasContent;
  const response = specResponse({ pages: [legacy], needsSpec: true });
  // hasUsefulContent requires hasContent === true, so an unknown-content
  // page does not satisfy the policy: ready is blocked.
  assert.equal(response.assessment?.state, "unknown");
});
