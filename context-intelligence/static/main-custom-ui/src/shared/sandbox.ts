/** Local demo dataset. Clearly labelled; never used as verified evidence. */
export interface SandboxNode { id: string; label: string; kind: "spec" | "decision" | "issue" | "gap"; hash: string; updatedAt: string; startedAt?: string; }
export interface SandboxEdge { from: string; to: string; type: "documentsWorkItem" | "blocks" | "dependsOn" | "linksTo"; weight: number; }
export const SANDBOX_NODES: SandboxNode[] = [
  { id: "page:sec-spec", label: "Security Spec", kind: "spec", hash: "a1b2c3d4e5f6a7b8", updatedAt: "2026-12-10T08:00:00.000Z" },
  { id: "page:adr-008", label: "ADR-008", kind: "decision", hash: "b2c3d4e5f6a7b8c9", updatedAt: "2026-12-10T07:00:00.000Z" },
  { id: "jira:AUTH-145", label: "AUTH-145", kind: "issue", hash: "c3d4e5f6a7b8c9d0", updatedAt: "2026-12-09T09:00:00.000Z", startedAt: "2026-12-09T09:00:00.000Z" },
  { id: "jira:AUTH-142", label: "AUTH-142", kind: "issue", hash: "d4e5f6a7b8c9d0e1", updatedAt: "2026-12-08T10:00:00.000Z", startedAt: "2026-12-08T10:00:00.000Z" },
  { id: "jira:QA-38", label: "QA-38", kind: "issue", hash: "e5f6a7b8c9d0e1f2", updatedAt: "2026-12-08T11:00:00.000Z" },
];
export const SANDBOX_EDGES: SandboxEdge[] = [
  { from: "page:sec-spec", to: "jira:AUTH-145", type: "documentsWorkItem", weight: 0.85 },
  { from: "page:adr-008", to: "page:sec-spec", type: "linksTo", weight: 0.35 },
  { from: "jira:AUTH-142", to: "jira:AUTH-145", type: "dependsOn", weight: 0.85 },
  { from: "jira:AUTH-145", to: "jira:QA-38", type: "blocks", weight: 1.0 },
];
export interface SandboxResult { affected: string[]; scores: Record<string, number>; drift: boolean; total: number; }

/** L6: the four deterministic Rovo/MCP tools, exercised on sandbox data. */
export type SandboxRovoTool =
  | "get-issue-context-brief"
  | "analyze-blast-radius"
  | "detect-temporal-drift"
  | "explain-section-diff";

export const SANDBOX_ROVO_TOOLS: Array<{ name: SandboxRovoTool; label: string }> = [
  { name: "get-issue-context-brief", label: "Context brief" },
  { name: "analyze-blast-radius", label: "Blast radius" },
  { name: "detect-temporal-drift", label: "Temporal drift" },
  { name: "explain-section-diff", label: "Section diff" },
];

export interface SandboxToolRun {
  tool: SandboxRovoTool;
  request: unknown;
  response: unknown;
  evidenceIds: string[];
}

const SANDBOX_DETECTED_AT = "2026-12-10T09:00:00.000Z";
const SANDBOX_BLOCK_OLD = "a1b2c3d4e5f6a7b8";
const SANDBOX_BLOCK_NEW = "b2c3d4e5f6a7b8c9";

function sandboxIssue() {
  return {
    id: "jira:AUTH-145",
    cloudId: "sandbox",
    kind: "jiraIssue",
    sourceId: "AUTH-145",
    url: "https://example.invalid/browse/AUTH-145",
    title: null,
    excerpt: null,
    contentHash: "c3d4e5f6a7b8c9d0",
    snapshotVersion: null,
    sourceUpdatedAt: "2026-12-09T09:00:00.000Z",
    ingestedAt: SANDBOX_DETECTED_AT,
    lastSeenAt: SANDBOX_DETECTED_AT,
    bodyState: "present",
    textOwnerAccountId: null,
    statusCategory: "indeterminate",
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
    startedAt: "2026-12-09T09:00:00.000Z",
  };
}

