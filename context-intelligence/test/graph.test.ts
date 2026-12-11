/** Graph tests G1–G9 (step 2.3). Fixtures only. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ingestConfluencePage, ingestJiraIssue, type IngestContext } from "../src/core/ingest.ts";
import {
  applyEdgeObservation,
  buildGraph,
  closeUnobservedEdges,
  walkRelated,
} from "../src/core/graph.ts";
import type { Relationship } from "../src/core/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const context: IngestContext = {
  cloudId: "cloud-1",
  siteUrl: "https://team.atlassian.net",
  fetchedAt: "2026-12-10T09:00:00.000Z",
  actor: "user",
};

function build() {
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
      observedAt: context.fetchedAt,
    },
    context.cloudId,
  );
  return { issueIngest, pageIngest, graph };
}

test("G1/G4: nodes and edges come from real links only", () => {
  const { graph } = build();
  const ids = graph.entities.map((entity) => entity.id).sort();
  assert.deepEqual(ids, ["doc:12345", "work:PROJ-42"]);

  const edges = graph.edges.map((edge) => `${edge.fromId} ${edge.type} ${edge.toId}`).sort();
  assert.deepEqual(edges, [
    "doc:12345 documentsWorkItem work:PROJ-42",
    "work:PROJ-42 blocks work:PROJ-43",
    "work:PROJ-42 dependsOn work:PROJ-40",
  ]);
});

test("G2: the same observation does not duplicate an edge", () => {
  const { graph } = build();
  const once = graph.edges.length;
  const second = build().graph;
  assert.equal(second.edges.length, once);
  assert.deepEqual(
    second.edges.map((e) => e.id).sort(),
    graph.edges.map((e) => e.id).sort(),
  );
});

test("G3: a re-observed open edge keeps its first validFrom", () => {
  const edge = build().graph.edges[0]!;
  const refreshed = applyEdgeObservation(edge, { ...edge, lastSeenAt: "2026-12-11T09:00:00.000Z" });
  assert.equal(refreshed.validFrom, edge.validFrom);
  assert.equal(refreshed.lastSeenAt, "2026-12-11T09:00:00.000Z");
  assert.equal(refreshed.validTo, undefined);
});

test("G3: a closed edge is reopened with a new window, history kept", () => {
  const edge = build().graph.edges[0]!;
  const closed = closeUnobservedEdges([edge], new Set(), "2026-12-11T09:00:00.000Z");
  assert.equal(closed[0]?.validTo, "2026-12-11T09:00:00.000Z");

  const reopened = applyEdgeObservation(closed[0]!, {
    ...edge,
    validFrom: "2026-12-12T09:00:00.000Z",
    firstSeenAt: "2026-12-12T09:00:00.000Z",
    lastSeenAt: "2026-12-12T09:00:00.000Z",
  });
  assert.equal(reopened.validTo, undefined);
  assert.equal(reopened.validFrom, "2026-12-12T09:00:00.000Z");
});

test("G6/G8: a walk is bounded by depth and deterministic", () => {
  const { graph } = build();
  const walk = walkRelated(graph.edges, "doc:12345", { maxDepth: 2 });
  const ids = walk.steps.map((step) => `${step.entityId}@${step.depth}`);
  assert.deepEqual(ids.sort(), [
    "work:PROJ-40@2",
    "work:PROJ-42@1",
    "work:PROJ-43@2",
  ]);
  assert.equal(walk.truncated, false);
  assert.deepEqual(walkRelated(graph.edges, "doc:12345", { maxDepth: 2 }).steps, walk.steps);
});

test("G7: a cycle terminates", () => {
  const base = build().graph.edges[0]!;
  const edges: Relationship[] = [
    { ...base, id: "a", fromId: "x", toId: "y" },
    { ...base, id: "b", fromId: "y", toId: "x" },
  ];
  const walk = walkRelated(edges, "x", { maxDepth: 5 });
  assert.deepEqual(walk.steps.map((step) => step.entityId), ["y"]);
});

test("G8: the node cap reports truncation", () => {
  const base = build().graph.edges[0]!;
  const edges: Relationship[] = Array.from({ length: 10 }, (_, index) => ({
    ...base,
    id: `e${index}`,
    fromId: "start",
    toId: `n${index}`,
  }));
  const walk = walkRelated(edges, "start", { maxDepth: 1, maxNodes: 4 });
  assert.equal(walk.steps.length, 3);
  assert.equal(walk.truncated, true);
});

test("closed edges are not walked", () => {
  const { graph } = build();
  const edges = graph.edges.map((edge) => ({ ...edge, validTo: "2026-12-11T00:00:00.000Z" }));
  assert.deepEqual(walkRelated(edges, "doc:12345").steps, []);
});
