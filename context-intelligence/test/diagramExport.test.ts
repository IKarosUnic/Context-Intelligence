import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildContextDiagramFromIssue,
  buildGuidedWorkflowSteps,
  buildSelfContainedExportHtml,
  layoutContextGraph,
  renderContextDiagramSvg,
  resolveProfileLabel,
} from "../static/main-custom-ui/src/shared/exportContextDiagram.ts";
import type { IssueContextView } from "../static/main-custom-ui/src/shared/context.ts";

const CHECKED = "2026-12-12T10:00:00.000Z";
const PREV_CHECKED = "2026-12-12T08:30:00.000Z";

function makeIssueContext(overrides: Partial<IssueContextView> = {}): IssueContextView {
  return {
    issue: {
      key: "AUTH-145",
      summary: "Rotate tokens safely",
      url: "https://example.atlassian.net/browse/AUTH-145",
      updatedAt: CHECKED,
    },
    assessment: {
      state: "needs_attention",
      detection: "gaps_found",
      score: 0.6,
      coverageReasons: [],
      computedAt: CHECKED,
      ruleVersion: "v1",
      coverage: {
        issueRead: 1,
        pagesWithContent: 2,
        pagesEmpty: 0,
        pagesBodyUnavailable: 0,
        pagesNotFound: 0,
        pagesForbidden: 1,
        pagesUnreadable: 1,
        pagesNotChecked: 0,
        linksTruncated: false,
        pagesTruncated: false,
        truncated: false,
      },
    },
    gaps: [
      {
        id: "gap-1",
        gapType: "outdatedDocument",
        severity: "high",
        explanation: "Security spec changed after work started.",
        ruleId: "requirementChange",
        ruleVersion: "v1",
        detectedAt: CHECKED,
        evidence: [
          {
            sourceId: "page:sec-spec",
            kind: "confluencePage",
            title: "Security Spec",
            url: "https://example.atlassian.net/wiki/spaces/SEC/pages/101",
            sourceUpdatedAt: CHECKED,
            snapshotVersion: "4",
            excerpt: null,
          },
          {
            sourceId: "page:adr-008",
            kind: "confluencePage",
            title: "ADR-008 Token Rotation",
            url: "https://example.atlassian.net/wiki/spaces/ARCH/pages/202",
            sourceUpdatedAt: PREV_CHECKED,
            snapshotVersion: "2",
            excerpt: null,
          },
        ],
        blockEvidenceIds: ["page:sec-spec#a1b2c3d4e5f6a7b8"],
        section: {
          sectionId: "sec:1",
          headingPath: ["Security", "Token Rotation"],
          changeKind: "requirementChanged",
        },
      },
      {
        id: "gap-2",
        gapType: "closedDependency",
        severity: "medium",
        explanation: "Upstream blocker needs review.",
        ruleId: "closedDependency",
        ruleVersion: "v1",
        detectedAt: CHECKED,
        evidence: [
          {
            sourceId: "jira:AUTH-142",
            kind: "jiraIssue",
            title: "AUTH-142 Blocker",
            url: "https://example.atlassian.net/browse/AUTH-142",
            sourceUpdatedAt: PREV_CHECKED,
            snapshotVersion: null,
            excerpt: null,
          },
        ],
      },
    ],
    hiddenGapCount: 1,
    suppressedEvidenceCount: 2,
    coverage: {
      issueRead: 1,
      pagesWithContent: 2,
      pagesEmpty: 0,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 1,
      pagesUnreadable: 1,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    identityMode: "asUser",
    checkedAt: CHECKED,
    lastCheckedAt: PREV_CHECKED,
    temporalDrift: [{ documentId: "page:sec-spec" }],
    blastRadius: {
      totalScore: 0.85,
      activeCount: 1,
      truncated: false,
      affected: [
        {
          entityId: "jira:QA-38",
          workItemKey: "QA-38",
          depth: 1,
          score: 0.85,
          path: [
            {
              fromId: "AUTH-145",
              toId: "jira:QA-38",
              edgeType: "blocks",
              evidenceSourceId: "page:sec-spec",
              weight: 1.0,
            },
          ],
        },
      ],
    },
    codeMatches: [
      {
        path: "src/core/auth.ts",
        score: 0.9,
        matchedTerms: ["token", "rotation"],
        symbols: ["rotateToken"],
      },
    ],
    ...overrides,
  };
}

test("buildContextDiagramFromIssue classifies nodes and adds neutral restricted node", () => {
  const data = makeIssueContext();
  const { nodes, edges } = buildContextDiagramFromIssue(data);

  assert.ok(nodes.some((n) => n.kind === "spec" && n.sourceId === "page:sec-spec"));
  assert.ok(nodes.some((n) => n.kind === "decision" && n.sourceId === "page:adr-008"));
  assert.ok(nodes.some((n) => n.kind === "blocker" && n.sourceId === "jira:AUTH-142"));
  assert.ok(nodes.some((n) => n.kind === "current" && n.id === "AUTH-145" && n.status === "temporal_drift"));
  assert.ok(nodes.some((n) => n.kind === "downstream" && n.label === "QA-38"));

  const restricted = nodes.find((n) => n.kind === "restricted");
  assert.ok(restricted);
  assert.equal(restricted.label, "Restricted source");
  assert.equal(restricted.status, "restricted");
  assert.equal(restricted.restricted, true);
  assert.equal(restricted.suppressedCount, 2);
  assert.equal(restricted.url, undefined);
  assert.equal(restricted.sourceId, undefined);
  assert.equal(restricted.hash, undefined);

  assert.ok(edges.some((e) => e.linkLabel === "requirementChanged"));
  assert.ok(edges.some((e) => e.linkLabel === "blocks"));
  assert.ok(edges.some((e) => e.linkLabel === "restricted"));
});

test("buildContextDiagramFromIssue marks ready when assessment is ready with no drift", () => {
  const data = makeIssueContext({
    gaps: [],
    temporalDrift: [],
    suppressedEvidenceCount: 0,
    blastRadius: null,
    assessment: {
      state: "ready",
      detection: "no_gaps",
      score: 1,
      coverageReasons: [],
      computedAt: CHECKED,
      ruleVersion: "v1",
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
    },
  });
  const { nodes } = buildContextDiagramFromIssue(data);
  const current = nodes.find((n) => n.kind === "current");
  assert.ok(current);
  assert.equal(current.status, "ready");
  assert.equal(nodes.some((n) => n.kind === "restricted"), false);
});

test("layoutContextGraph produces non-overlapping bounding boxes", () => {
  const { nodes, edges } = buildContextDiagramFromIssue(makeIssueContext());
  const layout = layoutContextGraph(nodes, edges);

  assert.ok(layout.width > 0);
  assert.ok(layout.height > 0);
  assert.equal(layout.nodes.length, nodes.length);

  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[j]!;
      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      assert.equal(overlaps, false, `Nodes ${a.id} and ${b.id} overlap`);
    }
  }
});

