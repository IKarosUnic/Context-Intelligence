import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import {
  buildImplementationSyncProposal,
  evaluatePreFlight,
  simulateWhatIfDownstream,
} from "../src/core/impact.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";
import { sectionsFromXhtml } from "../src/core/adfDiff.ts";
import { fixedClock } from "../src/core/hooks.ts";
import type { HydratedIssueContext } from "../src/core/hydration.ts";
import type { SourceRecord } from "../src/core/types.ts";
import { createEntityStore } from "../src/adapters/store.ts";
import {
  dismissImplementationSyncProposal,
  loadImplementationSyncProposals,
  saveImplementationSyncProposal,
} from "../src/adapters/implementationSync.ts";
import { handleRovoAction } from "../src/events/rovoAction.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";
import { buildContextDiagramFromIssue } from "../static/main-custom-ui/src/shared/exportContextDiagram.ts";

register("./support/bridgeStubLoader.mjs", import.meta.url);
const { parseIssueContext } = await import(
  "../static/main-custom-ui/src/shared/context.ts"
);

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-12T18:00:00.000Z";

const ISSUE: SourceRecord = {
  id: "jira:CI-10",
  cloudId: CLOUD,
  kind: "jiraIssue",
  sourceId: "CI-10",
  url: "https://example.atlassian.net/browse/CI-10",
  title: "Enforce 5 minute OAuth token TTL",
  excerpt: null,
  contentHash: "a".repeat(64),
  snapshotVersion: NOW,
  sourceUpdatedAt: NOW,
  ingestedAt: NOW,
  lastSeenAt: NOW,
  bodyState: "present",
  textOwnerAccountId: "acc-1",
  statusCategory: "indeterminate",
  statusName: "In Progress",
  startedAt: "2026-12-10T00:00:00.000Z",
  assigneeAccountId: "acc-1",
  deleted: false,
  truncated: false,
};

const PAGE: SourceRecord = {
  id: "page:4423682",
  cloudId: CLOUD,
  kind: "confluencePage",
  sourceId: "4423682",
  url: "https://example.atlassian.net/wiki/pages/4423682",
  title: "Authentication Policy",
  excerpt: null,
  contentHash: "b".repeat(64),
  snapshotVersion: "4",
  sourceUpdatedAt: NOW,
  ingestedAt: NOW,
  lastSeenAt: NOW,
  bodyState: "present",
  textOwnerAccountId: "acc-1",
  statusCategory: null,
  assigneeAccountId: null,
  deleted: false,
  truncated: false,
  hasContent: true,
};

describe("P3+: Pre-Flight Gate (evaluatePreFlight & panel integration)", () => {
  it("returns clear_to_code only when assessment is ready with zero conflicts, drift, or gaps", () => {
    const res = evaluatePreFlight({
      assessment: { state: "ready", detection: "no_gaps", coverageReasons: [] },
      gaps: [],
      contradictions: [],
      temporalDriftCount: 0,
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
    });
    assert.equal(res.status, "clear_to_code");
    assert.equal(res.conflictCount, 0);
    assert.equal(res.driftCount, 0);
  });

  it("returns hold_conflicts when verified contradictions exist", () => {
    const res = evaluatePreFlight({
      assessment: { state: "ready", detection: "no_gaps", coverageReasons: [] },
      gaps: [],
      contradictions: [{ id: "c1", subject: "access token ttl" }],
      temporalDriftCount: 1,
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
    });
    assert.equal(res.status, "hold_conflicts");
    assert.equal(res.conflictCount, 1);
    assert.equal(res.driftCount, 1);
  });

  it("returns hold_unreviewed_drift when temporal drift or hidden gaps exist", () => {
    const driftRes = evaluatePreFlight({
      assessment: { state: "needs_attention", detection: "gaps_found", coverageReasons: [] },
      gaps: [{ gapType: "outdatedDocument", ruleId: "requirementChange" }],
      contradictions: [],
      temporalDriftCount: 1,
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
    });
    assert.equal(driftRes.status, "hold_unreviewed_drift");
    assert.equal(driftRes.driftCount, 1);

    const hiddenRes = evaluatePreFlight({
      assessment: null,
      gaps: [],
      contradictions: [],
      temporalDriftCount: 0,
      hiddenGapCount: 2,
      suppressedEvidenceCount: 2,
    });
    assert.equal(hiddenRes.status, "hold_unreviewed_drift");
    assert.equal(hiddenRes.suppressedCount, 2);
  });

  it("suppresses unverified contradictions in buildIssueContextResponse (P11)", () => {
    const resp = buildIssueContextResponse({
      issue: ISSUE,
      pages: [PAGE],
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
      verifiedSourceIds: new Set([ISSUE.id, PAGE.id]),
      checkedAt: NOW,
      cloudId: CLOUD,
      contradictions: [
        {
          id: "c-verified",
          subject: "access token ttl",
          kind: "quantity",
          sourceA: { sourceId: ISSUE.id, blockHash: "1111111111111111", text: "60 minutes", headingPath: [] },
          sourceB: { sourceId: PAGE.id, blockHash: "2222222222222222", text: "5 minutes", headingPath: ["Policy"] },
          reason: "TTL mismatch",
          evidenceClass: "confirmed",
        },
        {
          id: "c-secret",
          subject: "secret ttl",
          kind: "quantity",
          sourceA: { sourceId: ISSUE.id, blockHash: "1111111111111111", text: "60 minutes", headingPath: [] },
          sourceB: { sourceId: "page:999999", blockHash: "3333333333333333", text: "secret", headingPath: ["Secret"] },
          reason: "Hidden mismatch",
          evidenceClass: "confirmed",
        },
      ],
    });
    assert.equal(resp.contradictions?.length, 1);
    assert.equal(resp.contradictions?.[0]?.id, "c-verified");
    assert.equal(resp.hiddenGapCount, 1);
    assert.equal(resp.preFlight?.status, "hold_conflicts");
  });
});

