/**
 * Adapter-traversal tests (findings M-2, M-4, H-2).
 *
 * These drive the real page-read loop (`src/core/pageReads.ts`) — the same
 * function the Forge adapter calls with `asUser()` reads — and then run the
 * real rules and panel assessment on its output. Nothing is hand-set: the
 * counters, gaps and verdicts all come out of the traversal.
 *
 * The Forge binding itself (api.asUser/requestConfluence) cannot run under
 * Node; what is proven here is the traversal, the counters and the reasons,
 * which is where M-2/M-4 lived.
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
import { readReferencedPages, type PageReader } from "../src/core/pageReads.ts";
import { runRules } from "../src/core/rules.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";
import { POLICY_V1 } from "../src/core/policy.ts";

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
const NOW = "2026-12-10T09:00:00.000Z";

function issueWithPages(pageIds: string[]) {
  const paragraphs = pageIds.map((id) => ({
    type: "paragraph",
    content: [
      {
        type: "text",
        text: "spec",
        marks: [
          {
            type: "link",
            attrs: { href: `https://team.atlassian.net/wiki/pages/${id}` },
          },
        ],
      },
    ],
  }));
  const ingest = ingestJiraIssue(
    {
      issue: {
        key: "PROJ-42",
        fields: {
          summary: "Many pages",
          description: {
            type: "doc",
            version: 1,
            content: paragraphs,
          },
          status: { statusCategory: { key: "new" } },
          assignee: { accountId: "acct-anna" },
          issuetype: { name: "Task" },
          labels: [],
          updated: "2026-12-02T08:11:00.000Z",
          issuelinks: [],
        },
      },
    },
    context,
  );
  assert.ok(ingest);
  return ingest;
}

async function runTraversal(input: {
  ingest: ReturnType<typeof issueWithPages>;
  readPage: PageReader;
}) {
  const reads = await readReferencedPages({
    refs: input.ingest.pageRefs,
    pagesDropped: input.ingest.pagesDropped,
    linksTruncated: input.ingest.linksTruncated,
    issueTruncated: input.ingest.record.truncated,
    cloudId: "cloud-1",
    fetchedAt: NOW,
    ingestPage: (body) => ingestConfluencePage(body, context),
    readPage: input.readPage,
  });
  const gaps = runRules({
    issue: input.ingest.record,
    labels: input.ingest.labels,
    issueType: input.ingest.issueType,
    pageRefs: input.ingest.pageRefs,
    pages: reads.rulePages,
    linkedIssues: input.ingest.links,
    detectedAt: NOW,
  });
  const verified = new Set<string>([
    input.ingest.record.id,
    ...reads.readable.map((page) => page.record.id),
  ]);
  const response = buildIssueContextResponse({
    issue: input.ingest.record,
    pages: reads.readable.map((page) => page.record),
    gaps,
    coverage: reads.coverage,
    verifiedSourceIds: verified,
    checkedAt: NOW,
    cloudId: "cloud-1",
  });
  return { reads, gaps, response };
}

test("M-2: pages dropped by the cap are counted before slicing and block ready as truncated_pages", async () => {
  const total = POLICY_V1.maxPagesPerIssue + 3;
  const ingest = issueWithPages(
    Array.from({ length: total }, (_, i) => String(90000 + i)),
  );
  assert.equal(ingest.pageRefs.length, POLICY_V1.maxPagesPerIssue);
  assert.equal(ingest.pagesDropped, 3);
  assert.equal(ingest.record.truncated, true);

  let reads = 0;
  const { reads: result, response } = await runTraversal({
    ingest,
    readPage: async () => {
      reads += 1;
      return { outcome: "unavailable" };
    },
  });

  assert.equal(reads, POLICY_V1.maxPagesPerIssue);
  assert.equal(result.coverage.pagesNotChecked, 3);
  assert.equal(result.coverage.pagesTruncated, true);
  assert.equal(result.coverage.linksTruncated, false);
  assert.equal(result.coverage.truncated, true);
  // every read page was unavailable, so they are counted too
  assert.equal(result.coverage.pagesUnreadable, POLICY_V1.maxPagesPerIssue);

  assert.equal(response.assessment?.state, "unknown");
  assert.equal(response.assessment?.detection, "incomplete");
  assert.ok(
    response.assessment?.coverageReasons.includes("truncated_pages"),
    JSON.stringify(response.assessment?.coverageReasons),
  );
  assert.equal(
    response.assessment?.coverageReasons.includes("truncated_links"),
    false,
  );
});

test("M-2: link truncation is reported as truncated_links, distinctly", async () => {
  const ingest = issueWithPages(["12345"]);
  // Simulate the ingest-side link cap: issue flag set, no page drops.
  const { reads, response } = await runTraversal({
    ingest,
    readPage: async () => ({ outcome: "ok", body: readJson("page-v4.json") }),
  });
  assert.equal(reads.coverage.pagesTruncated, false);
  assert.equal(response.assessment?.coverageReasons.includes("truncated_links"), false);

  const linksOnly = await readReferencedPages({
    refs: ingest.pageRefs,
    pagesDropped: 0,
    linksTruncated: true,
    issueTruncated: true,
    cloudId: "cloud-1",
    fetchedAt: NOW,
    ingestPage: (body) => ingestConfluencePage(body, context),
    readPage: async () => ({ outcome: "ok", body: readJson("page-v4.json") }),
  });
  assert.equal(linksOnly.coverage.linksTruncated, true);
  assert.equal(linksOnly.coverage.pagesTruncated, false);
  assert.equal(linksOnly.coverage.truncated, true);
});

test("M-4: a forbidden page yields page_forbidden, blocks ready and leaks nothing", async () => {
  const ingest = issueWithPages(["12345"]);
  const { reads, gaps, response } = await runTraversal({
    ingest,
    readPage: async () => ({ outcome: "forbidden" }),
  });

  assert.equal(reads.coverage.pagesForbidden, 1);
  assert.equal(reads.coverage.pagesUnreadable, 1);
  assert.equal(reads.readable.length, 0);
  assert.equal(gaps.some((gap) => gap.ruleId === "brokenLink"), false);
  assert.equal(gaps.some((gap) => gap.ruleId === "outdatedDocument"), false);

  assert.equal(response.assessment?.state, "unknown");
  assert.ok(
    response.assessment?.coverageReasons.includes("page_forbidden"),
    JSON.stringify(response.assessment?.coverageReasons),
  );
  assert.ok(response.assessment?.coverageReasons.includes("page_unavailable"));

  const serialised = JSON.stringify(response);
  assert.equal(serialised.includes("12345"), false);
  assert.equal(serialised.includes("Payments spec"), false);
  assert.equal(serialised.includes("Retry three times"), false);
  assert.equal(serialised.includes("page:12345"), false);
});

test("M-4: a confirmed 404 yields page_not_found beside the broken-link gap", async () => {
  const ingest = issueWithPages(["67890"]);
  const { reads, gaps, response } = await runTraversal({
    ingest,
    readPage: async () => ({ outcome: "notFound" }),
  });

  assert.equal(reads.coverage.pagesNotFound, 1);
  assert.ok(gaps.some((gap) => gap.ruleId === "brokenLink"));

  assert.equal(response.assessment?.state, "needs_attention");
  assert.ok(response.assessment?.coverageReasons.includes("page_not_found"));
  const serialised = JSON.stringify(response);
  assert.equal(serialised.includes("Retry three times"), false);
});

test("M-4: a readable page produces no forbidden/not-found reasons", async () => {
  const ingest = issueWithPages(["12345"]);
  const { reads, response } = await runTraversal({
    ingest,
    readPage: async () => ({ outcome: "ok", body: readJson("page-v4.json") }),
  });
  assert.equal(reads.coverage.pagesWithContent, 1);
  assert.equal(reads.coverage.pagesForbidden, 0);
  assert.equal(reads.coverage.pagesNotFound, 0);
  assert.equal(
    response.assessment?.coverageReasons.includes("page_forbidden"),
    false,
  );
  assert.equal(
    response.assessment?.coverageReasons.includes("page_not_found"),
    false,
  );
});
