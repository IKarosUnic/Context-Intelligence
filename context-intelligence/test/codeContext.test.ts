/**
 * P1: code index matching and adaptive profile views.
 * Pure tests: no Forge import, no live read.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCodeIndex,
  relatedCodeModules,
  EMPTY_CODE_INDEX,
  type CodeIndex,
} from "../src/core/codeContext.ts";
import { buildProfileView, type BriefSectionInput } from "../src/intelligence/adapter.ts";
import { guidedSubtaskDraft, contextBriefNote } from "../src/rovo/remediation.ts";
import { saveCodeIndex, loadCodeIndex } from "../src/adapters/codeIndex.ts";
import { createEntityStore, type StorageBackend } from "../src/adapters/store.ts";
import type { ContextGap } from "../src/core/types.ts";
import type { HumanProfile } from "../src/core/humanContext.ts";

const CLOUD = "c1";
const NOW = "2026-12-12T10:00:00.000Z";

function profile(over: Partial<HumanProfile>): HumanProfile {
  return {
    cloudId: CLOUD,
    accountId: "a1",
    enabled: true,
    activeRole: "developer",
    familiarity: "working",
    density: "brief-first",
    updatedAt: NOW,
    ...over,
  };
}

const gap: ContextGap = {
  id: "gap:1",
  cloudId: CLOUD,
  workItemId: "jira:CI-9",
  gapType: "outdatedDocument",
  severity: "high",
  evidenceIds: ["jira:CI-9", "page:9#abc123"],
  evidenceClass: "confirmed",
  ruleId: "requirementChange",
  ruleVersion: "v1",
  explanation: "Section \"Requisitos\" changed its requirement content.",
  detectedAt: NOW,
  sectionId: "s1",
  headingPath: ["Requisitos"],
  changeKind: "requirementChanged",
};

const sections: BriefSectionInput[] = [
  {
    sectionId: "s1",
    headingPath: ["Requisitos"],
    changeKind: "requirementChanged",
    evidence: [{ sourceId: "page:9", blockHash: "abc123" }],
  },
];

const verified = new Set(["jira:CI-9", "page:9", "page:9#abc123"]);

test("P1: the compact index drops invalid and duplicate paths", () => {
  const parsed = parseCodeIndex({
    project: "demo",
    modules: [
      { path: "./src/core/ingest.ts", symbols: ["ingestJiraIssue"] },
      { path: "src/core/ingest.ts", symbols: ["ingestConfluencePage"] },
      { path: "../secrets.env", symbols: ["x"] },
      { path: "C:/Windows/system32", symbols: ["x"] },
      { path: "/abs/path.ts", symbols: ["x"] },
      { path: "src/rovo/mcp.ts" },
    ],
  });
  assert.equal(parsed.index.modules.length, 2);
  assert.deepEqual(
    parsed.index.modules.map((module) => module.path),
    ["src/core/ingest.ts", "src/rovo/mcp.ts"],
  );
  assert.deepEqual(parsed.index.modules[0]!.symbols, ["ingestJiraIssue", "ingestConfluencePage"]);
  assert.equal(parsed.dropped, 3);
});

test("P1: a Graphify graph is grouped by source_file", () => {
  const parsed = parseCodeIndex({
    nodes: [
      { id: "a", label: "ingestJiraIssue()", source_file: "src/core/ingest.ts" },
      { id: "b", label: "ingestConfluencePage()", source_file: "src/core/ingest.ts" },
      { id: "c", label: "createRovoToolkit()", source_file: "src/rovo/mcp.ts" },
      { id: "d", label: "orphan" },
    ],
  });
  assert.equal(parsed.index.modules.length, 2);
  assert.deepEqual(parsed.index.modules[0]!.symbols, ["ingestJiraIssue()", "ingestConfluencePage()"]);
  assert.equal(parsed.dropped, 1);
});

test("P1: only indexed paths are matched, with their terms listed", () => {
  const index: CodeIndex = {
    project: null,
    generatedAt: null,
    modules: [
      { path: "src/core/ingest.ts", symbols: ["ingestJiraIssue"] },
      { path: "src/rovo/mcp.ts", symbols: ["createRovoToolkit"] },
      { path: "src/ui/button.tsx", symbols: ["Button"] },
    ],
  };
  const matches = relatedCodeModules(index, [
    "The Rovo toolkit must read Jira issue ingest data.",
  ]);
  assert.equal(matches.length, 2);
  assert.ok(matches.every((match) => index.modules.some((module) => module.path === match.path)));
  assert.ok(matches.every((match) => match.matchedTerms.length > 0));
  assert.equal(matches.some((match) => match.path.includes("button")), false);
});

test("P1: an empty index yields no suggestion", () => {
  assert.deepEqual(relatedCodeModules(EMPTY_CODE_INDEX, ["anything at all"]), []);
});

test("P1: onboarding gets a startup guide with code entry points", () => {
  const view = buildProfileView({
    profile: profile({ familiarity: "onboarding" }),
    gaps: [gap],
    sections,
    verifiedEvidenceIds: verified,
    codeMatches: [{ path: "src/core/ingest.ts", score: 1, matchedTerms: ["ingest"], symbols: ["ingestJiraIssue"] }],
    driftCount: 1,
  });
  assert.equal(view?.kind, "startup-guide");
  if (view?.kind !== "startup-guide") return;
  assert.ok(view.objective.includes("Requisitos"));
  assert.deepEqual(view.readFirst[0]!.evidenceIds, ["page:9#abc123"]);
  assert.equal(view.codeEntryPoints[0]!.path, "src/core/ingest.ts");
  assert.ok(view.checklist.some((item) => item.includes("changed after work started")));
});

test("P1: a specialist developer gets the compact view", () => {
  const view = buildProfileView({
    profile: profile({ familiarity: "deep-specialist" }),
    gaps: [gap],
    sections,
    verifiedEvidenceIds: verified,
    driftCount: 2,
  });
  assert.equal(view?.kind, "compact");
  if (view?.kind !== "compact") return;
  assert.deepEqual(view.normativeDiffs[0]!.evidenceIds, ["page:9#abc123"]);
  assert.equal(view.temporalDrift.length, 1);
});

test("P1: a tech lead gets a coordination view without blame", () => {
  const view = buildProfileView({
    profile: profile({ activeRole: "tech-lead" }),
    gaps: [gap],
    sections,
    verifiedEvidenceIds: verified,
    changes: [{ sourceId: "page:9", changedAt: NOW, evidenceIds: ["page:9#abc123"] }],
  });
  assert.equal(view?.kind, "coordination");
  if (view?.kind !== "coordination") return;
  assert.equal(view.changedSources.length, 1);
  assert.deepEqual(view.affectedRoles.sort(), ["developer", "pm", "qa", "tech-lead"]);
  assert.ok(view.note.includes("need a named owner"));
});

test("P1: unverified evidence never reaches a profile view", () => {
  const view = buildProfileView({
    profile: profile({ familiarity: "onboarding" }),
    gaps: [{ ...gap, evidenceIds: ["jira:CI-9", "page:9#deadbeef"] }],
    sections: [{ ...sections[0]!, evidence: [{ sourceId: "page:9", blockHash: "deadbeef" }] }],
    verifiedEvidenceIds: new Set(["jira:CI-9", "page:9"]),
  });
  assert.equal(view?.kind, "startup-guide");
  if (view?.kind !== "startup-guide") return;
  assert.deepEqual(view.readFirst, []);
});

test("P1: the guided subtask adapts to the role and cites evidence", () => {
  const gaps = [gap];
  const junior = guidedSubtaskDraft({ issueKey: "ci-9", role: "developer", gaps });
  assert.equal(junior.summary, "Implement requirement change: CI-9");
  assert.ok(junior.description.includes("page:9#abc123"));

  const qa = guidedSubtaskDraft({ issueKey: "CI-9", role: "qa", gaps });
  assert.ok(qa.summary.startsWith("Verify requirement change"));
  assert.ok(qa.description.includes("Test: Requisitos"));

  const lead = guidedSubtaskDraft({ issueKey: "CI-9", role: "tech-lead", gaps });
  assert.ok(lead.summary.startsWith("Coordinate requirement change"));

  const note = contextBriefNote({ issueKey: "CI-9", checkedAt: NOW, gaps });
  assert.ok(note.includes("requirementChange"));
  assert.ok(note.includes("Readiness was not changed"));
  assert.ok(note.length <= 5_000);
});

test("P1: saveCodeIndex persists with cloudId and loadCodeIndex round-trips", async () => {
  const rows = new Map<string, unknown>();
  const backend: StorageBackend = {
    async get(key) {
      return rows.get(key);
    },
    async put(key, value) {
      rows.set(key, value);
    },
    async delete(key) {
      rows.delete(key);
    },
    async list(prefix, limit) {
      const matched = [...rows.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .slice(0, limit)
        .map(([key, value]) => ({ key, value }));
      return { rows: matched, truncated: false };
    },
  };
  const store = createEntityStore({ backend, cloudId: CLOUD, clock: () => NOW });
  const payload = {
    project: "distributor-core-v2",
    generatedAt: NOW,
    modules: [
      { path: "src/auth/tokenRotation.ts", symbols: ["rotateRefreshToken"] },
      { path: "src/webhooks/signatureGuard.ts", symbols: ["verifyWebhookSignature"] },
      { path: "src/orders/distributorSync.ts", symbols: ["syncDistributorBatchOrders"] },
      { path: "src/orders/idempotencyStore.ts", symbols: ["acquireIdempotencyKey"] },
    ],
  };

  const saved = await saveCodeIndex(CLOUD, payload, NOW, store);
  assert.equal(saved.ok, true);
  assert.equal(saved.modules, 4);
  assert.equal(saved.dropped, 0);

  const loaded = await loadCodeIndex(CLOUD, store);
  assert.ok(loaded !== null);
  assert.equal(loaded.index.modules.length, 4);
  assert.equal(loaded.savedAt, NOW);
  assert.deepEqual(
    loaded.index.modules.map((m) => m.path),
    [
      "src/auth/tokenRotation.ts",
      "src/orders/distributorSync.ts",
      "src/orders/idempotencyStore.ts",
      "src/webhooks/signatureGuard.ts",
    ],
  );
});
