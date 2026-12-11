/**
 * L1 block tests (L1-A description state, L1-B closedDependency honesty,
 * L1-C Confluence status/subtype preservation, L1-D exact link literals).
 * Fixtures and inline payloads only. No HTTP, no Forge runtime.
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
import { edgeFromIssueLink } from "../src/core/graph.ts";
import { runRules, assessFrom, type RuleContext } from "../src/core/rules.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const context: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: "2026-12-10T09:00:00.000Z",
  actor: "user",
  accountId: "acct-anna",
};
const DETECTED = "2026-12-10T09:00:00.000Z";

function issueWith(fields: Record<string, unknown>) {
  return ingestJiraIssue(
    {
      issue: {
        key: "PROJ-1",
        fields: {
          summary: "Terse task",
          status: { statusCategory: { key: "new" } },
          assignee: { accountId: "acct-anna" },
          issuetype: { name: "Task" },
          labels: [],
          updated: "2026-12-03T07:00:00.000Z",
          issuelinks: [],
          ...fields,
        },
      },
    },
    context,
  );
}

// --- L1-A: description state ---

test("L1-A: absent description key is 'absent', not empty", () => {
  const ingest = issueWith({});
  assert.ok(ingest);
  assert.equal(ingest.descriptionState, "absent");
});

test("L1-A: present empty ADF is 'present' + empty (D6 preserved)", () => {
  const ingest = issueWith({ description: { type: "doc", version: 1, content: [] } });
  assert.ok(ingest);
  assert.equal(ingest.descriptionState, "present");
  assert.equal(ingest.descriptionEmpty, true);
});

test("L1-A: explicit null description is 'present' empty (field was read)", () => {
  const ingest = issueWith({ description: null });
  assert.ok(ingest);
  assert.equal(ingest.descriptionState, "present");
  assert.equal(ingest.descriptionEmpty, true);
});

test("L1-A: malformed description is 'unreadable'", () => {
  const ingest = issueWith({ description: 42 });
  assert.ok(ingest);
  assert.equal(ingest.descriptionState, "unreadable");
});

test("L1-A: absent description blocks ready (unknown, insufficient_evidence, score null)", () => {
  const ingest = issueWith({});
  assert.ok(ingest);
  const response = buildIssueContextResponse({
    issue: ingest.record,
    pages: [],
    gaps: [],
    coverage: {
      issueRead: 1, pagesWithContent: 0, pagesEmpty: 0, pagesBodyUnavailable: 0,
      pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0,
      linksTruncated: false, pagesTruncated: false, truncated: false,
    },
    verifiedSourceIds: new Set([ingest.record.id]),
    checkedAt: DETECTED,
    cloudId: "cloud-1",
    descriptionUnavailable: ingest.descriptionState !== "present",
  });
  assert.equal(response.assessment?.state, "unknown");
  assert.equal(response.assessment?.detection, "incomplete");
  assert.equal(response.assessment?.score, null);
  assert.ok(response.assessment?.coverageReasons.includes("insufficient_evidence"));
});

// --- L1-C: Confluence status/subtype ---

test("L1-C: status and subtype preserved verbatim; no rule reads them", () => {
  const page = ingestConfluencePage(
    { ...((readJson("page-v4.json") as Record<string, unknown>)), status: "archived", subtype: "page" },
    context,
  );
  assert.ok(page);
  assert.equal(page.record.confluenceStatus, "archived");
  assert.equal(page.record.confluenceSubtype, "page");

  const plain = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(plain);
  assert.equal(plain.record.confluenceStatus, "current");
  assert.equal(plain.record.confluenceSubtype, null);
});

// --- L1-D: exact literals ---

const link = (over: Record<string, unknown>) => ({
  key: "PROJ-9",
  type: "whatever",
  direction: "outward" as const,
  ...over,
});

test("L1-D: exact outward 'blocks' -> blocks; inward 'is blocked by' -> dependsOn", () => {
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "is blocked by", outwardLabel: "blocks", direction: "outward" }), "PROJ-1")?.type,
    "blocks",
  );
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "is blocked by", outwardLabel: "blocks", direction: "inward" }), "PROJ-1")?.type,
    "dependsOn",
  );
});

test("L1-D: substring lookalikes never promote to blocks/dependsOn", () => {
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "is blocked by the team", outwardLabel: "blocks-ish", direction: "outward" }), "PROJ-1")?.type,
    "linksTo",
  );
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "relates to", outwardLabel: "relates to", direction: "outward" }), "PROJ-1")?.type,
    "linksTo",
  );
});

test("L1-D: unknown literal falls back to linksTo, never invented direction", () => {
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "frobnicates", outwardLabel: "frobnicated by", direction: "inward" }), "PROJ-1")?.type,
    "linksTo",
  );
});

test("L1-D: ingest captures exact labels from the payload type", () => {
  const ingest = ingestJiraIssue({ issue: readJson("jira-issue-basic.json") }, context);
  assert.ok(ingest);
  const outward = ingest.links.find((l) => l.key === "PROJ-43");
  const inward = ingest.links.find((l) => l.key === "PROJ-40");
  assert.equal(outward?.outwardLabel, "blocks");
  assert.equal(outward?.inwardLabel, "is blocked by");
  assert.equal(inward?.direction, "inward");
});

// --- L1-B: closedDependency honesty + integration ingest->rules->panel ---

test("L1-B: closedDependency is requires_human_validation, hidden and counted, blocks ready", () => {
  const ingest = ingestJiraIssue(
    { issue: readJson("jira-issue-basic.json"), remoteLinks: readJson("jira-remote-links.json") },
    context,
  );
  assert.ok(ingest);
  const page = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(page);

  const gaps = runRules({
    issue: ingest.record,
    labels: ingest.labels,
    issueType: ingest.issueType,
    pageRefs: ingest.pageRefs,
    pages: [{ record: page.record, access: "readable" }],
    linkedIssues: ingest.links,
    detectedAt: DETECTED,
  } satisfies RuleContext);
  const closed = gaps.find((g) => g.ruleId === "closedDependency");
  assert.ok(closed, "closedDependency gap produced from the inward done link");
  assert.equal(closed.evidenceClass, "requires_human_validation");
  assert.match(closed.explanation, /Possible dependency/);
  assert.match(closed.explanation, /not verified/);

  // Even if every id were passed as verified, a non-confirmed gap is not shown.
  const response = buildIssueContextResponse({
    issue: ingest.record,
    pages: [page.record],
    gaps,
    coverage: {
      issueRead: 1, pagesWithContent: 1, pagesEmpty: 0, pagesBodyUnavailable: 0,
      pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0,
      linksTruncated: false, pagesTruncated: false, truncated: false,
    },
    verifiedSourceIds: new Set([ingest.record.id, page.record.id, "jira:PROJ-40"]),
    checkedAt: DETECTED,
    cloudId: "cloud-1",
  });
  assert.equal(response.gaps.some((g) => g.ruleId === "closedDependency"), false);
  assert.ok(response.hiddenGapCount >= 1);
  assert.notEqual(response.assessment?.state, "ready");
});

test("L1-A review: plain-string description with text is present; empty string is unreadable", () => {
  const withText = issueWith({ description: "Checkout fails on saved cards" });
  assert.ok(withText);
  assert.equal(withText.descriptionState, "present");
  const empty = issueWith({ description: "   " });
  assert.ok(empty);
  assert.equal(empty.descriptionState, "unreadable");
});

test("L1-D review: side-label fallback to legacy name when only the other side's label exists", () => {
  // Only an inward label is present but the link is outward with a legacy
  // exact name: the legacy mapping must still apply (no wrong-side discard).
  assert.equal(
    edgeFromIssueLink(link({ inwardLabel: "is blocked by", outwardLabel: null, direction: "outward", type: "blocks" }), "PROJ-1")?.type,
    "blocks",
  );
});

test("L1-B review: a legacy stored closedDependency without evidenceClass is fail-closed in panel and assessFrom", () => {
  const ingest = issueWith({});
  assert.ok(ingest);
  const legacyGap = {
    id: "gap:jira:PROJ-1:closedDependency:legacy",
    cloudId: "cloud-1",
    workItemId: ingest.record.id,
    gapType: "brokenDependency" as const,
    severity: "medium" as const,
    evidenceIds: [ingest.record.id, "jira:PROJ-9"],
    ruleId: "closedDependency",
    ruleVersion: "v1",
    explanation: "Dependency PROJ-9 is done.",
    detectedAt: DETECTED,
  };
  const response = buildIssueContextResponse({
    issue: ingest.record,
    pages: [],
    gaps: [legacyGap],
    coverage: {
      issueRead: 1, pagesWithContent: 0, pagesEmpty: 0, pagesBodyUnavailable: 0,
      pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0,
      linksTruncated: false, pagesTruncated: false, truncated: false,
    },
    verifiedSourceIds: new Set([ingest.record.id, "jira:PROJ-9"]),
    checkedAt: DETECTED,
    cloudId: "cloud-1",
  });
  assert.deepEqual(response.gaps, []);
  assert.equal(response.hiddenGapCount, 1);
  assert.notEqual(response.assessment?.state, "ready");

  const direct = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: [legacyGap],
    coverage: {
      issueRead: 1, pagesWithContent: 0, pagesEmpty: 0, pagesBodyUnavailable: 0,
      pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0,
      linksTruncated: false, pagesTruncated: false, truncated: false,
    },
    computedAt: DETECTED,
  });
  assert.equal(direct.state, "unknown");
  assert.equal(direct.score, null);
  assert.ok(direct.coverageReasons.includes("hidden_gaps_present"));
});

test("L1-D review X1: changing a link literal changes the issue content hash", () => {
  const base = {
    key: "PROJ-1",
    fields: {
      summary: "S",
      status: { statusCategory: { key: "new" } },
      assignee: { accountId: "acct-anna" },
      issuetype: { name: "Task" },
      labels: [],
      updated: "2026-12-03T07:00:00.000Z",
      issuelinks: [
        {
          type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
          outwardIssue: { key: "PROJ-9", fields: { status: { statusCategory: { key: "new" } }, updated: "2026-12-01T09:00:00.000Z" } },
        },
      ],
    },
  };
  const a = ingestJiraIssue({ issue: base }, context);
  const b = ingestJiraIssue(
    { issue: { ...base, fields: { ...base.fields, issuelinks: [{ type: { name: "Blocks", inward: "blocks", outward: "is blocked by" }, outwardIssue: base.fields.issuelinks[0]!.outwardIssue }] } } },
    context,
  );
  assert.ok(a && b);
  assert.notEqual(a.record.contentHash, b.record.contentHash);
});

test("integration: ingest -> rules -> assessFrom with absent description and done inward dependency", () => {
  const ingest = issueWith({
    issuelinks: [
      {
        id: "7",
        type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
        inwardIssue: {
          key: "PROJ-9",
          fields: {
            status: { statusCategory: { key: "done" } },
            updated: "2026-12-05T09:00:00.000Z",
          },
        },
      },
    ],
  });
  assert.ok(ingest);
  assert.equal(ingest.descriptionState, "absent");

  const gaps = runRules({
    issue: ingest.record,
    labels: ingest.labels,
    issueType: ingest.issueType,
    pageRefs: [],
    pages: [],
    linkedIssues: ingest.links,
    detectedAt: DETECTED,
  });
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.ruleId, "closedDependency");
  assert.equal(gaps[0]?.evidenceClass, "requires_human_validation");

  const assessment = assessFrom({
    workItemId: ingest.record.id,
    cloudId: "cloud-1",
    gaps: [],
    coverage: {
      issueRead: 1, pagesWithContent: 0, pagesEmpty: 0, pagesBodyUnavailable: 0,
      pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0,
      linksTruncated: false, pagesTruncated: false, truncated: false,
    },
    computedAt: DETECTED,
    hasHiddenGaps: true,
    descriptionUnavailable: ingest.descriptionState !== "present",
  });
  assert.equal(assessment.state, "unknown");
  assert.equal(assessment.score, null);
  assert.ok(assessment.coverageReasons.includes("hidden_gaps_present"));
  assert.ok(assessment.coverageReasons.includes("insufficient_evidence"));
});