describe("P3+: What-If Graph Simulator", () => {
  it("walks downstream nodes from Confluence Spec through Current Issue to Code Modules and Downstream Impact", () => {
    const { nodes, edges } = buildContextDiagramFromIssue({
      issue: {
        key: "CI-10",
        summary: "Enforce 5 minute OAuth token TTL",
        url: "https://example.atlassian.net/browse/CI-10",
        updatedAt: NOW,
      },
      assessment: null,
      gaps: [
        {
          id: "g1",
          gapType: "outdatedDocument",
          severity: "high",
          explanation: "Spec updated",
          ruleId: "requirementChange",
          ruleVersion: "v1",
          detectedAt: NOW,
          evidence: [
            {
              sourceId: "page:4423682",
              kind: "confluencePage",
              title: "Authentication Policy",
              url: "https://example.atlassian.net/wiki/pages/4423682",
              sourceUpdatedAt: NOW,
              snapshotVersion: "4",
              excerpt: null,
            },
          ],
        },
      ],
      hiddenGapCount: 0,
      suppressedEvidenceCount: 1,
      coverage: {
        issueRead: 1,
        pagesWithContent: 1,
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
      identityMode: "asUser",
      checkedAt: NOW,
      lastCheckedAt: null,
      codeMatches: [
        {
          path: "src/core/auth.ts",
          score: 2,
          matchedTerms: ["token", "ttl"],
          symbols: ["rotateToken"],
        },
      ],
      blastRadius: {
        totalScore: 1,
        activeCount: 1,
        truncated: false,
        affected: [
          {
            entityId: "jira:QA-38",
            workItemKey: "QA-38",
            depth: 1,
            score: 1,
            path: [
              {
                fromId: "CI-10",
                toId: "jira:QA-38",
                edgeType: "blocks",
                evidenceSourceId: "page:4423682",
                weight: 1,
              },
            ],
          },
        ],
      },
    });

    assert.ok(nodes.some((n) => n.kind === "code" && n.label === "src/core/auth.ts"));

    const sim = simulateWhatIfDownstream(nodes, edges, "page:4423682");
    assert.ok(sim.impactedNodeIds.includes("CI-10"));
    assert.ok(sim.impactedNodeIds.includes("code:src/core/auth.ts"));
    assert.ok(sim.impactedNodeIds.includes("jira:QA-38"));
    assert.equal(sim.impactedNodeIds.includes("restricted:summary"), false);

    const qaRisk = sim.affected.find((a) => a.id === "jira:QA-38");
    assert.equal(qaRisk?.risk, "blocked_risk");
    const codeRisk = sim.affected.find((a) => a.id === "code:src/core/auth.ts");
    assert.equal(codeRisk?.risk, "drift_risk");
  });
});

describe("P3+: Bidirectional MCP propose-implementation-sync", () => {
  const pageDoc = sectionsFromXhtml(
    "<h2>Session Standard</h2><p>Access tokens must expire after 60 minutes.</p>",
  );

  it("validates changedFiles against Graphify index and builds non-mutating Jira & Confluence proposals", () => {
    const proposal = buildImplementationSyncProposal({
      issueKey: "CI-10",
      changedFiles: ["src/core/auth.ts", "src/new-unindexed.ts", "../escape.ts"],
      implementationSummary: "Updated access tokens to expire after 5 minutes with rotation.",
      codeIndex: {
        project: "ctx",
        generatedAt: NOW,
        modules: [
          { path: "src/core/auth.ts", symbols: ["rotateToken", "verifyToken"] },
        ],
      },
      linkedDocuments: [{ sourceId: PAGE.id, document: pageDoc }],
      verifiedEvidenceIds: [PAGE.id],
      createdAt: NOW,
    });

    assert.equal(proposal.requiresUserApproval, true);
    assert.equal(proposal.autoApplied, false);
    assert.equal(proposal.fileValidation.indexAvailable, true);
    assert.deepEqual(
      proposal.fileValidation.verifiedFiles.map((f) => f.path),
      ["src/core/auth.ts"],
    );
    assert.deepEqual(proposal.fileValidation.unindexedFiles, ["src/new-unindexed.ts"]);
    assert.deepEqual(proposal.fileValidation.invalidPaths, ["../escape.ts"]);
    assert.equal(proposal.confluenceProposals.length, 1);
    assert.equal(proposal.confluenceProposals[0]?.pageId, "4423682");
    assert.ok(proposal.jiraProposal.proposedNote.includes("src/core/auth.ts"));
  });

  it("hydrates asUser, stores proposal in tenant KVS for panel approval, and enforces asUser fail-closed", async () => {
    const backend = createFakeStorage();
    const store = createEntityStore({
      backend,
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });

    const hydrated: HydratedIssueContext = {
      response: buildIssueContextResponse({
        issue: ISSUE,
        pages: [PAGE],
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
        verifiedSourceIds: new Set([ISSUE.id, PAGE.id]),
        checkedAt: NOW,
        cloudId: CLOUD,
      }),
      gaps: [],
      verifiedSourceIds: new Set([ISSUE.id, PAGE.id]),
      edges: [],
      issue: ISSUE,
      pages: [PAGE],
      sectionTrees: [],
      linkedDocuments: [{ sourceId: PAGE.id, document: pageDoc }],
    };

    // Denied user fails closed before tool runs
    const denied = await handleRovoAction(
      {
        context: { moduleKey: "propose-implementation-sync", cloudId: CLOUD },
        issueId: "CI-10",
        changedFiles: "src/core/auth.ts",
        implementationSummary: "Enforced 5 minute access token expiry.",
      },
      undefined,
      {
        hydrate: async () => hydrated,
        asUserCheck: async () => false,
        now: () => NOW,
      },
    );
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.reason, "AS_USER_REQUIRED");
    }

    // Verified user saves proposal to KVS without writing Jira/Confluence
    const outcome = await handleRovoAction(
      {
        context: { moduleKey: "propose-implementation-sync", cloudId: CLOUD },
        issueId: "CI-10",
        changedFiles: "src/core/auth.ts, src/extra.ts",
        implementationSummary: "Enforced 5 minute access token expiry.",
      },
      undefined,
      {
        hydrate: async () => hydrated,
        asUserCheck: async () => true,
        now: () => NOW,
        loadCodeIndex: async () => ({
          savedAt: NOW,
          index: {
            project: "ctx",
            generatedAt: NOW,
            modules: [{ path: "src/core/auth.ts", symbols: ["rotateToken"] }],
          },
        }),
        saveSyncProposal: (cid, prop) => saveImplementationSyncProposal(cid, prop, store),
      },
    );

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      const result = outcome.invocation.result as {
        proposalId: string;
        storedForPanelApproval: boolean;
        autoApplied: boolean;
      };
      assert.equal(result.autoApplied, false);
      assert.equal(result.storedForPanelApproval, true);

      const loaded = await loadImplementationSyncProposals(CLOUD, "CI-10", store);
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0]?.proposalId, result.proposalId);

      // Tenant isolation check
      const otherStore = createEntityStore({
        backend,
        cloudId: "other-cloud",
        clock: fixedClock(NOW),
      });
      const otherTenant = await loadImplementationSyncProposals("other-cloud", "CI-10", otherStore);
      assert.equal(otherTenant.length, 0);

      await dismissImplementationSyncProposal(CLOUD, "CI-10", result.proposalId, store);
      const afterDismiss = await loadImplementationSyncProposals(CLOUD, "CI-10", store);
      assert.equal(afterDismiss.length, 0);
    }
  });

  it("refuses Rovo write actions when approved !== true", async () => {
    const syncRefused = await handleRovoAction({
      context: { moduleKey: "sync-issue-acceptance-criteria", cloudId: CLOUD },
      issueId: "CI-10",
      approved: false,
      criteria: "Access tokens expire in 5m",
    });
    assert.deepEqual(syncRefused, {
      ok: false,
      tool: "sync-issue-acceptance-criteria",
      reason: "NOT_APPROVED",
    });

    const patchRefused = await handleRovoAction({
      context: { moduleKey: "apply-confluence-section-patch", cloudId: CLOUD },
      pageId: "4423682",
      approved: false,
      targetBlockHash: "a1b2c3d4e5f6a7b8",
      replacementText: "Updated",
    });
    assert.deepEqual(patchRefused, {
      ok: false,
      tool: "apply-confluence-section-patch",
      reason: "NOT_APPROVED",
    });
  });

  it("parses preFlight, contradictions, and pendingSyncProposals safely in UI context parser", () => {
    const parsed = parseIssueContext({
      issue: { key: "CI-10", summary: "Token TTL", url: "https://x/CI-10", updatedAt: NOW },
      assessment: {
        state: "needs_attention",
        detection: "gaps_found",
        score: 0.5,
        coverageReasons: [],
        computedAt: NOW,
        ruleVersion: "v1",
        coverage: {},
      },
      gaps: [],
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
      coverage: {},
      identityMode: "asUser",
      checkedAt: NOW,
      lastCheckedAt: null,
      preFlight: {
        status: "hold_conflicts",
        label: "HOLD — CONFLICTS",
        headline: "Stop",
        reasons: ["1 conflict"],
        conflictCount: 1,
        driftCount: 0,
        blockingGapCount: 0,
        suppressedCount: 0,
      },
      contradictions: [
        {
          id: "c1",
          subject: "token ttl",
          kind: "quantity",
          sourceA: { sourceId: "jira:CI-10", blockHash: "aaaa", text: "60m", headingPath: [] },
          sourceB: { sourceId: "page:4423682", blockHash: "bbbb", text: "5m", headingPath: ["Policy"] },
          reason: "Mismatch",
        },
      ],
      pendingSyncProposals: [
        {
          proposalId: "sync:CI-10:123",
          issueKey: "CI-10",
          createdAt: NOW,
          requiresUserApproval: true,
          autoApplied: false,
          implementationSummary: "Updated TTL to 5m",
          fileValidation: {
            indexAvailable: true,
            verifiedFiles: [{ path: "src/core/auth.ts", symbols: ["rotateToken"] }],
            unindexedFiles: [],
            invalidPaths: [],
          },
          jiraProposal: {
            issueKey: "CI-10",
            proposedNote: "Note",
            proposedCriteria: ["5m TTL"],
            evidenceIds: ["page:4423682#bbbb"],
          },
          confluenceProposals: [
            {
              pageId: "4423682",
              sourceId: "page:4423682",
              headingPath: ["Policy"],
              targetBlockHash: "bbbb",
              currentText: "60m",
              proposedReplacementText: "5m",
              evidenceIds: ["page:4423682#bbbb"],
            },
          ],
        },
      ],
    });

    assert.equal(parsed.preFlight?.status, "hold_conflicts");
    assert.equal(parsed.contradictions?.length, 1);
    assert.equal(parsed.pendingSyncProposals?.length, 1);
    assert.equal(parsed.pendingSyncProposals?.[0]?.confluenceProposals[0]?.pageId, "4423682");
  });
});
