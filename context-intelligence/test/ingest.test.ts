/**
 * Ingestion tests with realistic fixtures (steps 2.2 and 2.4).
 *
 * These prove normalisation and the P5 text rule. They do NOT prove live Jira or
 * Confluence behaviour: no HTTP is involved.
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

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const userContext: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: "2026-12-10T09:00:00.000Z",
  actor: "user",
};

const appContext: IngestContext = { ...userContext, actor: "app" };

test("issue ingest fills every evidence field for a user read", () => {
  const ingest = ingestJiraIssue(
    {
      issue: readJson("jira-issue-basic.json"),
      remoteLinks: readJson("jira-remote-links.json"),
    },
    userContext,
  );
  assert.ok(ingest);
  const record = ingest.record;

  assert.equal(record.id, "jira:PROJ-42");
  assert.equal(record.cloudId, "cloud-1");
  assert.equal(record.kind, "jiraIssue");
  assert.equal(record.url, "https://team.atlassian.net/browse/PROJ-42");
  assert.equal(record.title, "Checkout fails for saved cards");
  assert.match(record.excerpt ?? "", /^When a saved card is used/);
  assert.equal(record.sourceUpdatedAt, "2026-12-02T08:11:00.000Z");
  assert.equal(record.snapshotVersion, "2026-12-02T08:11:00.000Z");
  assert.equal(record.statusCategory, "indeterminate");
  assert.equal(record.assigneeAccountId, "acct-anna");
  assert.equal(record.bodyState, "present");
  assert.equal(record.deleted, false);
  assert.match(record.contentHash, /^[0-9a-f]{64}$/);
});

test("issue ingest extracts page links from ADF and remote links, deduplicated", () => {
  const ingest = ingestJiraIssue(
    {
      issue: readJson("jira-issue-basic.json"),
      remoteLinks: readJson("jira-remote-links.json"),
    },
    userContext,
  );
  assert.ok(ingest);
  assert.deepEqual(
    ingest.pageRefs.map((ref) => ref.pageId).sort(),
    ["12345", "67890"],
  );
  assert.deepEqual(ingest.labels, ["payments"]);
  assert.equal(ingest.issueType, "Story");
  assert.equal(ingest.links.length, 2);
});

test("P5: an app-identity read stores no title and no excerpt", () => {
  const ingest = ingestJiraIssue({ issue: readJson("jira-issue-basic.json") }, appContext);
  assert.ok(ingest);
  assert.equal(ingest.record.title, null);
  assert.equal(ingest.record.excerpt, null);
  assert.match(ingest.record.contentHash, /^[0-9a-f]{64}$/);
});

test("the same payload gives the same hash on every run", () => {
  const first = ingestJiraIssue({ issue: readJson("jira-issue-basic.json") }, userContext);
  const second = ingestJiraIssue({ issue: readJson("jira-issue-basic.json") }, userContext);
  assert.equal(first?.record.contentHash, second?.record.contentHash);
});

test("invalid issue payloads are rejected, not guessed", () => {
  assert.equal(ingestJiraIssue({ issue: {} }, userContext), null);
  assert.equal(ingestJiraIssue({ issue: { key: "not a key" } }, userContext), null);
  assert.equal(ingestJiraIssue({ issue: "text" }, userContext), null);
});

test("page ingest keeps title, version and body text for a user read", () => {
  const ingest = ingestConfluencePage(readJson("page-v4.json"), userContext);
  assert.ok(ingest);
  const record = ingest.record;

  assert.equal(record.id, "page:12345");
  assert.equal(record.kind, "confluencePage");
  assert.equal(record.title, "Payments spec");
  assert.equal(record.snapshotVersion, "4");
  assert.equal(record.sourceUpdatedAt, "2026-12-09T10:04:00.000Z");
  assert.equal(record.bodyState, "present");
  assert.match(record.excerpt ?? "", /Retry rules Retry three times, then show an error\./);
  assert.match(record.excerpt ?? "", /Ampersand & quote test\./);
  assert.equal(record.url, "https://team.atlassian.net/wiki/spaces/PAY/pages/12345/Payments+spec");
});

test("a page without a body is bodyUnavailable, never 'unchanged'", () => {
  const ingest = ingestConfluencePage(readJson("page-no-body.json"), userContext);
  assert.ok(ingest);
  assert.equal(ingest.record.bodyState, "bodyUnavailable");
  assert.equal(ingest.record.excerpt, null);
});

test("P5: an app-read page has no title", () => {
  const ingest = ingestConfluencePage(readJson("page-v4.json"), appContext);
  assert.ok(ingest);
  assert.equal(ingest.record.title, null);
  assert.equal(ingest.record.excerpt, null);
});

test("invalid page payloads are rejected", () => {
  assert.equal(ingestConfluencePage({ id: "abc" }, userContext), null);
  assert.equal(ingestConfluencePage({}, userContext), null);
  assert.equal(ingestConfluencePage(null, userContext), null);
});
