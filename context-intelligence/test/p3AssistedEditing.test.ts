import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blockHashOf } from "../src/core/adfDiff.ts";
import { generatePrBrief } from "../src/core/prBrief.ts";
import {
  mergeAcceptanceCriteriaAdf,
  planAcceptanceCriteriaSync,
} from "../src/rovo/remediation.ts";
import {
  previewIssueAcceptanceCriteria,
  syncIssueAcceptanceCriteria,
} from "../src/adapters/jiraWriter.ts";
import {
  applyConfluenceSectionPatch,
  patchConfluenceStorageBlock,
  previewConfluenceSectionPatch,
} from "../src/adapters/confluenceWriter.ts";
import { createEntityStore } from "../src/adapters/store.ts";
import { fixedClock, uuidIds } from "../src/core/hooks.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";
const NOW = "2026-12-12T12:00:00.000Z";

describe("P3: sync-issue-acceptance-criteria", () => {
  const existingDoc = {
    type: "doc",
    version: 1,
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Context" }] },
      { type: "paragraph", content: [{ type: "text", text: "Preserve this background paragraph." }] },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Acceptance Criteria" }] },
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Old TTL 60 minutes." }] }] },
        ],
      },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
      { type: "paragraph", content: [{ type: "text", text: "Keep this footer note." }] },
    ],
  };

  it("replaces only the Acceptance Criteria section and preserves other ADF nodes", () => {
    const merged = mergeAcceptanceCriteriaAdf(
      existingDoc,
      ["Access tokens must expire after 5 minutes."],
      ["page:4423682#a231851968a51955"],
    );
    assert.ok(merged.afterText.includes("Preserve this background paragraph."));
    assert.ok(merged.afterText.includes("Keep this footer note."));
    assert.ok(merged.afterText.includes("Access tokens must expire after 5 minutes."));
    assert.ok(merged.afterText.includes("page:4423682#a231851968a51955"));
    assert.equal(merged.afterText.includes("Old TTL 60 minutes."), false);
  });

  it("refuses plan and write without approved: true", async () => {
    const plan = planAcceptanceCriteriaSync({
      issueKey: "CI-4",
      operationKey: "rm:syncAC:CI-4:unapproved",
      approved: false,
      existingDescription: existingDoc,
      criteria: ["Token TTL 5m"],
      evidenceIds: ["page:4423682#a231851968a51955"],
    });
    assert.deepEqual(plan, { ok: false, reason: "NOT_APPROVED" });

    let called = false;
    const res = await syncIssueAcceptanceCriteria(
      {
        issueKey: "CI-4",
        operationKey: "rm:syncAC:CI-4:unapproved",
        approved: false,
        criteria: ["Token TTL 5m"],
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {
        readIssue: async () => {
          called = true;
          return { ok: true, description: existingDoc };
        },
        updateIssue: async () => {
          called = true;
          return { ok: true };
        },
      },
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, "NOT_APPROVED");
    assert.equal(called, false);
  });

  it("returns diff preview without writing, then PUTs once and is idempotent", async () => {
    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    let putCount = 0;
    const deps = {
      store,
      clock: fixedClock(NOW),
      ids: uuidIds,
      readIssue: async () => ({ ok: true as const, description: existingDoc }),
      updateIssue: async (path: string, body: Record<string, unknown>) => {
        putCount += 1;
        assert.equal(path, "/rest/api/3/issue/CI-4");
        assert.ok(body["fields"]);
        return { ok: true as const };
      },
    };

    const preview = await previewIssueAcceptanceCriteria(
      {
        issueKey: "CI-4",
        operationKey: "rm:syncAC:CI-4:op1",
        criteria: ["Access tokens expire after 5 minutes."],
        evidenceIds: ["page:4423682#a231851968a51955"],
      },
      deps,
    );
    assert.equal(preview.ok, true);
    assert.ok(preview.diffSegments && preview.diffSegments.length > 0);
    assert.equal(putCount, 0);

    const first = await syncIssueAcceptanceCriteria(
      {
        issueKey: "CI-4",
        operationKey: "rm:syncAC:CI-4:op1",
        approved: true,
        criteria: ["Access tokens expire after 5 minutes."],
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(first.ok, true);
    assert.equal(putCount, 1);

    const repeat = await syncIssueAcceptanceCriteria(
      {
        issueKey: "CI-4",
        operationKey: "rm:syncAC:CI-4:op1",
        approved: true,
        criteria: ["Access tokens expire after 5 minutes."],
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(repeat.ok, true);
    assert.equal(repeat.idempotent, true);
    assert.equal(putCount, 1);
  });

  it("maps 403 asUser denial cleanly", async () => {
    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    const res = await syncIssueAcceptanceCriteria(
      {
        issueKey: "CI-4",
        operationKey: "rm:syncAC:CI-4:denied",
        approved: true,
        criteria: ["Token TTL 5m"],
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {
        store,
        readIssue: async () => ({ ok: false, status: 403 }),
      },
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, "AS_USER_REQUIRED");
  });
});

describe("P3: apply-confluence-section-patch", () => {
  const targetText = "OAuth sessions must persist for 24 hours without re-authentication.";
  const targetHash = blockHashOf(targetText);
  const storageXhtml = `<h2>Session Standard</h2><p>${targetText}</p><h2>Notes</h2><p>Keep this note intact.</p>`;

  it("patches only the matching block and preserves surrounding sections", () => {
    const res = patchConfluenceStorageBlock(
      storageXhtml,
      targetHash,
      "Access tokens must expire after 5 minutes with strict rotation.",
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.ok(res.patchedXhtml.includes("Keep this note intact."));
      assert.ok(res.patchedXhtml.includes("5 minutes with strict rotation."));
      assert.equal(res.patchedXhtml.includes("24 hours"), false);
      assert.ok(res.diffSegments.some((s) => s.status === "removed"));
      assert.ok(res.diffSegments.some((s) => s.status === "added"));
    }
  });

  it("refuses without approved: true or without asUser permission", async () => {
    const unapproved = await applyConfluenceSectionPatch(
      {
        pageId: "4653057",
        operationKey: "rm:patch:4653057:unapproved",
        approved: false,
        targetBlockHash: targetHash,
        replacementText: "Updated text",
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {},
    );
    assert.equal(unapproved.ok, false);
    assert.equal(unapproved.reason, "NOT_APPROVED");

    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    const denied = await applyConfluenceSectionPatch(
      {
        pageId: "4653057",
        operationKey: "rm:patch:4653057:denied",
        approved: true,
        targetBlockHash: targetHash,
        replacementText: "Updated text",
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      {
        store,
        readPage: async () => ({ ok: false, status: 403 }),
      },
    );
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, "AS_USER_REQUIRED");
  });

  it("previews diff, increments version.number on PUT, and is idempotent", async () => {
    const store = createEntityStore({
      backend: createFakeStorage(),
      cloudId: CLOUD,
      clock: fixedClock(NOW),
    });
    let putCalls = 0;
    const deps = {
      store,
      clock: fixedClock(NOW),
      ids: uuidIds,
      readPage: async () => ({
        ok: true as const,
        page: {
          id: "4653057",
          title: "OAuth Session Standard (ADR)",
          status: "current",
          versionNumber: 3,
          storageXhtml,
        },
      }),
      updatePage: async (_pageId: string, body: Record<string, unknown>) => {
        putCalls += 1;
        const version = body["version"] as { number: number };
        assert.equal(version.number, 4);
        return { ok: true as const, versionNumber: version.number };
      },
    };

    const preview = await previewConfluenceSectionPatch(
      {
        pageId: "4653057",
        operationKey: "rm:patch:4653057:op1",
        targetBlockHash: targetHash,
        replacementText: "Access tokens must expire after 5 minutes.",
        evidenceIds: ["page:4423682#a231851968a51955"],
      },
      deps,
    );
    assert.equal(preview.ok, true);
    assert.equal(preview.versionNumber, 4);
    assert.equal(putCalls, 0);

    const applied = await applyConfluenceSectionPatch(
      {
        pageId: "4653057",
        operationKey: "rm:patch:4653057:op1",
        approved: true,
        targetBlockHash: targetHash,
        replacementText: "Access tokens must expire after 5 minutes.",
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(applied.ok, true);
    assert.equal(applied.versionNumber, 4);
    assert.equal(putCalls, 1);

    const repeat = await applyConfluenceSectionPatch(
      {
        pageId: "4653057",
        operationKey: "rm:patch:4653057:op1",
        approved: true,
        targetBlockHash: targetHash,
        replacementText: "Access tokens must expire after 5 minutes.",
        evidenceIds: ["page:4423682#a231851968a51955"],
        cloudId: CLOUD,
        accountId: "acc-1",
        nowIso: NOW,
      },
      deps,
    );
    assert.equal(repeat.ok, true);
    assert.equal(repeat.idempotent, true);
    assert.equal(putCalls, 1);
  });
});

describe("P3: generatePrBrief (pure)", () => {
  it("renders verified evidence, drift, contradictions, Graphify modules, and role checklist", () => {
    const roles = [
      { role: "developer", familiarity: "onboarding", label: "Junior / Onboarding" },
      { role: "developer", familiarity: "working", label: "Senior" },
      { role: "tech-lead", familiarity: "working", label: "Tech Lead" },
      { role: "qa", familiarity: "working", label: "QA" },
      { role: "pm", familiarity: "working", label: "PM" },
    ];
    for (const r of roles) {
      const md = generatePrBrief({
        issueKey: "CI-4",
        summary: "Implement OAuth session timeout",
        checkedAt: NOW,
        role: r.role,
        familiarity: r.familiarity,
        requirements: [
          {
            label: "Authentication Policy",
            changeKind: "requirementChanged",
            evidenceIds: ["page:4423682#a231851968a51955"],
          },
        ],
        temporalDrift: ["page:4423682"],
        contradictions: [
          {
            subject: "access tokens expire after",
            sourceA: "page:4423682#a231851968a51955",
            sourceB: "page:4653057#a354425a9f2e883a",
          },
        ],
        codeMatches: [{ path: "src/core/auth.ts", symbols: ["rotateToken"] }],
        suppressedCount: 2,
      });
      assert.ok(md.includes("CI-4"));
      assert.ok(md.includes("page:4423682#a231851968a51955"));
      assert.ok(md.includes("page:4653057#a354425a9f2e883a"));
      assert.ok(md.includes("src/core/auth.ts"));
      assert.ok(md.includes("2 linked item(s) could not be read"));
      assert.ok(md.includes(`Verification Checklist (${r.label})`));
    }
  });
});