function sandboxPage() {
  return {
    id: "page:sec-spec",
    cloudId: "sandbox",
    kind: "confluencePage",
    sourceId: "sec-spec",
    url: "https://example.invalid/wiki/sec-spec",
    title: null,
    excerpt: null,
    contentHash: "a1b2c3d4e5f6a7b8",
    snapshotVersion: "4",
    sourceUpdatedAt: "2026-12-10T08:00:00.000Z",
    ingestedAt: SANDBOX_DETECTED_AT,
    lastSeenAt: SANDBOX_DETECTED_AT,
    bodyState: "present",
    textOwnerAccountId: null,
    statusCategory: null,
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
    hasContent: true,
  };
}

function sandboxGap() {
  return {
    id: "gap:jira:AUTH-145:requirementChange:demo",
    cloudId: "sandbox",
    workItemId: "jira:AUTH-145",
    gapType: "outdatedDocument",
    severity: "high",
    evidenceIds: ["jira:AUTH-145", `page:sec-spec#${SANDBOX_BLOCK_OLD}`],
    evidenceClass: "confirmed",
    ruleId: "requirementChange",
    ruleVersion: "v1",
    explanation: "Section \"Acceptance criteria\" of the linked page changed its requirement content.",
    detectedAt: SANDBOX_DETECTED_AT,
    sectionId: "sec:demo",
    headingPath: ["Acceptance criteria"],
    changeKind: "requirementChanged",
  };
}

/**
 * Build the exact request and a deterministic demo response for one tool.
 * Sandbox data only: never presented as verified evidence.
 */
