import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import {
  diffBlockText,
  diffSectionDocuments,
  sectionsFromAdf,
  sectionsFromXhtml,
} from "../src/core/adfDiff.ts";
import { requirementChangeGap } from "../src/core/rules.ts";
import { buildIssueContextResponse } from "../src/core/panel.ts";
import type { SourceRecord } from "../src/core/types.ts";
import { buildContextDiagramFromIssue } from "../static/main-custom-ui/src/shared/exportContextDiagram.ts";

register("./support/bridgeStubLoader.mjs", import.meta.url);
const { parseIssueContext } = await import(
  "../static/main-custom-ui/src/shared/context.ts"
);

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-12T10:00:00.000Z";

function makeIssue(): SourceRecord {
  return {
    id: "jira:AUTH-10",
    cloudId: CLOUD,
    kind: "jiraIssue",
    sourceId: "AUTH-10",
    url: "https://example.atlassian.net/browse/AUTH-10",
    title: "Enforce token rotation",
    excerpt: "Token rotation",
    contentHash: "a".repeat(64),
    snapshotVersion: null,
    sourceUpdatedAt: NOW,
    ingestedAt: NOW,
    lastSeenAt: NOW,
    bodyState: "present",
    textOwnerAccountId: null,
    statusCategory: "indeterminate",
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
  };
}

function makePage(sourceId: string, title: string): SourceRecord {
  return {
    id: sourceId,
    cloudId: CLOUD,
    kind: "confluencePage",
    sourceId: sourceId.slice("page:".length),
    url: `https://example.atlassian.net/wiki/pages/${sourceId.slice("page:".length)}`,
    title,
    excerpt: title,
    contentHash: "b".repeat(64),
    snapshotVersion: "4",
    sourceUpdatedAt: NOW,
    ingestedAt: NOW,
    lastSeenAt: NOW,
    bodyState: "present",
    textOwnerAccountId: null,
    statusCategory: null,
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
  };
}

