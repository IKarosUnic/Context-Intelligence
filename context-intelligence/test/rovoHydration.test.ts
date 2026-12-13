/**
 * L7: Rovo/MCP hydration with the exact Forge payload shape.
 *
 * The action key arrives in `payload.context.moduleKey` and the issue in a
 * top-level `issueKey`. No evidence is pre-loaded: the handler must hydrate
 * through the injected reader, then run the same pure tools the panel uses.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRovoAction, normalizeBlastEntityId } from "../src/events/rovoAction.ts";
import {
  expandVerifiedBlocks,
  mergeCarriedGaps,
  type HydratedIssueContext,
} from "../src/core/hydration.ts";
import { buildGraph, edgeId } from "../src/core/graph.ts";
import { ingestJiraIssue } from "../src/core/ingest.ts";
import { classifyLink, unknownLinkLiteralTelemetry } from "../src/core/linkLabels.ts";
import { diffSectionDocuments, sectionsFromXhtml } from "../src/core/adfDiff.ts";
import type { ContextGap, Relationship, SourceRecord } from "../src/core/types.ts";
import type { IssueContextResponse } from "../src/core/panel.ts";

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-12T12:00:00.000Z";
const STARTED = "2026-12-10T00:00:00.000Z";
const PAGE_UPDATED = "2026-12-11T00:00:00.000Z";

const issueRecord: SourceRecord = {
  id: "jira:CI-9",
  cloudId: CLOUD,
  kind: "jiraIssue",
  sourceId: "CI-9",
  url: "https://one-atlas-xdza.atlassian.net/browse/CI-9",
  title: "Child task",
  excerpt: null,
  contentHash: "a".repeat(64),
  snapshotVersion: NOW,
  sourceUpdatedAt: NOW,
  ingestedAt: NOW,
  lastSeenAt: NOW,
  bodyState: "present",
  textOwnerAccountId: "a1",
  statusCategory: "indeterminate",
  statusName: "In Progress",
  startedAt: STARTED,
  assigneeAccountId: "a1",
  deleted: false,
  truncated: false,
};

const pageRecord: SourceRecord = {
  id: "page:9",
  cloudId: CLOUD,
  kind: "confluencePage",
  sourceId: "9",
  url: "https://one-atlas-xdza.atlassian.net/wiki/spaces/CI/pages/9",
  title: "Technical requirements",
  excerpt: null,
  contentHash: "b".repeat(64),
  snapshotVersion: "4",
  sourceUpdatedAt: PAGE_UPDATED,
  ingestedAt: NOW,
  lastSeenAt: NOW,
  bodyState: "present",
  textOwnerAccountId: "a1",
  statusCategory: null,
  assigneeAccountId: null,
  deleted: false,
  truncated: false,
  hasContent: true,
};

const before = sectionsFromXhtml(
  "<h2>Requisitos técnicos</h2><p>El sistema debe aceptar 10 solicitudes por minuto.</p>",
);
const after = sectionsFromXhtml(
  "<h2>Requisitos técnicos</h2><p>El sistema debe aceptar 25 solicitudes por minuto.</p>",
);
const diff = diffSectionDocuments(before, after, "page:9");
const blockHash = after.sections[0]!.blocks[0]!.blockHash;

const sectionGap: ContextGap = {
  id: "gap:jira:CI-9:requirementChange:section",
  cloudId: CLOUD,
  workItemId: "jira:CI-9",
  gapType: "outdatedDocument",
  severity: "high",
  evidenceIds: ["jira:CI-9", `page:9#${blockHash}`],
  evidenceClass: "confirmed",
  ruleId: "requirementChange",
  ruleVersion: "v1",
  explanation: "Section \"Requisitos técnicos\" changed its requirement content.",
  detectedAt: NOW,
  sectionId: after.sections[0]!.sectionId,
  headingPath: [...after.sections[0]!.headingPath],
  changeKind: "requirementChanged",
};

/** A gap whose page was not read as this user: it must never reach the brief. */
const unverifiedGap: ContextGap = {
  id: "gap:jira:CI-9:outdatedDocument:private",
  cloudId: CLOUD,
  workItemId: "jira:CI-9",
  gapType: "outdatedDocument",
  severity: "medium",
  evidenceIds: ["jira:CI-9", "page:8#deadbeefdeadbeef"],
  evidenceClass: "confirmed",
  ruleId: "outdatedDocument",
  ruleVersion: "v1",
  explanation: "A page this user cannot read changed.",
  detectedAt: NOW,
};

