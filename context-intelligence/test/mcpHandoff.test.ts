import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleRovoAction } from "../src/events/rovoAction.ts";
import type { HydratedIssueContext } from "../src/core/hydration.ts";
import { sectionsFromXhtml } from "../src/core/adfDiff.ts";
import type { SourceRecord } from "../src/core/types.ts";
import type { IssueContextResponse } from "../src/core/panel.ts";

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-12T12:00:00.000Z";
const ISSUE: SourceRecord = { id: "jira:CI-1", cloudId: CLOUD, kind: "jiraIssue", sourceId: "CI-1", url: "https://example", title: "Token TTL", excerpt: null, contentHash: "a".repeat(64), snapshotVersion: NOW, sourceUpdatedAt: NOW, ingestedAt: NOW, lastSeenAt: NOW, bodyState: "present", textOwnerAccountId: "acc1", statusCategory: "indeterminate", statusName: "In Progress", startedAt: "2026-12-10T00:00.000Z", assigneeAccountId: "acc1", deleted: false, truncated: false };
const issueDoc = sectionsFromXhtml("<p>The access token TTL must be 60 minutes.</p>");
const pageDoc = sectionsFromXhtml("<p>The access token TTL must be 15 minutes.</p>");
const pageRecord: SourceRecord = { id: "page:900", cloudId: CLOUD, kind: "confluencePage", sourceId: "900", url: "https://example", title: "Token spec", excerpt: null, contentHash: "b".repeat(64), snapshotVersion: "3", sourceUpdatedAt: NOW, ingestedAt: NOW, lastSeenAt: NOW, bodyState: "present", textOwnerAccountId: "acc1", statusCategory: null, assigneeAccountId: null, deleted: false, truncated: false, hasContent: true };
const response: IssueContextResponse = { issue: { key: "CI-1", summary: "Token TTL", url: "https://example", updatedAt: NOW }, assessment: null, gaps: [], hiddenGapCount: 0, suppressedEvidenceCount: 0, coverage: { issueRead: 1, pagesWithContent: 1, pagesEmpty: 0, pagesBodyUnavailable: 0, pagesNotFound: 0, pagesForbidden: 0, pagesUnreadable: 0, pagesNotChecked: 0, linksTruncated: false, pagesTruncated: false, truncated: false }, identityMode: "asUser", checkedAt: NOW, lastCheckedAt: null };

describe("MCP handoff package", () => {
  function expectContradiction(outcome: Awaited<ReturnType<typeof handleRovoAction>>) {
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const res = outcome.invocation.result as { contradictions?: Array<{ id: string; subject: string; sourceA: string; sourceB: string }> };
    assert.ok(res.contradictions, "contradictions present");
    assert.ok(res.contradictions!.length > 0);
    assert.equal(res.contradictions![0]!.subject, "access token ttl");
    assert.ok(res.contradictions![0]!.sourceA.includes("#"));
    assert.ok(res.contradictions![0]!.sourceB.includes("#"));
  }

  it("computes verified contradictions for the handoff tool", async () => {
    const hydrated: HydratedIssueContext = {
      response,
      gaps: [],
      verifiedSourceIds: new Set([ISSUE.id, pageRecord.id]),
      edges: [],
      issue: ISSUE,
      pages: [pageRecord],
      sectionTrees: [{ sourceId: pageRecord.id, before: { sections: [], truncated: false }, after: pageDoc, diff: { sourceId: pageRecord.id, changes: [], unchangedCount: 0 } }],
      issueDocument: issueDoc,
      codeMatches: [{ path: "src/core/contradictions.ts", score: 1, matchedTerms: ["token"], symbols: ["claimFrom"], description: undefined }],
    };
    const deps = { hydrate: async () => hydrated, asUserCheck: async () => true };
    expectContradiction(await handleRovoAction({ context: { moduleKey: "get-agent-handoff-package", cloudId: CLOUD }, issueId: "CI-1" }, undefined, deps));
  });

  it("finds contradictions in linked documents that did not change in this read (live CI-4)", async () => {
    // Live: page B linked but unchanged, so sectionTrees is empty. The
    // handoff must still compare the linked documents.
    const hydrated: HydratedIssueContext = {
      response,
      gaps: [],
      verifiedSourceIds: new Set([ISSUE.id, pageRecord.id]),
      edges: [],
      issue: ISSUE,
      pages: [pageRecord],
      sectionTrees: [],
      linkedDocuments: [{ sourceId: pageRecord.id, document: pageDoc }],
      issueDocument: issueDoc,
    };
    const deps = { hydrate: async () => hydrated, asUserCheck: async () => true };
    expectContradiction(await handleRovoAction({ context: { moduleKey: "get-agent-handoff-package", cloudId: CLOUD }, issueId: "CI-1" }, undefined, deps));
  });

  it("filters contradictions to only asUser-verified pages", async () => {
    const otherPage: SourceRecord = { id: "page:901", cloudId: CLOUD, kind: "confluencePage", sourceId: "901", url: "https://other", title: "Other doc", excerpt: null, contentHash: "c".repeat(64), snapshotVersion: "1", sourceUpdatedAt: NOW, ingestedAt: NOW, lastSeenAt: NOW, bodyState: "present", textOwnerAccountId: "acc2", statusCategory: null, assigneeAccountId: null, deleted: false, truncated: false, hasContent: true };
    const hydrated: HydratedIssueContext = {
      response,
      gaps: [],
      verifiedSourceIds: new Set([ISSUE.id, pageRecord.id]),
      edges: [],
      issue: ISSUE,
      pages: [pageRecord, otherPage],
      sectionTrees: [
        { sourceId: pageRecord.id, before: { sections: [], truncated: false }, after: pageDoc, diff: { sourceId: pageRecord.id, changes: [], unchangedCount: 0 } },
        { sourceId: otherPage.id, before: { sections: [], truncated: false }, after: sectionsFromXhtml("<p>The access token TTL must be 15 minutes.</p>"), diff: { sourceId: otherPage.id, changes: [], unchangedCount: 0 } },
      ],
      issueDocument: issueDoc,
      profile: { cloudId: CLOUD, accountId: "acc1", enabled: true, activeRole: "dev", familiarity: "working", density: "brief-first", updatedAt: NOW },
    };
    const deps = { hydrate: async () => hydrated, asUserCheck: async () => true };
    const outcome = await handleRovoAction({ context: { moduleKey: "get-agent-handoff-package", cloudId: CLOUD }, issueId: "CI-1" }, undefined, deps);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const res = outcome.invocation.result as { contradictions?: Array<{ id: string; subject: string; sourceA: string; sourceB: string }> };
    assert.equal(res.contradictions?.length, 1);
    assert.ok(["page:900#","jira:CI-1#"].includes(res.contradictions![0]!.sourceA.split("#")[0] + "#"));
    assert.ok(["page:900#","jira:CI-1#"].includes(res.contradictions![0]!.sourceB.split("#")[0] + "#"));
    assert.notEqual(res.contradictions![0]!.sourceA.split("#")[0], res.contradictions![0]!.sourceB.split("#")[0]);
  });
});