describe("block-level diffs (diffWords / diffLines)", () => {
  it("produces added, removed and unchanged word segments for inline text", () => {
    const res = diffBlockText(
      "Access tokens must expire after 60 minutes.",
      "Access tokens must expire after 15 minutes.",
    );
    assert.equal(res.mode, "words");
    assert.ok(res.segments.some((s) => s.status === "removed" && s.value.includes("60")));
    assert.ok(res.segments.some((s) => s.status === "added" && s.value.includes("15")));
    assert.ok(res.segments.some((s) => s.status === "unchanged" && s.value.includes("Access tokens")));
  });

  it("uses line mode for multiline blocks", () => {
    const res = diffBlockText(
      "line one\nTTL: 60m\nline three",
      "line one\nTTL: 15m\nline three",
    );
    assert.equal(res.mode, "lines");
    assert.ok(res.segments.some((s) => s.status === "removed" && s.value.includes("TTL: 60m")));
    assert.ok(res.segments.some((s) => s.status === "added" && s.value.includes("TTL: 15m")));
    assert.ok(res.segments.some((s) => s.status === "unchanged" && s.value.includes("line one")));
  });

  it("attaches blockDiffs only on requirementChanged sections", () => {
    const before = sectionsFromAdf({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Requirements" }] },
        { type: "paragraph", content: [{ type: "text", text: "Access tokens must expire after 60 minutes." }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
        { type: "paragraph", content: [{ type: "text", text: "Background context." }] },
      ],
    });
    const after = sectionsFromAdf({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Requirements" }] },
        { type: "paragraph", content: [{ type: "text", text: "Access tokens must expire after 15 minutes." }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
        { type: "paragraph", content: [{ type: "text", text: "background context." }] },
      ],
    });

    const diff = diffSectionDocuments(before, after, "page:101");
    const reqChange = diff.changes.find((c) => c.changeKind === "requirementChanged");
    const cosmeticChange = diff.changes.find((c) => c.changeKind === "cosmetic");

    assert.ok(reqChange);
    assert.ok(Array.isArray(reqChange.blockDiffs) && reqChange.blockDiffs.length === 1);
    assert.ok(reqChange.blockDiffs[0]!.segments.some((s) => s.status === "removed" && s.value.includes("60")));
    assert.ok(reqChange.blockDiffs[0]!.segments.some((s) => s.status === "added" && s.value.includes("15")));
    assert.ok(cosmeticChange);
    assert.equal(cosmeticChange.blockDiffs, undefined);
  });

  it("handles added and removed normative sections", () => {
    const empty = sectionsFromXhtml("");
    const withNormative = sectionsFromXhtml(
      "<h2>Acceptance Criteria</h2><p>The API must return HTTP 429 on quota exceeded.</p>",
    );

    const addedDiff = diffSectionDocuments(empty, withNormative, "page:200");
    const addedChange = addedDiff.changes.find((c) => c.changeKind === "requirementChanged");
    assert.ok(addedChange?.blockDiffs);
    assert.ok(addedChange.blockDiffs[0]!.segments.every((s) => s.status === "added"));

    const removedDiff = diffSectionDocuments(withNormative, empty, "page:200");
    const removedChange = removedDiff.changes.find((c) => c.changeKind === "requirementChanged");
    assert.ok(removedChange?.blockDiffs);
    assert.ok(removedChange.blockDiffs[0]!.segments.every((s) => s.status === "removed"));
  });

  it("propagates blockDiffs only for P11-verified sources and never onto restricted nodes", () => {
    const before = sectionsFromXhtml(
      "<h2>Security Requirements</h2><p>Access tokens must expire after 60 minutes.</p>",
    );
    const after = sectionsFromXhtml(
      "<h2>Security Requirements</h2><p>Access tokens must expire after 15 minutes.</p>",
    );
    const diff = diffSectionDocuments(before, after, "page:101");
    const change = diff.changes.find((c) => c.changeKind === "requirementChanged")!;
    const issue = makeIssue();
    const page = makePage("page:101", "Security Spec");
    const gap = requirementChangeGap(issue, change, NOW)!;

    assert.ok(gap.blockDiffs && gap.blockDiffs.length > 0);

    const coverage = {
      issueRead: 1,
      pagesWithContent: 1,
      pagesEmpty: 0,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 1,
      pagesUnreadable: 1,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    };

    // Unverified source -> suppressed entirely
    const hiddenResp = buildIssueContextResponse({
      issue,
      pages: [],
      gaps: [gap],
      coverage,
      verifiedSourceIds: new Set(["jira:AUTH-10"]),
      checkedAt: NOW,
      cloudId: CLOUD,
    });
    assert.equal(hiddenResp.gaps.length, 0);
    assert.equal(hiddenResp.hiddenGapCount, 1);

    // Verified source -> preserved through panel -> UI parser -> diagram nodes
    const visibleResp = buildIssueContextResponse({
      issue,
      pages: [page],
      gaps: [gap],
      coverage,
      verifiedSourceIds: new Set(["jira:AUTH-10", "page:101"]),
      checkedAt: NOW,
      cloudId: CLOUD,
    });
    assert.equal(visibleResp.gaps.length, 1);
    assert.ok(visibleResp.gaps[0]!.section?.blockDiffs);

    const parsed = parseIssueContext(visibleResp);
    assert.ok(parsed.gaps[0]!.section?.blockDiffs);

    const diagram = buildContextDiagramFromIssue(parsed);
    const specNode = diagram.nodes.find((n) => n.sourceId === "page:101");
    assert.ok(specNode?.blockDiffs && specNode.blockDiffs.length > 0);
    const restricted = diagram.nodes.find((n) => n.restricted);
    if (restricted) {
      assert.equal(restricted.blockDiffs, undefined);
    }
  });
});
