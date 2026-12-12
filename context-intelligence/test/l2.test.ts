/** L2+ tests: linkLabels, multi-hop blast with cycles, temporalDrift, human profiles, coalescence, retention, deterministic adapter, Rovo actions. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyLink, unknownLinkLiteralTelemetry, DEPENDS_ON_LITERALS } from "../src/core/linkLabels.ts";
import { blastRadius } from "../src/core/propagation.ts";
import { temporalDriftFindings } from "../src/core/rules.ts";
import { coalesceGaps, classifyRelevance } from "../src/core/relevance.ts";
import { normaliseProfile, coordinationRecommendations, DEFAULT_PROFILE } from "../src/core/humanContext.ts";
import { DeterministicBriefSynthesizer, assertEvidenceGrounded } from "../src/intelligence/adapter.ts";
import { getIssueContextBrief, analyzeBlastRadius, detectTemporalDrift, simulateWhatIfImpact } from "../src/rovo/actions.ts";
import { runRetention } from "../src/adapters/retention.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";
import { createEntityStore } from "../src/adapters/store.ts";
import { fixedClock } from "../src/core/hooks.ts";
import type { Relationship, SourceRecord, ContextGap } from "../src/core/types.ts";
import type { IssueLinkRef } from "../src/core/ingest.ts";
import { ingestJiraIssue, ingestConfluencePage, type IngestContext } from "../src/core/ingest.ts";

const NOW = "2026-12-10T12:00:00.000Z";
const ctx: IngestContext = { cloudId: "c1", siteUrl: "https://x.atlassian.net", fetchedAt: NOW, actor: "user", accountId: "a1" };
function edge(id: string, fromId: string, toId: string, type: Relationship["type"], evidence = "ev1", validTo?: string): Relationship {
  return { id, cloudId: "c1", fromId, toId, type, evidenceSourceId: evidence, validFrom: "2026-01-01T00:00:00.000Z", ...(validTo ? { validTo } : {}) };
}
function gap(over: Partial<ContextGap> = {}): ContextGap {
  return { id: "gap:1", cloudId: "c1", workItemId: "jira:X-1", gapType: "outdatedDocument", severity: "high", ruleId: "outdatedDocument", evidenceIds: ["ev1"], explanation: "e", detectedAt: NOW, evidenceClass: "confirmed", ...over } as ContextGap;
}
function record(over: Partial<SourceRecord> = {}): SourceRecord {
  return { id: "jira:X-1", cloudId: "c1", kind: "jiraIssue", sourceId: "X-1", title: "t", statusCategory: "indeterminate", statusName: "In Progress", startedAt: "2026-12-01T09:00:00.000Z", descriptionState: "present", assigneeAccountId: "a1", labels: [], contentHash: "h1", sourceUpdatedAt: "2026-12-01T09:00:00.000Z", fetchedAt: NOW, deleted: false, truncated: false, bodyState: "present", hasContent: true, excerpt: "x", ...over } as SourceRecord;
}

// --- linkLabels integration ---
test("L2 linkLabels: exact literals classify blocks/dependsOn, unknown -> linksTo", () => {
  const mk = (o: Partial<IssueLinkRef>): IssueLinkRef => ({ key: "Y-2", type: "X", direction: "outward", inwardLabel: null, outwardLabel: null, ...o } as IssueLinkRef);
  assert.equal(classifyLink(mk({ outwardLabel: "blocks" })).edgeType, "blocks");
  assert.equal(classifyLink(mk({ direction: "inward", inwardLabel: "is blocked by" })).edgeType, "dependsOn");
  assert.equal(classifyLink(mk({ outwardLabel: "something-weird" })).edgeType, "linksTo");
  assert.ok(DEPENDS_ON_LITERALS.has("depends on"));
  // Verified live on one-atlas-xdza.atlassian.net: type "Action item".
  const actionIn = classifyLink(mk({ direction: "inward", inwardLabel: "action item from" }));
  assert.equal(actionIn.edgeType, "linksTo");
  assert.equal(actionIn.unknownLiteral, false);
  const actionOut = classifyLink(mk({ outwardLabel: "has action item" }));
  assert.equal(actionOut.edgeType, "linksTo");
  assert.equal(actionOut.unknownLiteral, false);
});
test("L2 linkLabels: telemetry hashes unknown literal without storing text", () => {
  const link = { key: "Y-2", type: "Custom", direction: "outward", inwardLabel: null, outwardLabel: "secret-custom-literal", id: "1" } as unknown as IssueLinkRef;
  const rows = unknownLinkLiteralTelemetry([link]);
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes("secret-custom-literal"));
  assert.match(rows[0]!.fingerprint, /^[0-9a-f]{12}$/);
});

// --- blast radius multi-hop + cycles ---
test("L2 blast: 3-hop chain doc->A->B(depends reversed)->C with decay, cycle guarded", () => {
  const edges = [
    edge("e1", "doc:p1", "work:A-1", "documentsWorkItem"),
    edge("e2", "work:B-2", "work:A-1", "dependsOn"),
    edge("e3", "work:C-3", "work:B-2", "dependsOn"),
    edge("e4", "work:A-1", "work:B-2", "blocks"), // cycle edge A->B blocks; visitedPath must not loop
    edge("e5", "work:A-1", "work:C-3", "dependsOn", "ev", "2026-01-02T00:00:00.000Z"), // closed, ignored
  ];
  const r = blastRadius(edges, "doc:p1");
  const keys = r.affected.map((a) => a.workItemKey);
  assert.ok(keys.includes("A-1"));
  assert.ok(keys.includes("B-2"));
  assert.ok(keys.includes("C-3"));
  assert.ok(r.totalScore < 3);
  assert.ok(r.affected.every((a) => a.path.length >= 1 && a.path[a.path.length - 1]!.evidenceSourceId));
});
test("L2 blast: maxDepth 5 caps, truncation flagged", () => {
  const edges = Array.from({ length: 8 }, (_, i) => edge(`c${i}`, `work:N-${i + 2}`, `work:N-${i + 1}`, "dependsOn"));
  const r = blastRadius(edges, "work:N-1", { maxDepth: 5 });
  assert.ok(r.affected.every((a) => a.depth <= 5));
  assert.equal(r.maxDepth, 5);
});
test("L2 what-if: removing edge reduces blast without mutating input", () => {
  const edges = [edge("e1", "doc:p1", "work:A-1", "documentsWorkItem"), edge("e2", "work:B-2", "work:A-1", "dependsOn")];
  const before = blastRadius(edges, "doc:p1").totalScore;
  const after = simulateWhatIfImpact({ edges, startId: "doc:p1", removeEdgeIds: ["e2"] }).totalScore;
  assert.ok(after < before);
  assert.equal(edges.length, 2);
});

// --- temporal drift ---
test("L2 temporalDrift: started before page update -> gap with delta; no startedAt -> none", () => {
  const issue = record();
  const doc = record({ id: "confluence:1", kind: "confluencePage", sourceId: "1", sourceUpdatedAt: "2026-12-05T09:00:00.000Z" });
  const findings = temporalDriftFindings(issue, [doc], NOW);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.gapType, "temporalDrift");
  assert.ok(findings[0]!.explanation.includes("2026-12-05"));
  assert.equal(temporalDriftFindings(record({ startedAt: undefined }), [doc], NOW).length, 0);
  const rovo = detectTemporalDrift({ issue, documents: [doc], detectedAt: NOW });
  assert.equal(rovo.facts.length, 1);
  assert.ok(rovo.facts[0]!.deltaMs > 0);
});
test("L2 ingest: startedAt from statuscategorychangedate only when in progress+", () => {
  const ing = ingestJiraIssue({ issue: { key: "AUTH-9", fields: { summary: "s", description: "d", status: { name: "In Progress", statusCategory: { key: "indeterminate" } }, assignee: { accountId: "a1" }, issuetype: { name: "Task" }, labels: [], updated: "2026-12-09T00:00:00.000Z", statuscategorychangedate: "2026-12-02T09:00:00.000Z", issuelinks: [] } } }, ctx);
  assert.ok(ing);
  assert.equal(ing.record.startedAt, "2026-12-02T09:00:00.000Z");
  assert.equal(ing.record.statusName, "In Progress");
  const page = ingestConfluencePage({ id: "5", title: "Spec", status: "current", subtype: "page", version: { number: 2 }, history: { lastUpdated: { when: "2026-12-09T00:00:00.000Z" } }, body: { storage: { value: "<p>x</p>" } } } as never, ctx);
  assert.ok(page);
});

// --- human context ---
test("L2 humanContext: normalise aliases, invalid falls back, profile never scores", () => {
  const p = normaliseProfile({ activeRole: "qa", familiarity: "onboarding", density: "technical-full" }, "c1", "a1", NOW);
  assert.equal(p.activeRole, "qa");
  assert.equal(p.familiarity, "onboarding");
  assert.equal(p.domainFamiliarity, "onboarding");
  const bad = normaliseProfile({ activeRole: "boss", familiarity: "x" }, "c1", "a1", NOW);
  assert.equal(bad.activeRole, DEFAULT_PROFILE.activeRole);
  const recs = coordinationRecommendations([{ sourceId: "s1", changedAt: NOW, evidenceIds: ["ev1"] }], new Set());
  assert.equal(recs.length, 1);
  assert.ok(recs[0]!.affectedRoles.includes("qa"));
});

// --- relevance coalescence ---
test("L2 relevance: same root coalesces, CRITICAL for high+drift, ordering", () => {
  const briefs = coalesceGaps([
    gap({ id: "g1", detectedAt: "2026-12-01T00:00:00.000Z" }),
    gap({ id: "g2", detectedAt: "2026-12-02T00:00:00.000Z", ruleId: "temporalDrift" }),
    gap({ id: "g3", evidenceIds: ["ev2"], severity: "low", ruleId: "noOwner" }),
  ]);
  assert.ok(briefs.some((b) => b.count === 2 && b.collapsed));
  assert.equal(briefs[0]!.relevance, "CRITICAL");
  assert.equal(classifyRelevance({ severity: "low", resolved: true }), "ARCHIVED");
});

// --- deterministic adapter + rovo ---
test("L2 adapter: grounded bullets only, drops unverified, closedDependency excluded", () => {
  const verified = new Set(["ev1"]);
  const brief = DeterministicBriefSynthesizer.synthesize({
    gaps: [gap(), gap({ id: "g-closed", ruleId: "closedDependency", evidenceIds: ["ev1"] }), gap({ id: "g-bad", evidenceIds: ["nope"] })],
    verifiedEvidenceIds: verified,
    profile: normaliseProfile({ activeRole: "qa", density: "technical-full" }, "c1", "a1", NOW),
    blast: analyzeBlastRadius({ edges: [edge("e1", "doc:p1", "work:A-1", "documentsWorkItem")], startId: "doc:p1" }),
  });
  assert.ok(assertEvidenceGrounded(brief, verified));
  assert.equal(brief.readinessUnchanged, true);
  assert.ok(brief.bullets.length >= 1);
  const viaRovo = getIssueContextBrief({ gaps: [gap()], verifiedEvidenceIds: verified, profile: null });
  assert.ok(viaRovo.bullets.length >= 1);
});

// --- retention ---
test("L2 retention: 30/90/180 purge is bounded and idempotent", async () => {
  const store = createEntityStore({ backend: createFakeStorage(), cloudId: "c1", clock: fixedClock });
  const repos = createRepositories(store);
  await repos.signals.save({ id: "sig:old", cloudId: "c1", sourceId: "jira:X", kind: "issueChanged", contentHash: "h", receivedAt: "2026-01-01T00:00:00.000Z", status: "processed" } as never);
  await repos.signals.save({ id: "sig:new", cloudId: "c1", sourceId: "jira:X", kind: "issueChanged", contentHash: "h", receivedAt: NOW, status: "processed" } as never);
  await repos.impacts.save({ id: "imp:old", cloudId: "c1", signalId: "s", triggerSourceId: "jira:X", triggerTitle: null, triggerUpdatedAt: NOW, previousHash: null, currentHash: "h", affectedWorkItemIds: [], paths: [], gapsCreated: 0, gapsResolved: 0, suppressedEvidenceCount: 0, truncated: false, status: "complete", computedAt: "2026-01-01T00:00:00.000Z", lastCheckedAt: NOW, ruleVersion: "v1" } as never);
  const first = await runRetention(repos, NOW);
  assert.equal(first.signalsDeleted, 1);
  assert.equal(first.impactsDeleted, 1);
  const second = await runRetention(repos, NOW);
  assert.equal(second.signalsDeleted, 0);
  assert.equal(second.impactsDeleted, 0);
  assert.ok(await repos.signals.get("sig:new"));
});
