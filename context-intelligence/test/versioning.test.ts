/** Versioning tests V1–V7 (TASK_2_TEST_PLAN.md 3.1). */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applySourceVersion,
  buildTextFields,
  hashIssue,
  hashPage,
  type IssueHashInput,
} from "../src/core/versioning.ts";
import type { SourceRecord } from "../src/core/types.ts";

const baseIssue: IssueHashInput = {
  summary: "Checkout fails for saved cards",
  descriptionText: "Steps to reproduce.\nCard is saved.\nCheckout fails.",
  statusCategory: "indeterminate",
  assigneeAccountId: "acct-1",
  labels: ["payments", "bug"],
  links: [
    { key: "PROJ-40", type: "depends on" },
    { key: "PROJ-77", type: "relates to" },
  ],
};

function record(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: "jira:PROJ-42",
    cloudId: "cloud-1",
    kind: "jiraIssue",
    sourceId: "PROJ-42",
    url: "https://example.atlassian.net/browse/PROJ-42",
    title: "Checkout fails for saved cards",
    excerpt: "Steps to reproduce. Card is saved.",
    contentHash: hashIssue(baseIssue),
    snapshotVersion: "2026-12-02T08:11:00.000Z",
    sourceUpdatedAt: "2026-12-02T08:11:00.000Z",
    ingestedAt: "2026-12-10T09:00:00.000Z",
    lastSeenAt: "2026-12-10T09:00:00.000Z",
    bodyState: "present",
    statusCategory: "indeterminate",
    assigneeAccountId: "acct-1",
    deleted: false,
    truncated: false,
    ...overrides,
  };
}

test("V1/V3: identical meaning hashes the same; one word changes it", () => {
  assert.equal(hashIssue(baseIssue), hashIssue({ ...baseIssue }));
  const changed = hashIssue({ ...baseIssue, descriptionText: "Steps to reproduce.\nCheckout fails." });
  assert.notEqual(changed, hashIssue(baseIssue));
});

test("V2: formatting-only changes do not change the issue hash", () => {
  const reformatted: IssueHashInput = {
    ...baseIssue,
    summary: "  Checkout   fails for saved cards ",
    descriptionText: "Steps to reproduce.\n\nCard is saved.\nCheckout fails.\n",
    statusCategory: "indeterminate",
  };
  assert.equal(hashIssue(reformatted), hashIssue(baseIssue));
});

test("V2: formatting-only changes do not change the page hash", () => {
  const a = hashPage({ spaceId: "PAY", title: "Payments spec", bodyText: "Rule one.\nRule two." });
  const b = hashPage({ spaceId: "PAY", title: "Payments  spec ", bodyText: "Rule one.\n\nRule two.\n" });
  assert.equal(a, b);
});

test("V4/V5: label and link order do not matter", () => {
  const reordered: IssueHashInput = {
    ...baseIssue,
    labels: ["bug", "payments", "bug"],
    links: [
      { key: "proj-77", type: "relates to" },
      { key: "PROJ-40", type: "depends on" },
    ],
  };
  assert.equal(hashIssue(reordered), hashIssue(baseIssue));
});

test("V6: previousHash is set on a real change, not on an identical re-ingest", () => {
  const stored = record();
  const identical = record({ lastSeenAt: "2026-12-10T10:00:00.000Z" });
  const same = applySourceVersion(stored, identical);
  assert.equal(same.changed, false);
  assert.equal(same.record.contentHash, stored.contentHash);
  assert.equal(same.record.previousHash, undefined);
  assert.equal(same.record.lastSeenAt, "2026-12-10T10:00:00.000Z");

  const changedHash = hashIssue({ ...baseIssue, descriptionText: "Steps to reproduce.\nCheckout fails." });
  const changed = applySourceVersion(stored, record({ contentHash: changedHash, lastSeenAt: "2026-12-11T09:00:00.000Z" }));
  assert.equal(changed.changed, true);
  assert.equal(changed.record.contentHash, changedHash);
  assert.equal(changed.record.previousHash, stored.contentHash);
});

test("V6: first ingest is a change with no previousHash", () => {
  const first = applySourceVersion(null, record());
  assert.equal(first.changed, true);
  assert.equal(first.record.previousHash, undefined);
});

test("M-1: same-hash refresh reports refreshed content facts, unchanged row does not", () => {
  // Legacy page row: hasContent absent, lastSeenAt old.
  const stored = record({
    id: "page:12345",
    kind: "confluencePage",
    hasContent: undefined,
    lastSeenAt: "2026-12-01T09:00:00.000Z",
  });
  const incoming = record({
    bodyState: "present",
    hasContent: true,
    truncated: true,
    lastSeenAt: "2026-12-11T09:00:00.000Z",
  });
  const refreshed = applySourceVersion(stored, incoming);
  assert.equal(refreshed.changed, false);
  assert.equal(refreshed.refreshed, true);
  assert.equal(refreshed.record.hasContent, true);
  assert.equal(refreshed.record.bodyState, "present");
  assert.equal(refreshed.record.truncated, true);
  assert.equal(refreshed.record.lastSeenAt, "2026-12-11T09:00:00.000Z");
  assert.equal(refreshed.record.previousHash, undefined);

  const noChange = applySourceVersion(refreshed.record, {
    ...refreshed.record,
  });
  assert.equal(noChange.changed, false);
  assert.equal(noChange.refreshed, false);
});

test("V7: long titles are capped at the policy length", () => {
  const fields = buildTextFields({ title: "T".repeat(400), bodyText: "Body text." });
  assert.equal(fields.title?.length, 200);
  assert.equal(fields.excerpt, "Body text.");
});

test("P5: no title means no excerpt", () => {
  const fields = buildTextFields({ title: null, bodyText: "Body text." });
  assert.equal(fields.title, null);
  assert.equal(fields.excerpt, null);
});
