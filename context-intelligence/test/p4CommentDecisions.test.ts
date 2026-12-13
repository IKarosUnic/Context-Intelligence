import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import {
  buildDecisionInsertXhtml,
  extractCommentDecisions,
  insertDecisionIntoStorage,
  type CommentDecision,
  type JiraCommentInput,
} from "../src/core/commentDecisions.ts";
import { blockHashOf, sectionsFromXhtml } from "../src/core/adfDiff.ts";
import { fixedClock, uuidIds } from "../src/core/hooks.ts";
import type { HydratedIssueContext } from "../src/core/hydration.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";
import type { ContextGap, SourceRecord } from "../src/core/types.ts";
import { createEntityStore } from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import {
  commentDecisionsForHydrated,
  loadCommentDecisions,
} from "../src/adapters/discoveryContext.ts";
import {
  previewPromoteCommentDecision,
  promoteCommentToConfluence,
} from "../src/adapters/confluenceWriter.ts";
import {
  applyBatchSync,
  listImpactedIssueKeys,
  previewBatchSync,
} from "../src/adapters/batchSync.ts";
import {
  criteriaForPageChange,
  planBatchAcceptanceCriteriaSync,
} from "../src/rovo/remediation.ts";
import { handleRovoAction } from "../src/events/rovoAction.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

register("./support/bridgeStubLoader.mjs", import.meta.url);
const { parseDiscovery } = await import(
  "../static/main-custom-ui/src/shared/context.ts"
);

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-13T00:00:00.000Z";

function adfParagraph(text: string) {
  return {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  };
}

function makeIssue(key: string, statusCategory: "indeterminate" | "done" = "indeterminate"): SourceRecord {
  return {
    id: `jira:${key}`,
    cloudId: CLOUD,
    kind: "jiraIssue",
    sourceId: key,
    url: `https://example.atlassian.net/browse/${key}`,
    title: `Issue ${key}`,
    excerpt: null,
    contentHash: "a".repeat(64),
    snapshotVersion: NOW,
    sourceUpdatedAt: NOW,
    ingestedAt: NOW,
    lastSeenAt: NOW,
    bodyState: "present",
    textOwnerAccountId: "acc-1",
    statusCategory,
    statusName: statusCategory === "done" ? "Done" : "In Progress",
    startedAt: "2026-12-10T00:00:00.000Z",
    assigneeAccountId: "acc-1",
    deleted: false,
    truncated: false,
  };
}