const edges: Relationship[] = [
  {
    id: edgeId("doc:9", "documentsWorkItem", "work:CI-9"),
    cloudId: CLOUD,
    fromId: "doc:9",
    toId: "work:CI-9",
    type: "documentsWorkItem",
    evidenceSourceId: "page:9",
    validFrom: NOW,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
  },
  {
    id: edgeId("work:CI-10", "dependsOn", "work:CI-9"),
    cloudId: CLOUD,
    fromId: "work:CI-10",
    toId: "work:CI-9",
    type: "dependsOn",
    evidenceSourceId: "jira:CI-10",
    validFrom: NOW,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
  },
  {
    id: edgeId("work:CI-11", "dependsOn", "work:CI-10"),
    cloudId: CLOUD,
    fromId: "work:CI-11",
    toId: "work:CI-10",
    type: "dependsOn",
    evidenceSourceId: "jira:CI-11",
    validFrom: NOW,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
  },
];

const response: IssueContextResponse = {
  issue: {
    key: "CI-9",
    summary: "Child task",
    url: issueRecord.url,
    updatedAt: NOW,
  },
  assessment: null,
  gaps: [],
  hiddenGapCount: 1,
  suppressedEvidenceCount: 2,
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
  identityMode: "asUser",
  checkedAt: NOW,
  lastCheckedAt: null,
};

const hydrated: HydratedIssueContext = {
  response,
  gaps: [sectionGap, unverifiedGap],
  // The adapter proves a block id through the page read, not by itself.
  verifiedSourceIds: expandVerifiedBlocks(
    [sectionGap, unverifiedGap],
    new Set(["jira:CI-9", "page:9"]),
  ),
  edges,
  issue: issueRecord,
  pages: [pageRecord],
  sectionTrees: [{ sourceId: "page:9", before, after, diff }],
};

const deps = {
  hydrate: async () => hydrated,
  now: () => NOW,
  asUserCheck: async () => true,
};

function forgePayload(moduleKey: string, extra: Record<string, unknown> = {}) {
  return { context: { cloudId: CLOUD, moduleKey }, ...extra };
}

test("L7: the brief is hydrated from the verified read, not from the id", async () => {
  let calls = 0;
  const outcome = await handleRovoAction(
    forgePayload("get-issue-context-brief", { issueKey: "ci-9" }),
    undefined,
    { hydrate: async () => { calls += 1; return hydrated; }, now: () => NOW, asUserCheck: async () => true },
  );
  assert.equal(calls, 1);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  const result = outcome.invocation.result as {
    bullets: Array<{ text: string; evidenceIds: string[] }>;
    evidenceIds: string[];
    suppressedEvidenceCount: number;
    hiddenGapCount: number;
  };
  assert.ok(result.bullets.length > 0);
  assert.ok(result.evidenceIds.includes(`page:9#${blockHash}`));
  assert.equal(result.suppressedEvidenceCount, 2);
  assert.equal(result.hiddenGapCount, 1);
});

