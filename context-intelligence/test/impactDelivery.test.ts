/**
 * Impact report delivery tests (step 2.6, part B and D).
 * A stored report is a candidate. The requesting user's permissions decide what
 * is returned, and no stored text is ever delivered.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { deliverImpactReport, type ImpactDeliveryDeps } from "../src/adapters/impactDelivery.ts";
import type { ImpactReport } from "../src/core/types.ts";

const NOW = "2026-12-10T09:00:00.000Z";

function report(overrides: Partial<ImpactReport> = {}): ImpactReport {
  return {
    id: "imp:sig:1",
    cloudId: "cloud-1",
    signalId: "sig:1",
    triggerSourceId: "page:12345",
    triggerTitle: null,
    triggerUpdatedAt: "2026-12-09T10:04:00.000Z",
    previousHash: "a".repeat(64),
    currentHash: "b".repeat(64),
    affectedWorkItemIds: ["PROJ-42"],
    paths: [
      {
        fromId: "doc:12345",
        toId: "work:PROJ-42",
        edgeType: "documentsWorkItem",
        evidenceSourceId: "page:12345",
      },
    ],
    gapsCreated: 1,
    gapsResolved: 0,
    suppressedEvidenceCount: 0,
    truncated: false,
    status: "complete",
    computedAt: NOW,
    lastCheckedAt: NOW,
    ruleVersion: "v1",
    ...overrides,
  };
}

function deps(overrides: Partial<ImpactDeliveryDeps> = {}): ImpactDeliveryDeps {
  return {
    now: "2026-12-10T10:00:00.000Z",
    readIssue: async () => ({ outcome: "ok" }),
    readPage: async () => ({ outcome: "ok" }),
    ...overrides,
  };
}

test("a report the user can fully verify is delivered complete", async () => {
  const delivered = await deliverImpactReport(report(), deps());
  assert.equal(delivered.status, "complete");
  assert.deepEqual(delivered.affectedWorkItemIds, ["PROJ-42"]);
  assert.equal(delivered.suppressedEvidenceCount, 0);
  assert.equal(delivered.triggerTitle, null);
  assert.equal(delivered.previousHash, "a".repeat(64));
  assert.equal(delivered.currentHash, "b".repeat(64));
  assert.match(delivered.note, /Nothing in Jira was changed/);
});

test("a work item the user cannot read is removed and counted", async () => {
  const delivered = await deliverImpactReport(
    report({ affectedWorkItemIds: ["PROJ-42", "PROJ-43"] }),
    deps({
      readIssue: async (key) => ({ outcome: key === "PROJ-43" ? "forbidden" : "ok" }),
    }),
  );
  assert.deepEqual(delivered.affectedWorkItemIds, ["PROJ-42"]);
  assert.equal(delivered.suppressedEvidenceCount, 1);
  assert.equal(delivered.status, "partial");
  assert.match(delivered.note, /not visible to you/);
  assert.equal(JSON.stringify(delivered).includes("PROJ-43"), false);
});

test("a changed source the user cannot read discloses nothing at all", async () => {
  const delivered = await deliverImpactReport(
    report(),
    deps({ readPage: async () => ({ outcome: "forbidden" }) }),
  );
  assert.deepEqual(delivered.affectedWorkItemIds, []);
  assert.deepEqual(delivered.paths, []);
  assert.equal(delivered.status, "partial");
  assert.equal(delivered.suppressedEvidenceCount, 1);
  // Not even the changed source id may be named.
  assert.equal(delivered.triggerSourceId, null);
  assert.equal(JSON.stringify(delivered).includes("12345"), false);
  assert.equal(delivered.triggerTitle, null);
});

test("a changed source that now answers 404 is reported as not found", async () => {
  const delivered = await deliverImpactReport(
    report(),
    deps({ readPage: async () => ({ outcome: "notFound" }) }),
  );
  assert.equal(delivered.status, "partial");
  assert.match(delivered.note, /no longer exists/);
});

test("delivery is bounded and says when it stopped early", async () => {
  const many = Array.from({ length: 12 }, (_, index) => `PROJ-${100 + index}`);
  const delivered = await deliverImpactReport(
    report({ affectedWorkItemIds: many }),
    deps(),
  );
  assert.equal(delivered.affectedWorkItemIds.length, 10);
  assert.equal(delivered.truncated, true);
  assert.equal(delivered.suppressedEvidenceCount, 2);
});

test("a Jira-side change re-verifies the issue, not a page", async () => {
  let pageCalls = 0;
  const delivered = await deliverImpactReport(
    report({ triggerSourceId: "jira:PROJ-42", affectedWorkItemIds: [] }),
    deps({
      readPage: async () => {
        pageCalls += 1;
        return { outcome: "ok" };
      },
    }),
  );
  assert.equal(pageCalls, 0);
  assert.equal(delivered.status, "complete");
});

test("the delivered report names no stored title", async () => {
  const delivered = await deliverImpactReport(report(), deps());
  assert.equal("triggerTitle" in delivered, true);
  assert.equal(delivered.triggerSourceId, "page:12345");
  assert.equal(delivered.triggerTitle, null);
  assert.equal(Object.values(delivered).includes("Payments spec" as never), false);
});