const PAGE: SourceRecord = {
  id: "page:4423682",
  cloudId: CLOUD,
  kind: "confluencePage",
  sourceId: "4423682",
  url: "https://example.atlassian.net/wiki/pages/4423682",
  title: "Auth Policy",
  excerpt: null,
  contentHash: "b".repeat(64),
  snapshotVersion: "3",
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

const PAGE_XHTML = "<h2>Session Standard</h2><p>Access tokens must expire after 60 minutes.</p><h2>Notes</h2><p>Keep this intact.</p>";
const PAGE_DOC = sectionsFromXhtml(PAGE_XHTML);

function makeHydrated(
  issue: SourceRecord,
  verified: string[],
  gaps: ContextGap[] = [],
): HydratedIssueContext {
  return {
    response: buildIssueContextResponse({
      issue,
      pages: [PAGE],
      gaps,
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
      verifiedSourceIds: new Set(verified),
      checkedAt: NOW,
      cloudId: CLOUD,
    }),
    gaps,
    verifiedSourceIds: new Set(verified),
    edges: [],
    issue,
    pages: [PAGE],
    sectionTrees: [],
    linkedDocuments: [{ sourceId: PAGE.id, document: PAGE_DOC }],
  };
}

describe("P4: commentDecisions pure core", () => {
  it("detects contradicts, extends, ignores noise, and returns empty without linked pages", () => {
    const comments: JiraCommentInput[] = [
      {
        id: "101",
        authorDisplayName: "Ana",
        authorAccountId: "acc-ana",
        created: NOW,
        body: adfParagraph("Agreed in standup: access tokens must expire after 5 minutes."),
      },
      {
        id: "102",
        authorDisplayName: "Luis",
        authorAccountId: "acc-luis",
        created: NOW,
        body: adfParagraph("The API must return 429 when the rate limit is exceeded."),
      },
      {
        id: "103",
        authorDisplayName: "Marta",
        authorAccountId: "acc-marta",
        created: NOW,
        body: adfParagraph("Thanks, looks good!"),
      },
    ];

    const decisions = extractCommentDecisions({
      issueKey: "CI-10",
      issueUrl: "https://example.atlassian.net/browse/CI-10",
      comments,
      linkedDocuments: [{ sourceId: PAGE.id, document: PAGE_DOC }],
    });

    const contradicts = decisions.find((d) => d.kind === "contradicts");
    assert.ok(contradicts);
    assert.equal(contradicts.commentId, "101");
    assert.equal(contradicts.targetPageId, "4423682");
    assert.equal(contradicts.targetBlockHash, blockHashOf("Access tokens must expire after 60 minutes."));
    assert.ok(contradicts.evidenceIds.some((e) => e.startsWith("comment:CI-10:101#")));
    assert.ok(contradicts.evidenceIds.some((e) => e.startsWith("page:4423682#")));

    const extendsDec = decisions.find((d) => d.kind === "extends");
    assert.ok(extendsDec);
    assert.equal(extendsDec.commentId, "102");
    assert.equal(extendsDec.targetPageId, "4423682");

    assert.equal(decisions.some((d) => d.commentId === "103"), false);

    const noPages = extractCommentDecisions({
      issueKey: "CI-10",
      issueUrl: null,
      comments,
      linkedDocuments: [],
    });
    assert.deepEqual(noPages, []);
  });

  it("ranks target sections by technical term overlap instead of picking the first block", () => {
    const multiXhtml = [
      "<h2>Token Expiration</h2>",
      "<p>Access tokens must expire after 5 minutes with strict sender-constrained rotation.</p>",
      "<h2>Webhook Signature Verification</h2>",
      "<p>All incoming webhook callbacks require HMAC validation and payload checks.</p>",
    ].join("");
    const multiDoc = sectionsFromXhtml(multiXhtml);
    const webhookBlock = multiDoc.sections.find((s) =>
      s.headingPath.includes("Webhook Signature Verification"),
    )?.blocks[0];
    assert.ok(webhookBlock);

    const decisions = extractCommentDecisions({
      issueKey: "CI-6",
      issueUrl: "https://example.atlassian.net/browse/CI-6",
      comments: [
        {
          id: "84900",
          authorDisplayName: "Roberto",
          authorAccountId: "acc-1",
          created: NOW,
          body: adfParagraph(
            "Note: After load testing with distributor ERPs, webhook payload tolerance must be reduced from 300 seconds to 60 seconds.",
          ),
        },
      ],
      linkedDocuments: [{ sourceId: "page:5210114", document: multiDoc }],
    });

    assert.equal(decisions.length, 1);
    assert.deepEqual(decisions[0]!.targetHeadingPath, ["Webhook Signature Verification"]);
    assert.equal(decisions[0]!.targetBlockHash, webhookBlock.blockHash);
  });

  it("escapes markup, strips unsafe URLs, inserts non-destructively, and blocks duplicates", () => {
    const decision: CommentDecision = {
      id: "cd:0123456789ab",
      issueKey: "CI-10",
      commentId: "101",
      author: `<script>alert("x")</script>`,
      createdAt: NOW,
      issueUrl: "javascript:alert(1)",
      sourceId: "comment:CI-10:101",
      blockHash: "1111111111111111",
      text: "Access tokens must expire after 5 minutes & rotate.",
      subject: "access tokens expire",
      kind: "contradicts",
      targetPageSourceId: PAGE.id,
      targetPageId: "4423682",
      targetBlockHash: blockHashOf("Access tokens must expire after 60 minutes."),
      targetHeadingPath: ["Session Standard"],
      targetText: "Access tokens must expire after 60 minutes.",
      evidenceIds: ["comment:CI-10:101#1111111111111111", `${PAGE.id}#2222222222222222`],
    };

    const xhtml = buildDecisionInsertXhtml(decision);
    assert.equal(xhtml.includes("<script>"), false);
    assert.equal(xhtml.includes("javascript:"), false);
    assert.ok(xhtml.includes("&lt;script&gt;"));
    assert.ok(xhtml.includes("&amp; rotate."));

    const first = insertDecisionIntoStorage(PAGE_XHTML, decision);
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.ok(first.patchedXhtml.includes("Access tokens must expire after 60 minutes."));
      assert.ok(first.patchedXhtml.includes("Keep this intact."));
      assert.ok(first.patchedXhtml.includes("[ci-decision:cd:0123456789ab]"));

      const second = insertDecisionIntoStorage(first.patchedXhtml, decision);
      assert.deepEqual(second, { ok: false, reason: "ALREADY_PRESENT" });
    }
  });
});

