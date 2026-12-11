/**
 * Propagation tests (step 2.6, part C).
 * The walk and the plan are pure: same input, same report, same gap writes.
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
import { buildGraph } from "../src/core/graph.ts";
import { runRules } from "../src/core/rules.ts";
import {
  affectedWorkItemIds,
  diffDocumentGaps,
  planImpact,
  startEntityIdFor,
  walkAffected,
} from "../src/core/propagation.ts";
import type { ContextGap, Relationship, SourceRecord } from "../src/core/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const NOW = "2026-12-10T09:00:00.000Z";
const context: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: NOW,
  actor: "app",
};

function issue(key: string, updated = "2026-12-02T08:11:00.000Z"): SourceRecord {
  const ingest = ingestJiraIssue(
    {
      issue: {
        key,
        fields: {
          summary: "Checkout fails",
          status: { statusCategory: { key: "indeterminate" } },
          assignee: { accountId: "acct-anna" },
          issuetype: { name: "Story" },
          labels: [],
          updated,
        },
      },
    },
    context,
  );
  assert.ok(ingest);
  return ingest.record;
}

function page(): SourceRecord {
  const ingest = ingestConfluencePage(readJson("page-v4.json"), context);
  assert.ok(ingest);
  return ingest.record;
}

function baseEdge(overrides: Partial<Relationship>): Relationship {
  return {
    id: "edge",
    cloudId: "cloud-1",
    fromId: "doc:12345",
    toId: "work:PROJ-42",
    type: "documentsWorkItem",
    evidenceSourceId: "page:12345",
    validFrom: NOW,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    ...overrides,
  };
}

test("a page change reaches its work item, then the work items that depend on it", () => {
  const edges: Relationship[] = [
    baseEdge({ id: "a" }),
    baseEdge({
      id: "b",
      fromId: "work:PROJ-44",
      toId: "work:PROJ-42",
      type: "dependsOn",
      evidenceSourceId: "jira:PROJ-44",
    }),
  ];
  const walk = walkAffected(edges, "doc:12345");
  assert.deepEqual(affectedWorkItemIds(walk).sort(), ["PROJ-42", "PROJ-44"]);
  assert.equal(walk.truncated, false);
  assert.equal(walk.steps.find((step) => step.entityId === "work:PROJ-44")?.depth, 2);
});

test("a closed edge is not walked", () => {
  const walk = walkAffected([baseEdge({ id: "a", validTo: NOW })], "doc:12345");
  assert.deepEqual(walk.steps, []);
});

test("the same start always gives the same walk", () => {
  const edges = [baseEdge({ id: "a" })];
  assert.deepEqual(walkAffected(edges, "doc:12345").steps, walkAffected(edges, "doc:12345").steps);
});

test("the depth limit stops the walk and says so only when cut", () => {
  const edges = [baseEdge({ id: "a" })];
  assert.equal(walkAffected(edges, "doc:12345", { maxDepth: 1 }).steps.length, 1);
  assert.equal(walkAffected(edges, "doc:12345", { maxDepth: 0 }).steps.length, 0);
});

test("the plan creates one document gap per affected work item", () => {
  const document = page();
  const workItems = new Map<string, SourceRecord>([
    ["jira:PROJ-42", issue("PROJ-42")],
    ["jira:PROJ-44", issue("PROJ-44")],
  ]);
  const edges = [
    baseEdge({ id: "a" }),
    baseEdge({
      id: "b",
      fromId: "work:PROJ-44",
      toId: "work:PROJ-42",
      type: "dependsOn",
      evidenceSourceId: "jira:PROJ-44",
    }),
  ];
  const plan = planImpact({
    cloudId: "cloud-1",
    signalId: "sig:1",
    changed: document,
    previousHash: "old",
    workItems,
    documents: new Map([[document.id, document]]),
    existingGaps: new Map(),
    walk: walkAffected(edges, "doc:12345"),
    now: NOW,
  });

  assert.equal(plan.report.id, "imp:sig:1");
  assert.deepEqual(plan.report.affectedWorkItemIds.sort(), ["PROJ-42", "PROJ-44"]);
  assert.equal(plan.gapsToSave.length, 2);
  assert.equal(plan.gapsToResolve.length, 0);
  assert.equal(plan.report.previousHash, "old");
  assert.equal(plan.report.currentHash, document.contentHash);
  assert.equal(plan.report.triggerTitle, null);
  assert.equal(plan.report.status, "complete");
});

test("a work item with no stored record is named as affected but gets no gap", () => {
  const document = page();
  const plan = planImpact({
    cloudId: "cloud-1",
    signalId: "sig:2",
    changed: document,
    previousHash: null,
    workItems: new Map(),
    documents: new Map([[document.id, document]]),
    existingGaps: new Map(),
    walk: walkAffected([baseEdge({ id: "a" })], "doc:12345"),
    now: NOW,
  });
  assert.deepEqual(plan.report.affectedWorkItemIds, ["PROJ-42"]);
  assert.equal(plan.gapsToSave.length, 0);
});

test("an obsolete gap is resolved; a current one is left alone", () => {
  const old = issue("PROJ-42");
  const document = page();
  const existing = runRules({
    issue: old,
    labels: [],
    issueType: "Story",
    pageRefs: [],
    pages: [{ record: document, access: "readable" }],
    linkedIssues: [],
    detectedAt: NOW,
  });
  assert.equal(existing.length, 1);

  // Same page: the gap still holds, so nothing is written again.
  const same = planImpact({
    cloudId: "cloud-1",
    signalId: "sig:3",
    changed: document,
    previousHash: null,
    workItems: new Map([[old.id, old]]),
    documents: new Map([[document.id, document]]),
    existingGaps: new Map([[old.id, existing]]),
    walk: walkAffected([baseEdge({ id: "a" })], "doc:12345"),
    now: NOW,
  });
  assert.equal(same.gapsToSave.length, 0);
  assert.equal(same.gapsToResolve.length, 0);
  assert.equal(same.unchangedGapCount, 1);

  // The issue is now newer than the page: the gap no longer holds.
  const newer = { ...old, sourceUpdatedAt: "2026-12-11T00:00:00.000Z" };
  const resolved = planImpact({
    cloudId: "cloud-1",
    signalId: "sig:4",
    changed: document,
    previousHash: null,
    workItems: new Map([[newer.id, newer]]),
    documents: new Map([[document.id, document]]),
    existingGaps: new Map([[old.id, existing]]),
    walk: walkAffected([baseEdge({ id: "a" })], "doc:12345"),
    now: NOW,
  });
  assert.equal(resolved.gapsToSave.length, 0);
  assert.deepEqual(resolved.gapsToResolve, [{ workItemId: old.id, gapId: existing[0]!.id }]);
  assert.equal(resolved.report.gapsResolved, 1);
});

test("only document rules are touched by a document change", () => {
  const old = issue("PROJ-42");
  const unrelated: ContextGap = {
    id: "gap:jira:PROJ-42:noOwner:abc",
    cloudId: "cloud-1",
    workItemId: old.id,
    gapType: "noOwner",
    severity: "low",
    evidenceIds: [old.id],
    ruleId: "noOwner",
    ruleVersion: "v1",
    explanation: "No owner.",
    detectedAt: NOW,
  };
  const diff = diffDocumentGaps([unrelated], []);
  assert.deepEqual(diff.resolved, []);
});

test("the entity start id follows the kind of the changed record", () => {
  assert.equal(startEntityIdFor(page()), "doc:12345");
  assert.equal(startEntityIdFor(issue("PROJ-42")), "work:PROJ-42");
});

test("a graph edge set from the real graph drives the walk", () => {
  const old = issue("PROJ-42");
  const document = page();
  const graph = buildGraph(
    { issue: old, pages: [document], links: [], observedAt: NOW },
    "cloud-1",
  );
  const walk = walkAffected(graph.edges, "doc:12345");
  assert.deepEqual(affectedWorkItemIds(walk), ["PROJ-42"]);
});