test("L7: a page this user did not read never reaches the brief", async () => {
  const outcome = await handleRovoAction(
    forgePayload("get-issue-context-brief", { issueKey: "CI-9" }),
    undefined,
    deps,
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  assert.equal(JSON.stringify(outcome.invocation.result).includes("page:8"), false);
  assert.equal(JSON.stringify(outcome.invocation.result).includes("cannot read"), false);
});

test("L7: blast radius runs over the verified graph, two hops deep", async () => {
  const outcome = await handleRovoAction(
    forgePayload("analyze-blast-radius", { issueKey: "CI-9" }),
    undefined,
    deps,
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  const result = outcome.invocation.result as {
    affected: Array<{ entityId: string; depth: number }>;
    triggerId: string;
  };
  assert.equal(result.triggerId, "work:CI-9");
  const byId = new Map(result.affected.map((item) => [item.entityId, item.depth]));
  assert.equal(byId.get("work:CI-10"), 1);
  assert.equal(byId.get("work:CI-11"), 2);
});

test("blast-radius normalizes bare Jira keys and numeric Confluence page ids", async () => {
  assert.equal(normalizeBlastEntityId("CI-6"), "jira:CI-6");
  assert.equal(normalizeBlastEntityId("ci-6"), "jira:CI-6");
  assert.equal(normalizeBlastEntityId("5210114"), "page:5210114");
  assert.equal(normalizeBlastEntityId("work:CI-6"), "work:CI-6");

  const ciEdges: Relationship[] = [
    {
      id: edgeId("jira:CI-7", "dependsOn", "jira:CI-6"),
      cloudId: CLOUD,
      fromId: "jira:CI-7",
      toId: "jira:CI-6",
      type: "dependsOn",
      evidenceSourceId: "jira:CI-7",
      validFrom: NOW,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    },
  ];
  const outcome = await handleRovoAction(
    forgePayload("get-blast-radius", { startId: "CI-6", edges: ciEdges }),
    undefined,
    { now: () => NOW, asUserCheck: async () => true },
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  const result = outcome.invocation.result as {
    triggerId: string;
    affected: Array<{ entityId: string; depth: number }>;
  };
  assert.equal(result.triggerId, "jira:CI-6");
  assert.deepEqual(
    result.affected.map((item) => item.entityId),
    ["jira:CI-7"],
  );
});

test("brief and handoff expose discoveredSources and crossDocContradictions without leaking 403/404", async () => {
  const discoveryDeps = {
    ...deps,
    loadDiscovery: async () => ({
      issueKey: "jira:CI-8",
      checkedAt: NOW,
      candidatesChecked: 2,
      candidatesSkipped: 2,
      discovery: [
        {
          sourceId: "page:5341185",
          kind: "confluencePage" as const,
          title: "[SEC] OWASP Session & Identity Hardening Standard",
          score: 8.4,
          matchedTerms: ["session", "timeout", "distributor"],
          evidence: [{ sourceId: "page:5341185", blockHash: "aaa111", sectionId: "s1", headingPath: ["Timeouts"] }],
          evidenceClass: "suggested_discovery" as const,
          url: "https://example.atlassian.net/wiki/spaces/C/pages/5341185",
        },
      ],
      contradictions: [
        {
          id: "ctr:cross1",
          subject: "access tokens expire",
          sourceA: { sourceId: "page:5210114", blockHash: "b1", headingPath: ["Token Expiration"], text: "5 min" },
          sourceB: { sourceId: "page:5341185", blockHash: "b2", headingPath: ["Timeouts"], text: "60 min" },
        },
      ],
      commentDecisions: [],
      commentsRead: 0,
    }),
  };

  const brief = await handleRovoAction(
    forgePayload("get-issue-context-brief", { issueKey: "CI-8" }),
    undefined,
    discoveryDeps,
  );
  assert.equal(brief.ok, true);
  if (brief.ok) {
    const res = brief.invocation.result as {
      discoveredSources?: Array<{ sourceId: string }>;
      crossDocContradictions?: Array<{ id: string }>;
    };
    assert.deepEqual(
      res.discoveredSources?.map((s) => s.sourceId),
      ["page:5341185"],
    );
    assert.deepEqual(
      res.crossDocContradictions?.map((c) => c.id),
      ["ctr:cross1"],
    );
  }

  const handoff = await handleRovoAction(
    forgePayload("get-agent-handoff-package", { issueKey: "CI-6" }),
    undefined,
    discoveryDeps,
  );
  assert.equal(handoff.ok, true);
  if (handoff.ok) {
    const res = handoff.invocation.result as {
      discoveredSources: Array<{ sourceId: string }>;
      crossDocContradictions: Array<{ id: string; sourceA: string; sourceB: string }>;
    };
    assert.deepEqual(res.discoveredSources.map((s) => s.sourceId), ["page:5341185"]);
    assert.equal(res.crossDocContradictions[0]!.sourceB, "page:5341185#b2");
  }
});

test("L7: temporal drift uses the proven start and page timestamps", async () => {
  const outcome = await handleRovoAction(
    forgePayload("detect-temporal-drift", { issueKey: "CI-9" }),
    undefined,
    deps,
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  const result = outcome.invocation.result as {
    facts: Array<{ evidenceIds: string[]; deltaMs: number }>;
    gaps: Array<{ ruleId: string }>;
  };
  assert.equal(result.facts.length, 1);
  assert.deepEqual(result.facts[0]!.evidenceIds, ["jira:CI-9", "page:9"]);
  assert.equal(result.facts[0]!.deltaMs, Date.parse(PAGE_UPDATED) - Date.parse(STARTED));
  assert.equal(result.gaps[0]!.ruleId, "temporalDrift");
});

test("L7: the section diff comes from the stored and current trees", async () => {
  const outcome = await handleRovoAction(
    forgePayload("explain-section-diff", { issueKey: "CI-9" }),
    undefined,
    deps,
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) {
    return;
  }
  const result = outcome.invocation.result as {
    diff: { requirementChangeCount: number; changes: Array<{ headingPath: string[] }> };
  };
  assert.equal(result.diff.requirementChangeCount, 1);
  assert.deepEqual(result.diff.changes[0]!.headingPath, ["Requisitos técnicos"]);
});

test("L7/D8: the Jira parent field becomes a verified memberOf edge", () => {
  const ingest = ingestJiraIssue(
    {
      issue: {
        key: "CI-9",
        fields: {
          summary: "Child task",
          description: null,
          labels: [],
          status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
          statuscategorychangedate: STARTED,
          updated: NOW,
          issuelinks: [],
          parent: {
            key: "CI-1",
            fields: { status: { statusCategory: { key: "indeterminate" } }, updated: NOW },
          },
        },
      },
    },
    { cloudId: CLOUD, siteUrl: "https://one-atlas-xdza.atlassian.net", fetchedAt: NOW, actor: "user", accountId: "a1" },
  );
  assert.notEqual(ingest, null);
  if (ingest === null) {
    return;
  }
  const parentLink = ingest.links.find((link) => link.hierarchy === "parent");
  assert.notEqual(parentLink, undefined);
  assert.equal(parentLink!.key, "CI-1");
  assert.equal(classifyLink(parentLink!).edgeType, "memberOf");
  assert.equal(unknownLinkLiteralTelemetry(ingest.links).length, 0);

  const graph = buildGraph(
    { issue: ingest.record, pages: [], links: ingest.links, observedAt: NOW },
    CLOUD,
  );
  const member = graph.edges.find((edge) => edge.type === "memberOf");
  assert.notEqual(member, undefined);
  assert.equal(member!.fromId, "work:CI-9");
  assert.equal(member!.toId, "work:CI-1");
});

test("L7: a block id is verified only through its page", () => {
  const verified = expandVerifiedBlocks(
    [sectionGap, unverifiedGap],
    new Set(["jira:CI-9", "page:9"]),
  );
  assert.equal(verified.has(`page:9#${blockHash}`), true);
  assert.equal(verified.has("page:8#deadbeefdeadbeef"), false);
});

test("L7: an open requirementChange gap from the trigger is carried", () => {
  const carried: ContextGap = { ...sectionGap, id: "gap:carried" };
  const resolved: ContextGap = { ...sectionGap, id: "gap:resolved", resolvedAt: NOW };
  const other: ContextGap = { ...unverifiedGap, id: "gap:other" };
  const merged = mergeCarriedGaps([], [carried, resolved, other]);
  assert.deepEqual(merged.map((gap) => gap.id), ["gap:carried"]);
  assert.equal(mergeCarriedGaps([carried], [carried]).length, 1);
});

test("L7: a degraded read refuses the tool instead of running it empty", async () => {
  const degraded: HydratedIssueContext = {
    response: { ...response, issue: null, errorCode: "FORBIDDEN" },
    gaps: [],
    verifiedSourceIds: new Set<string>(),
    edges: [],
    issue: null,
    pages: [],
    sectionTrees: [],
  };
  const outcome = await handleRovoAction(
    forgePayload("get-issue-context-brief", { issueKey: "CI-9" }),
    undefined,
    { hydrate: async () => degraded, now: () => NOW, asUserCheck: async () => true },
  );
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.reason, "AS_USER_REQUIRED");
  }
});