describe("P4: commentDecisions asUser isolation & promoteCommentToConfluence", () => {
  it("respects verifiedSourceIds and handles 403 comment read cleanly", async () => {
    const issue = makeIssue("CI-10");
    const comments: JiraCommentInput[] = [
      {
        id: "101",
        authorDisplayName: "Ana",
        authorAccountId: "acc-ana",
        created: NOW,
        body: adfParagraph("Agreed in standup: access tokens must expire after 5 minutes."),
      },
    ];

    const unverified = await commentDecisionsForHydrated(
      makeHydrated(issue, [issue.id]),
      { readComments: async () => ({ ok: true, status: 200, comments }) },
    );
    assert.deepEqual(unverified.decisions, []);

    const denied = await loadCommentDecisions(
      { issueKey: "CI-10", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      {
        hydrate: async () => makeHydrated(issue, [issue.id, PAGE.id]),
        readComments: async () => ({ ok: false, status: 403, comments: [] }),
      },
    );
    assert.equal(denied.commentsUnavailable, true);
    assert.deepEqual(denied.decisions, []);
  });

  it("enforces approved:true, previews without PUT, promotes with version+1, is idempotent, and handles 403/missing", async () => {
    const decision: CommentDecision = {
      id: "cd:abcdef123456",
      issueKey: "CI-10",
      commentId: "101",
      author: "Ana",
      createdAt: NOW,
      issueUrl: "https://example.atlassian.net/browse/CI-10",
      sourceId: "comment:CI-10:101",
      blockHash: "1111111111111111",
      text: "Access tokens must expire after 5 minutes.",
      subject: "access tokens expire",
      kind: "contradicts",
      targetPageSourceId: PAGE.id,
      targetPageId: "4423682",
      targetBlockHash: blockHashOf("Access tokens must expire after 60 minutes."),
      targetHeadingPath: ["Session Standard"],
      targetText: "Access tokens must expire after 60 minutes.",
      evidenceIds: ["comment:CI-10:101#1111111111111111"],
    };

    let depCalls = 0;
    const unapproved = await promoteCommentToConfluence(
      {
        issueKey: "CI-10",
        decisionId: decision.id,
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:op1",
        approved: false,
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {
        resolveDecision: async () => {
          depCalls += 1;
          return decision;
        },
        readPage: async () => {
          depCalls += 1;
          return { ok: false, status: 500 };
        },
      },
    );
    assert.deepEqual(unapproved, { ok: false, reason: "NOT_APPROVED" });
    assert.equal(depCalls, 0);

    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    let putCount = 0;
    let putBody = "";
    const deps = {
      store,
      clock: fixedClock(NOW),
      ids: uuidIds,
      resolveDecision: async (_ik: string, id: string) => (id === decision.id ? decision : null),
      readPage: async () => ({
        ok: true as const,
        page: {
          id: "4423682",
          title: "Auth Policy",
          status: "current",
          versionNumber: 3,
          storageXhtml: PAGE_XHTML,
        },
      }),
      updatePage: async (_pageId: string, body: Record<string, unknown>) => {
        putCount += 1;
        const version = body["version"] as { number: number };
        assert.equal(version.number, 4);
        const bodyObj = body["body"] as { value: string };
        putBody = bodyObj.value;
        return { ok: true as const, versionNumber: 4 };
      },
    };

    const preview = await previewPromoteCommentDecision(
      {
        issueKey: "CI-10",
        decisionId: decision.id,
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:op1",
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(preview.ok, true);
    assert.equal(preview.versionNumber, 4);
    assert.equal(putCount, 0);

    const applied = await promoteCommentToConfluence(
      {
        issueKey: "CI-10",
        decisionId: decision.id,
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:op1",
        approved: true,
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(applied.ok, true);
    assert.equal(applied.versionNumber, 4);
    assert.equal(putCount, 1);
    assert.ok(putBody.includes(`[ci-decision:${decision.id}]`));

    const repeat = await promoteCommentToConfluence(
      {
        issueKey: "CI-10",
        decisionId: decision.id,
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:op1",
        approved: true,
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(repeat.ok, true);
    assert.equal(repeat.idempotent, true);
    assert.equal(putCount, 1);

    const missing = await previewPromoteCommentDecision(
      {
        issueKey: "CI-10",
        decisionId: "cd:000000000000",
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:missing",
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, "DECISION_NOT_FOUND");

    const forbidden = await previewPromoteCommentDecision(
      {
        issueKey: "CI-10",
        decisionId: decision.id,
        pageId: "4423682",
        operationKey: "rm:promote:CI-10:403",
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {
        ...deps,
        readPage: async () => ({ ok: false, status: 403 }),
      },
    );
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.reason, "AS_USER_REQUIRED");
  });
});

describe("P4: batch-sync-impacted-issues cascade remediation", () => {
  it("computes criteriaForPageChange and planBatchAcceptanceCriteriaSync purely", () => {
    const gap = {
      ruleId: "requirementChange",
      explanation: "Token TTL changed from 60m to 5m.",
      evidenceIds: ["page:4423682#aabbccddeeff0011", "page:999#1111"],
      headingPath: ["Session Standard"],
      changeKind: "requirementChanged",
    };
    const extracted = criteriaForPageChange([gap], "page:4423682");
    assert.equal(extracted.criteria.length, 1);
    assert.ok(extracted.criteria[0]!.includes("[Session Standard]"));
    assert.deepEqual(extracted.evidenceIds, ["page:4423682#aabbccddeeff0011"]);

    const plans = planBatchAcceptanceCriteriaSync({
      sourceId: "page:4423682",
      items: [
        {
          issueKey: "CI-10",
          existingDescription: adfParagraph("Old description"),
          criteria: extracted.criteria,
          evidenceIds: extracted.evidenceIds,
        },
        {
          issueKey: "CI-11",
          existingDescription: adfParagraph("Empty change"),
          criteria: [],
          evidenceIds: [],
        },
      ],
    });
    assert.equal(plans[0]?.ok, true);
    assert.equal(plans[1]?.ok, false);
    assert.equal(plans[1]?.reason, "NO_VERIFIED_CHANGE");
  });

  it("lists impacted keys from stored edges, enforces approval, hides forbidden issues, skips done, and applies idempotently", async () => {
    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    const repos = createRepositories(store);
    await repos.edges.save({
      id: "doc:4423682#documentsWorkItem#work:CI-10",
      cloudId: CLOUD,
      fromId: "doc:4423682",
      toId: "work:CI-10",
      type: "documentsWorkItem",
      evidenceSourceId: "jira:CI-10",
      validFrom: NOW,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    });
    await repos.edges.save({
      id: "doc:4423682#documentsWorkItem#work:CI-11",
      cloudId: CLOUD,
      fromId: "doc:4423682",
      toId: "work:CI-11",
      type: "documentsWorkItem",
      evidenceSourceId: "jira:CI-11",
      validFrom: NOW,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    });
    await repos.edges.save({
      id: "doc:4423682#documentsWorkItem#work:CI-12",
      cloudId: CLOUD,
      fromId: "doc:4423682",
      toId: "work:CI-12",
      type: "documentsWorkItem",
      evidenceSourceId: "jira:CI-12",
      validFrom: NOW,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    });

    const keys = await listImpactedIssueKeys(store, "4423682");
    assert.deepEqual(keys.sort(), ["CI-10", "CI-11", "CI-12"]);

    const reqGap: ContextGap = {
      id: "gap:jira:CI-10:req1",
      cloudId: CLOUD,
      workItemId: "jira:CI-10",
      gapType: "outdatedDocument",
      severity: "high",
      explanation: "Token TTL changed to 5m.",
      ruleId: "requirementChange",
      ruleVersion: "v1",
      detectedAt: NOW,
      evidenceIds: ["page:4423682#aabbccddeeff0011"],
      headingPath: ["Session Standard"],
      changeKind: "requirementChanged",
      evidenceClass: "confirmed",
    };

    let hydrateCalls = 0;
    let putCount = 0;
    const deps = {
      store,
      clock: fixedClock(NOW),
      ids: uuidIds,
      hydrate: async (input: { issueKey: string }) => {
        hydrateCalls += 1;
        if (input.issueKey === "CI-12") {
          // Forbidden: page not in verifiedSourceIds
          return makeHydrated(makeIssue("CI-12"), ["jira:CI-12"]);
        }
        if (input.issueKey === "CI-11") {
          return makeHydrated(makeIssue("CI-11", "done"), ["jira:CI-11", PAGE.id]);
        }
        return makeHydrated(makeIssue("CI-10"), ["jira:CI-10", PAGE.id], [reqGap]);
      },
      readIssue: async () => ({ ok: true as const, description: adfParagraph("Old description") }),
      updateIssue: async () => {
        putCount += 1;
        return { ok: true as const };
      },
    };

    const unapproved = await applyBatchSync(
      { sourceId: "page:4423682", approved: false, cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      deps,
    );
    assert.equal(unapproved.ok, false);
    assert.equal(unapproved.reason, "NOT_APPROVED");
    assert.equal(hydrateCalls, 0);

    const preview = await previewBatchSync(
      { sourceId: "page:4423682", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      deps,
    );
    assert.equal(preview.ok, true);
    assert.equal(preview.suppressedCount, 1);
    assert.equal(preview.items.some((i) => i.issueKey === "CI-12"), false);
    assert.equal(preview.items.find((i) => i.issueKey === "CI-11")?.reason, "ISSUE_DONE");
    assert.equal(preview.items.find((i) => i.issueKey === "CI-10")?.status, "ready");
    assert.equal(putCount, 0);

    const applied = await applyBatchSync(
      { sourceId: "page:4423682", approved: true, cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      deps,
    );
    assert.equal(applied.ok, true);
    assert.equal(applied.updated, 1);
    assert.equal(applied.skipped, 1);
    assert.equal(applied.suppressedCount, 1);
    assert.equal(putCount, 1);

    const rerun = await applyBatchSync(
      { sourceId: "page:4423682", approved: true, cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      deps,
    );
    assert.equal(rerun.ok, true);
    assert.equal(rerun.results.find((r) => r.issueKey === "CI-10")?.idempotent, true);
    assert.equal(putCount, 1);
  });
});

describe("P4: handleRovoAction & parseDiscovery", () => {
  it("refuses promote-comment-to-confluence and batch-sync-impacted-issues when approved !== true, and gates list-comment-decisions on asUserCheck", async () => {
    const promoteRefused = await handleRovoAction({
      context: { moduleKey: "promote-comment-to-confluence", cloudId: CLOUD },
      issueId: "CI-10",
      decisionId: "cd:abcdef123456",
      pageId: "4423682",
      approved: false,
    });
    assert.deepEqual(promoteRefused, {
      ok: false,
      tool: "promote-comment-to-confluence",
      reason: "NOT_APPROVED",
    });

    const batchRefused = await handleRovoAction({
      context: { moduleKey: "batch-sync-impacted-issues", cloudId: CLOUD },
      sourceId: "page:4423682",
      approved: false,
    });
    assert.deepEqual(batchRefused, {
      ok: false,
      tool: "batch-sync-impacted-issues",
      reason: "NOT_APPROVED",
    });

    const issue = makeIssue("CI-10");
    const listDenied = await handleRovoAction(
      {
        context: { moduleKey: "list-comment-decisions", cloudId: CLOUD },
        issueId: "CI-10",
      },
      undefined,
      {
        hydrate: async () => makeHydrated(issue, [issue.id, PAGE.id]),
        asUserCheck: async () => false,
        readComments: async () => ({ ok: true, status: 200, comments: [] }),
        now: () => NOW,
      },
    );
    assert.equal(listDenied.ok, false);
    if (!listDenied.ok) {
      assert.equal(listDenied.reason, "AS_USER_REQUIRED");
    }
  });

  it("parses commentDecisions strictly in parseDiscovery", () => {
    const parsed = parseDiscovery({
      issueKey: "CI-10",
      checkedAt: NOW,
      candidatesChecked: 1,
      candidatesSkipped: 0,
      discovery: [],
      contradictions: [],
      commentsRead: 2,
      commentDecisions: [
        {
          id: "cd:abcdef123456",
          issueKey: "CI-10",
          commentId: "101",
          author: "Ana",
          createdAt: NOW,
          issueUrl: "https://example.atlassian.net/browse/CI-10",
          sourceId: "comment:CI-10:101",
          blockHash: "1111111111111111",
          text: "Access tokens must expire after 5 minutes.",
          subject: "access tokens expire",
          kind: "contradicts",
          targetPageSourceId: "page:4423682",
          targetPageId: "4423682",
          targetBlockHash: "2222222222222222",
          targetHeadingPath: ["Session Standard"],
          targetText: "60 minutes",
          evidenceIds: ["comment:CI-10:101#1111111111111111"],
        },
        {
          // Invalid row (missing targetPageId) must be dropped
          id: "cd:000000000000",
        },
      ],
    });
    assert.equal(parsed.commentsRead, 2);
    assert.equal(parsed.commentDecisions?.length, 1);
    assert.equal(parsed.commentDecisions?.[0]?.targetPageId, "4423682");
  });
});
