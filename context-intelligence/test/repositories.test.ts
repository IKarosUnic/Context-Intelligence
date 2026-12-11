/** Repository tests: versioned writes, edge history, gap supersede/resolve. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createEntityStore } from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { ingestConfluencePage, ingestJiraIssue, type IngestContext } from "../src/core/ingest.ts";
import { buildGraph, closeUnobservedEdges } from "../src/core/graph.ts";
import { runRules } from "../src/core/rules.ts";
import type { Assessment } from "../src/core/types.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
const NOW = "2026-12-10T09:00:00.000Z";
const CLOUD = "cloud-1";

const context: IngestContext = {
  cloudId: CLOUD,
  siteUrl: "https://team.atlassian.net",
  fetchedAt: NOW,
  actor: "user",
};

function setup() {
  const backend = createFakeStorage();
  const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
  const repos = createRepositories(store);

  const issueIngest = ingestJiraIssue(
    { issue: readJson("jira-issue-basic.json"), remoteLinks: readJson("jira-remote-links.json") },
    context,
  );
  const pageIngest = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(issueIngest && pageIngest);

  const graph = buildGraph(
    {
      issue: issueIngest.record,
      pages: [pageIngest.record],
      links: issueIngest.links,
      observedAt: NOW,
    },
    CLOUD,
  );
  const gaps = runRules({
    issue: issueIngest.record,
    labels: issueIngest.labels,
    issueType: issueIngest.issueType,
    pageRefs: issueIngest.pageRefs,
    pages: [{ record: pageIngest.record, access: "readable" }],
    linkedIssues: issueIngest.links,
    detectedAt: NOW,
  });

  return { backend, store, repos, issue: issueIngest.record, page: pageIngest.record, graph, gaps };
}

test("a source is written once, then only when the hash changes", async () => {
  const { backend, repos, issue } = setup();
  const first = await repos.sources.save(issue);
  assert.equal(first.changed, true);

  const second = await repos.sources.save(issue);
  assert.equal(second.changed, false);
  assert.equal(backend.writes, 1);

  const changed = await repos.sources.save({ ...issue, contentHash: "f".repeat(64) });
  assert.equal(changed.changed, true);
  assert.equal(changed.record.previousHash, issue.contentHash);
  assert.equal(backend.writes, 2);
});

test("M-1: a same-hash refresh persists hasContent/bodyState/truncated/lastSeenAt; an identical re-save writes nothing", async () => {
  const { backend, repos } = setup();
  const pageIngest = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(pageIngest);
  const legacy = { ...pageIngest.record };
  delete legacy.hasContent;
  legacy.lastSeenAt = "2026-12-01T09:00:00.000Z";

  await repos.sources.save(legacy);
  const writesAfterFirst = backend.writes;
  assert.equal((await repos.sources.get(legacy.id))?.hasContent, undefined);

  // Same hash, refreshed content facts: the row must be rewritten.
  const refreshed = await repos.sources.save(pageIngest.record);
  assert.equal(refreshed.changed, false);
  assert.equal(refreshed.refreshed, true);
  assert.equal(backend.writes, writesAfterFirst + 1);
  const stored = await repos.sources.get(legacy.id);
  assert.equal(stored?.hasContent, true);
  assert.equal(stored?.bodyState, "present");
  assert.equal(stored?.lastSeenAt, pageIngest.record.lastSeenAt);
  assert.equal(stored?.previousHash, undefined);

  // Identical re-read: no write at all.
  const writesBefore = backend.writes;
  const again = await repos.sources.save(pageIngest.record);
  assert.equal(again.changed, false);
  assert.equal(again.refreshed, false);
  assert.equal(backend.writes, writesBefore);
});

test("entities and edges round-trip; a re-observation keeps validFrom", async () => {
  const { repos, graph } = setup();
  for (const entity of graph.entities) {
    await repos.entities.save(entity);
  }
  for (const edge of graph.edges) {
    await repos.edges.save(edge);
  }

  const edge = graph.edges[0]!;
  const storedEdges = await repos.edges.listFrom(edge.fromId);
  assert.equal(storedEdges.length, 1);

  await repos.edges.save({ ...edge, lastSeenAt: "2026-12-11T09:00:00.000Z" });
  const refreshed = (await repos.edges.listFrom(edge.fromId))[0];
  assert.equal(refreshed?.validFrom, edge.validFrom);
  assert.equal(refreshed?.lastSeenAt, "2026-12-11T09:00:00.000Z");
});

test("a closed edge keeps its history row", async () => {
  const { repos, graph } = setup();
  const edge = graph.edges[0]!;
  await repos.edges.save(edge);

  for (const closed of closeUnobservedEdges([edge], new Set(), "2026-12-11T09:00:00.000Z")) {
    await repos.edges.save(closed);
  }
  const reopened = await repos.edges.save({
    ...edge,
    validFrom: "2026-12-12T09:00:00.000Z",
    lastSeenAt: "2026-12-12T09:00:00.000Z",
  });
  assert.equal(reopened.validTo, undefined);
  assert.equal(reopened.validFrom, "2026-12-12T09:00:00.000Z");
});

test("gaps are listed per work item, superseded and resolved, never deleted", async () => {
  const { repos, issue, gaps } = setup();
  for (const gap of gaps.slice(0, 2)) {
    await repos.gaps.save(gap);
  }

  const listed = await repos.gaps.listByWorkItem(issue.id);
  assert.equal(listed.length, 2);

  const [first, second] = listed;
  assert.ok(first && second);
  await repos.gaps.supersede(first.id, "gap:new");
  await repos.gaps.resolve(second.id, "2026-12-10T10:00:00.000Z");

  const after = await repos.gaps.listByWorkItem(issue.id);
  assert.equal(after.length, 2);
  assert.equal(after.find((gap) => gap.id === first.id)?.supersededById, "gap:new");
  assert.equal(after.find((gap) => gap.id === second.id)?.resolvedAt, "2026-12-10T10:00:00.000Z");
});

test("assessments round-trip", async () => {
  const { repos } = setup();
  const assessment: Assessment = {
    id: "asm:jira:PROJ-42",
    cloudId: CLOUD,
    workItemId: "jira:PROJ-42",
    state: "unknown",
    detection: "incomplete",
    gapIds: [],
    score: null,
    coverageReasons: ["page_unavailable"],
    computedAt: NOW,
    computedBy: "rules",
    ruleVersion: "v1",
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
  };
  await repos.assessments.save(assessment);
  assert.deepEqual(await repos.assessments.get("jira:PROJ-42"), assessment);
});

test("a second installation cannot read the first one's rows", async () => {
  const { backend, issue } = setup();
  await createRepositories(
    createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) }),
  ).sources.save(issue);

  const other = createRepositories(
    createEntityStore({ backend, cloudId: "cloud-2", clock: fixedClock(NOW) }),
  );
  assert.equal(await other.sources.get(issue.id), null);
});