test("buildGuidedWorkflowSteps produces role-specific steps for all 5 profiles", () => {
  const data = makeIssueContext();
  const cases = [
    { role: "developer", familiarity: "onboarding", label: "Junior / Onboarding" },
    { role: "developer", familiarity: "working", label: "Senior" },
    { role: "tech-lead", familiarity: "working", label: "Tech Lead" },
    { role: "qa", familiarity: "working", label: "QA" },
    { role: "pm", familiarity: "working", label: "PM" },
  ];

  for (const c of cases) {
    assert.equal(resolveProfileLabel(c.role, c.familiarity), c.label);
    const steps = buildGuidedWorkflowSteps({
      issueKey: "AUTH-145",
      role: c.role,
      familiarity: c.familiarity,
      gaps: data.gaps,
      codeMatches: data.codeMatches,
      blastRadius: data.blastRadius,
      temporalDrift: data.temporalDrift,
      suppressedCount: data.suppressedEvidenceCount,
    });
    assert.ok(steps.length >= 3, `Expected >=3 steps for ${c.label}`);
    assert.equal(steps[0]!.stepNumber, 1);
  }
});

test("buildSelfContainedExportHtml is CSP-safe, escapes markup, and omits restricted metadata", () => {
  const xssData = makeIssueContext({
    gaps: [
      {
        id: "gap-xss",
        gapType: "contradiction",
        severity: "high",
        explanation: "Contradiction detected.",
        ruleId: "contradiction",
        ruleVersion: "v1",
        detectedAt: CHECKED,
        evidence: [
          {
            sourceId: "page:safe-1",
            kind: "confluencePage",
            title: `<script>alert("xss")</script> Spec`,
            url: "javascript:alert(1)",
            sourceUpdatedAt: CHECKED,
            snapshotVersion: "1",
            excerpt: null,
          },
        ],
      },
    ],
  });

  const { nodes, edges } = buildContextDiagramFromIssue(xssData);
  const steps = buildGuidedWorkflowSteps({
    issueKey: "AUTH-145",
    role: "tech-lead",
    gaps: xssData.gaps,
    suppressedCount: xssData.suppressedEvidenceCount,
  });

  const svg = renderContextDiagramSvg(layoutContextGraph(nodes, edges));
  assert.ok(svg.includes("<svg"));
  assert.ok(svg.includes("Restricted source"));
  assert.equal(svg.includes("<script>"), false);

  const html = buildSelfContainedExportHtml({
    title: "Context Map AUTH-145",
    issueKey: "AUTH-145",
    checkedAt: CHECKED,
    lastCheckedAt: PREV_CHECKED,
    profileLabel: "Tech Lead",
    viewMode: "graph",
    nodes,
    edges,
    steps,
    suppressedCount: 2,
  });

  assert.ok(html.includes("<!doctype html>"));
  assert.ok(html.includes("<svg"));
  assert.ok(html.includes(PREV_CHECKED));
  assert.ok(html.includes("Temporal Drift"));
  assert.ok(html.includes("Contradiction"));
  assert.ok(html.includes("Restricted"));
  assert.equal(/<script\b/i.test(html), false, "Exported HTML must contain zero script tags");
  assert.equal(/<link\b/i.test(html), false, "Exported HTML must contain zero external link tags");
  assert.equal(html.includes("javascript:alert"), false, "Unsafe URL scheme must be stripped");
});