export function runSandboxRovoTool(tool: SandboxRovoTool): SandboxToolRun {
  const issue = sandboxIssue();
  const page = sandboxPage();
  const gap = sandboxGap();
  const verifiedEvidenceIds = [issue.id, page.id, `page:sec-spec#${SANDBOX_BLOCK_OLD}`];

  if (tool === "get-issue-context-brief") {
    const request = {
      gaps: [gap],
      verifiedEvidenceIds,
      sections: [
        {
          sectionId: "sec:demo",
          headingPath: ["Acceptance criteria"],
          changeKind: "requirementChanged",
          evidence: [{ sourceId: "page:sec-spec", blockHash: SANDBOX_BLOCK_OLD }],
        },
      ],
    };
    return {
      tool,
      request,
      response: {
        title: "Context for developer (implementation)",
        summary: "Working view — key findings first. Readiness was not changed by this brief.",
        bullets: [
          {
            text: "CRITICAL: 1 finding(s) need review from page:sec-spec.",
            evidenceIds: ["jira:AUTH-145", `page:sec-spec#${SANDBOX_BLOCK_OLD}`],
          },
          {
            text: "requirementChanged in Acceptance criteria of page:sec-spec.",
            evidenceIds: [`page:sec-spec#${SANDBOX_BLOCK_OLD}`],
          },
        ],
        evidenceIds: ["jira:AUTH-145", `page:sec-spec#${SANDBOX_BLOCK_OLD}`],
        readinessUnchanged: true,
        profileApplied: true,
      },
      evidenceIds: ["jira:AUTH-145", `page:sec-spec#${SANDBOX_BLOCK_OLD}`],
    };
  }

  if (tool === "analyze-blast-radius") {
    const request = {
      edges: SANDBOX_EDGES.map((edge, index) => ({
        id: `sandbox-edge-${index}`,
        cloudId: "sandbox",
        fromId: edge.from,
        toId: edge.to,
        type: edge.type,
        evidenceSourceId: "page:sec-spec",
        validFrom: SANDBOX_DETECTED_AT,
        firstSeenAt: SANDBOX_DETECTED_AT,
        lastSeenAt: SANDBOX_DETECTED_AT,
      })),
      startId: "page:sec-spec",
      maxDepth: 3,
    };
    const simulation = runSandboxSimulation("2026-12-10T08:00:00.000Z");
    return {
      tool,
      request,
      response: {
        triggerId: "page:sec-spec",
        totalScore: simulation.total,
        activeCount: simulation.affected.length,
        affected: simulation.affected.map((id, index) => ({
          entityId: id,
          depth: index + 1,
          score: simulation.scores[id] ?? 0,
          path: [{ fromId: "page:sec-spec", toId: id, edgeType: "documentsWorkItem", evidenceSourceId: "page:sec-spec" }],
        })),
        truncated: false,
      },
      evidenceIds: ["page:sec-spec", ...simulation.affected],
    };
  }

  if (tool === "detect-temporal-drift") {
    const request = { issue, documents: [page], detectedAt: SANDBOX_DETECTED_AT };
    const deltaMs = Date.parse(page.sourceUpdatedAt) - Date.parse(issue.startedAt);
    return {
      tool,
      request,
      response: {
        facts: [
          {
            workItemId: issue.id,
            documentId: page.id,
            startedAt: issue.startedAt,
            documentUpdatedAt: page.sourceUpdatedAt,
            deltaMs,
            detectedAt: SANDBOX_DETECTED_AT,
            evidenceIds: [issue.id, page.id],
          },
        ],
        gaps: [
          {
            id: "gap:jira:AUTH-145:temporalDrift:demo",
            ruleId: "temporalDrift",
            severity: "high",
            evidenceIds: [issue.id, page.id],
            detectedAt: SANDBOX_DETECTED_AT,
          },
        ],
      },
      evidenceIds: [issue.id, page.id],
    };
  }

  const request = {
    sourceId: "page:sec-spec",
    before: `<h2>Acceptance criteria</h2><p>The retry MUST show an error after two failures.</p>`,
    after: `<h2>Acceptance criteria</h2><p>The retry MUST show an error after three failures.</p>`,
    format: "xhtml",
    issue,
    detectedAt: SANDBOX_DETECTED_AT,
  };
  return {
    tool,
    request,
    response: {
      sourceId: "page:sec-spec",
      diff: {
        changes: [
          {
            sectionId: "sec:demo",
            headingPath: ["Acceptance criteria"],
            changeKind: "requirementChanged",
            addedBlockHashes: [SANDBOX_BLOCK_NEW],
            removedBlockHashes: [SANDBOX_BLOCK_OLD],
          },
        ],
        requirementChangeCount: 1,
        truncated: false,
      },
      explanation:
        "Acceptance criteria: requirement content changed, 1 added and 1 removed block(s).",
      gaps: [gap],
    },
    evidenceIds: [`page:sec-spec#${SANDBOX_BLOCK_OLD}`, `page:sec-spec#${SANDBOX_BLOCK_NEW}`],
  };
}
export function runSandboxSimulation(changedAt: string): SandboxResult {
  const scores: Record<string, number> = {};
  const adj = new Map<string, SandboxEdge[]>();
  for (const e of SANDBOX_EDGES) { adj.set(e.from, [...(adj.get(e.from) ?? []), e]); adj.set(e.to, [...(adj.get(e.to) ?? []), { ...e, from: e.to, to: e.from }]); }
  const visited = new Set<string>(["page:sec-spec"]);
  const queue: Array<{ id: string; depth: number; score: number }> = [{ id: "page:sec-spec", depth: 0, score: 1 }];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.depth >= 5) continue;
    for (const e of adj.get(cur.id) ?? []) {
      if (visited.has(e.to)) continue;
      visited.add(e.to);
      const s = Math.round(cur.score * e.weight * Math.pow(0.8, cur.depth) * 10000) / 10000;
      scores[e.to] = s;
      queue.push({ id: e.to, depth: cur.depth + 1, score: s });
    }
  }
  const drift = SANDBOX_NODES.some((n) => n.startedAt && n.startedAt < changedAt && n.kind === "issue");
  return { affected: Object.keys(scores), scores, drift, total: Math.round(Object.values(scores).reduce((a, b) => a + b, 0) * 10000) / 10000 };
}
