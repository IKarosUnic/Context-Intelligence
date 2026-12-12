/**
 * L5 property-based fuzzing.
 *
 * One seeded PRNG drives every scenario, so a failure is reproducible from the
 * seed in the message. No wall-clock time, no Math.random, no network.
 *
 * Covered families:
 * 1. Graph chaos: cycles, deep diamonds, expired edges, orphan nodes.
 * 2. Temporal drift: clock skew, several status transitions, concurrent page
 *    updates.
 * 3. Hostile ADF / XHTML: deep nesting, empty tables, no headings, special
 *    characters and large bodies.
 * 4. Sharding: multibyte and escape-heavy bodies above 180 KiB.
 * 5. Evidence suppression: panel hides and counts exactly what was not verified.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { blastRadius, walkAffected } from "../src/core/propagation.ts";
import { temporalDriftFindings } from "../src/core/rules.ts";
import { sectionsFromAdf, sectionsFromXhtml, diffSectionDocuments } from "../src/core/adfDiff.ts";
import { extractRequirements, DeterministicBriefSynthesizer } from "../src/intelligence/adapter.ts";
import { buildIssueContextResponse, type BuildIssueContextInput } from "../src/core/panel.ts";
import { createEntityStore, splitIntoChunkRows, chunkRowBytes, utf8Bytes } from "../src/adapters/store.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { POLICY_V1 } from "../src/core/policy.ts";
import type { ContextGap, Relationship, SourceRecord, AssessmentCoverage } from "../src/core/types.ts";

const SEED = 0x5eed_1a2b;
const AT = "2026-01-01T00:00:00.000Z";
/** Every generated case increments this, so the 200-case floor is checked. */
let executedScenarios = 0;
function nextScenario(): number {
  executedScenarios += 1;
  return executedScenarios;
}

/** mulberry32: small, fast, deterministic. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private readonly next: () => number;

  constructor(seed: number) {
    this.next = mulberry32(seed);
  }

  float(): number {
    return this.next();
  }

  int(maxExclusive: number): number {
    return Math.floor(this.float() * maxExclusive);
  }

  between(min: number, max: number): number {
    return min + this.int(max - min + 1);
  }

  chance(probability: number): boolean {
    return this.float() < probability;
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)] as T;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = this.int(i + 1);
      const a = copy[i] as T;
      copy[i] = copy[j] as T;
      copy[j] = a;
    }
    return copy;
  }
}

const EDGE_TYPES = ["blocks", "dependsOn", "documentsWorkItem", "linksTo", "supersedes"] as const;

function randomGraph(rng: Rng): { edges: Relationship[]; startId: string } {
  const nodeCount = rng.between(6, 40);
  const edgeCount = rng.between(8, 120);
  const edges: Relationship[] = [];

  for (let index = 0; index < edgeCount; index += 1) {
    const from = `work:N-${rng.int(nodeCount)}`;
    const to = `work:N-${rng.int(nodeCount)}`;
    const closed = rng.chance(0.15);
    edges.push({
      id: `e${index}`,
      cloudId: "c1",
      fromId: from,
      toId: to,
      type: rng.pick(EDGE_TYPES),
      evidenceSourceId: `page:${rng.int(20)}`,
      validFrom: AT,
      ...(closed ? { validTo: "2026-02-01T00:00:00.000Z" } : {}),
      firstSeenAt: AT,
      lastSeenAt: AT,
    } as Relationship);
  }

  // One entry edge so the walk always starts inside the graph.
  edges.push({
    id: "entry",
    cloudId: "c1",
    fromId: "doc:entry",
    toId: `work:N-${rng.int(nodeCount)}`,
    type: "documentsWorkItem",
    evidenceSourceId: "page:entry",
    validFrom: AT,
    firstSeenAt: AT,
    lastSeenAt: AT,
  } as Relationship);

  return { edges, startId: "doc:entry" };
}

/** Layered diamond: two nodes per level, both paths merge at the next level. */
function diamondEdges(depth: number): Relationship[] {
  const edges: Relationship[] = [];
  const at = AT;
  const make = (id: string, fromId: string, toId: string): Relationship =>
    ({
      id,
      cloudId: "c1",
      fromId,
      toId,
      type: "dependsOn",
      evidenceSourceId: "page:d",
      validFrom: at,
      firstSeenAt: at,
      lastSeenAt: at,
    }) as Relationship;
  edges.push({
    id: "d-entry",
    cloudId: "c1",
    fromId: "doc:diamond",
    toId: "work:D-0a",
    type: "documentsWorkItem",
    evidenceSourceId: "page:diamond",
    validFrom: at,
    firstSeenAt: at,
    lastSeenAt: at,
  } as Relationship);
  for (let level = 0; level < depth; level += 1) {
    for (const branch of ["a", "b"] as const) {
      edges.push(
        make(`d-${level}-${branch}-next`, `work:D-${level + 1}${branch}`, `work:D-${level}a`),
      );
    }
  }
  return edges;
}

function signature(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item instanceof Map) {
      return [...item.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    }
    return item;
  });
}

test("fuzz/graph: 40 random topologies terminate, stay bounded and are order-independent", () => {
  for (let scenario = 0; scenario < 40; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const { edges, startId } = randomGraph(rng);
    const maxDepth = rng.between(1, POLICY_V1.maxBlastDepth);
    const maxNodes = rng.between(5, POLICY_V1.maxGraphNodes);

    const blast = blastRadius(edges, startId, { maxDepth, maxNodes });
    assert.ok(blast.affected.length <= maxNodes, `seed ${seed}: node cap`);
    assert.ok(blast.affected.every((item) => item.depth <= maxDepth), `seed ${seed}: depth cap`);
    assert.ok(Number.isFinite(blast.totalScore) && blast.totalScore >= 0, `seed ${seed}: score`);
    assert.ok(blast.activeCount <= blast.affected.length, `seed ${seed}: active count`);
    assert.ok(
      blast.affected.every((item) =>
        item.path.every((step) => step.evidenceSourceId.length > 0),
      ),
      `seed ${seed}: every path step cites evidence`,
    );
    assert.ok(
      Object.values(blast.byEdgeType).every((count) => count >= 0),
      `seed ${seed}: edge counters`,
    );

    const walk = walkAffected(edges, startId, { maxDepth, maxNodes });
    assert.ok(walk.steps.every((step) => step.depth <= maxDepth), `seed ${seed}: walk depth`);

    // Permuting the edge list must not change the answer.
    const permuted = rng.shuffle(edges);
    const again = blastRadius(permuted, startId, { maxDepth, maxNodes });
    assert.equal(signature(again), signature(blast), `seed ${seed}: order independence`);

    // Same seed, same input -> identical answer.
    const replay = blastRadius(randomGraph(new Rng(seed)).edges, startId, { maxDepth, maxNodes });
    assert.equal(signature(replay), signature(blast), `seed ${seed}: determinism`);
  }
});

test("fuzz/graph: diamonds to depth 8 are guarded and never loop", () => {
  for (let depth = 1; depth <= 8; depth += 1) {
    const edges = diamondEdges(depth);
    const started = performance.now();
    const blast = blastRadius(edges, "doc:diamond", { maxDepth: depth, maxNodes: 200 });
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 1_000, `depth ${depth}: ${elapsed.toFixed(0)} ms`);
    assert.ok(blast.affected.length <= 200, `depth ${depth}: node cap`);
    assert.ok(
      blast.affected.every((item) => new Set(item.path.map((step) => step.fromId)).size === item.path.length),
      `depth ${depth}: no repeated node in one path`,
    );
    // A cycle must be cut, not followed forever.
    const cyclic = [
      ...edges,
      {
        id: "cycle",
        cloudId: "c1",
        fromId: "work:D-0a",
        toId: "work:D-0a",
        type: "dependsOn",
        evidenceSourceId: "page:c",
        validFrom: AT,
        firstSeenAt: AT,
        lastSeenAt: AT,
      } as Relationship,
    ];
    assert.ok(blastRadius(cyclic, "doc:diamond").affected.length <= 200);
  }
});

function record(over: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: "jira:X-1",
    cloudId: "c1",
    kind: "jiraIssue",
    sourceId: "X-1",
    url: "https://x/browse/X-1",
    title: null,
    excerpt: null,
    contentHash: "h",
    snapshotVersion: null,
    sourceUpdatedAt: "2026-12-02T00:00:00.000Z",
    ingestedAt: "2026-12-02T00:00:00.000Z",
    lastSeenAt: "2026-12-02T00:00:00.000Z",
    bodyState: "present",
    textOwnerAccountId: null,
    statusCategory: "indeterminate",
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
    ...over,
  };
}

test("fuzz/temporalDrift: clock skew never invents a drift finding", () => {
  for (let scenario = 0; scenario < 40; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const base = Date.parse("2026-12-01T00:00:00.000Z");
    const startedAt = new Date(base + rng.between(-3_600_000, 3_600_000)).toISOString();
    const issue = record({
      startedAt: rng.chance(0.2) ? null : startedAt,
      statusCategory: rng.pick(["new", "indeterminate", "done"]),
    });
    const documents: SourceRecord[] = Array.from({ length: rng.between(1, 4) }, (_, index) =>
      record({
        id: `page:${index}`,
        kind: "confluencePage",
        sourceId: String(index),
        sourceUpdatedAt: new Date(base + rng.between(-86_400_000, 86_400_000)).toISOString(),
        hasContent: rng.chance(0.85),
        bodyState: rng.chance(0.9) ? "present" : "unavailable",
      } as Partial<SourceRecord>),
    );

    const findings = temporalDriftFindings(issue, documents, "2026-12-10T00:00:00.000Z");
    for (const finding of findings) {
      assert.equal(finding.ruleId, "temporalDrift", `seed ${seed}`);
      assert.ok(finding.evidenceIds.length === 2, `seed ${seed}: two evidence items`);
      assert.ok(finding.detectedAt.length > 0, `seed ${seed}`);
    }
    if (issue.startedAt === null || issue.statusCategory === "new") {
      assert.equal(findings.length, 0, `seed ${seed}: no start time, no drift`);
    }
    const replayed = temporalDriftFindings(issue, rng.shuffle(documents), "2026-12-10T00:00:00.000Z");
    assert.equal(
      signature(replayed.map((gap) => gap.id).sort()),
      signature(findings.map((gap) => gap.id).sort()),
      `seed ${seed}: drift is order-independent`,
    );
  }
});

const SPECIAL_CHARS = ["a", "Z", "ñ", "漢", "🎯", '"', "\\", "\u0000", "\u001f", "\u007f", "\ud800"];

function randomText(rng: Rng, maxLength: number): string {
  const length = rng.between(0, maxLength);
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += rng.pick(SPECIAL_CHARS);
  }
  return out;
}

function hostileAdf(rng: Rng): unknown {
  const content: unknown[] = [];
  const blocks = rng.between(0, 30);
  for (let index = 0; index < blocks; index += 1) {
    const roll = rng.int(6);
    if (roll === 0) {
      content.push({
        type: "heading",
        attrs: { level: rng.between(1, 6) },
        content: [{ type: "text", text: randomText(rng, 20) }],
      });
    } else if (roll === 1) {
      content.push({ type: "paragraph", content: [{ type: "text", text: randomText(rng, 120) }] });
    } else if (roll === 2) {
      content.push({ type: "table", content: [] });
    } else if (roll === 3) {
      content.push({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: randomText(rng, 30) }] }] },
            ],
          },
        ],
      });
    } else if (roll === 4) {
      // Deep nesting, up to the parser bound.
      let node: unknown = { type: "text", text: randomText(rng, 10) };
      const depth = rng.between(1, 60);
      for (let level = 0; level < depth; level += 1) {
        node = { type: level % 2 === 0 ? "bulletList" : "listItem", content: [node] };
      }
      content.push(node);
    } else {
      content.push({ type: "codeBlock", content: [{ type: "text", text: randomText(rng, 60) }] });
    }
  }
  return { type: "doc", version: 1, content };
}

function hostileXhtml(rng: Rng): string {
  const parts: string[] = [];
  const blocks = rng.between(0, 20);
  for (let index = 0; index < blocks; index += 1) {
    const roll = rng.int(5);
    const text = randomText(rng, 80);
    if (roll === 0) parts.push(`<h${rng.between(1, 6)}>${text}</h${rng.between(1, 6)}>`);
    else if (roll === 1) parts.push(`<p>${text}</p>`);
    else if (roll === 2) parts.push("<table><tr><td></td></tr></table>");
    else if (roll === 3) parts.push(`<li>${text}`);
    else parts.push(`<div>${"<div>".repeat(rng.between(1, 40))}${text}`);
  }
  return parts.join("");
}

test("fuzz/adf: hostile ADF and XHTML are bounded, deterministic and never throw", () => {
  for (let scenario = 0; scenario < 40; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const adf = hostileAdf(rng);
    const parsed = sectionsFromAdf(adf);
    assert.ok(parsed.sections.length <= POLICY_V1.maxSectionBlocks, `seed ${seed}: section bound`);
    const blockCount = parsed.sections.reduce((sum, section) => sum + section.blocks.length, 0);
    assert.ok(blockCount <= POLICY_V1.maxSectionBlocks, `seed ${seed}: block bound`);
    assert.ok(
      parsed.sections.every((section) => section.blocks.every((block) => block.blockHash.length === 16)),
      `seed ${seed}: block hashes`,
    );

    const replay = sectionsFromAdf(hostileAdf(new Rng(seed)));
    assert.equal(signature(replay), signature(parsed), `seed ${seed}: ADF determinism`);

    const html = hostileXhtml(rng);
    const xhtml = sectionsFromXhtml(html);
    assert.ok(Number.isFinite(xhtml.sections.length), `seed ${seed}: XHTML sections`);
    // The same string must parse to the same tree: no hidden state in the parser.
    assert.equal(signature(sectionsFromXhtml(html)), signature(xhtml), `seed ${seed}: XHTML determinism`);

    // Extraction never throws on hostile input and never invents evidence.
    const verified = new Set(
      parsed.sections.flatMap((section) => section.blockHashes.map((hash) => `page:f::${hash}`)),
    );
    const extraction = extractRequirements({
      sourceId: "page:f",
      document: parsed,
      verifiedBlocks: verified,
    });
    assert.ok(
      extraction.obligations.every((item) => verified.has(`${item.sourceId}::${item.blockHash}`)),
      `seed ${seed}: obligations are grounded`,
    );
    assert.ok(
      extraction.contradictions.every((item) =>
        item.blockHashes.every((hash) => verified.has(`${item.sourceId}::${hash}`)),
      ),
      `seed ${seed}: contradictions are grounded`,
    );

    // A diff of a document with itself is empty.
    const self = diffSectionDocuments(parsed, parsed, "page:f");
    assert.equal(self.changes.length, 0, `seed ${seed}: self diff is empty`);
  }
});

test("fuzz/sharding: multibyte and escape-heavy rows never exceed the chunk budget", () => {
  for (let scenario = 0; scenario < 40; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const pool = ["漢", "🎯", '"', "\\", "\u0000", "\u001f", "ñ", "a"];
    // Build in one pass: every character is at least one byte, so the target
    // length is a lower bound on the byte size. No quadratic re-measuring.
    const target = rng.between(190_000, 240_000);
    const body = Array.from({ length: target }, () => rng.pick(pool)).join("");
    assert.ok(utf8Bytes(body) >= target, `seed ${seed}: body is large enough`);
    const json = JSON.stringify({ cloudId: "c1", id: "s", body });
    const fullKey = "ci-section:page:1";
    const chunks = splitIntoChunkRows(json, {
      cloudId: "c1",
      fullKey,
      maxRowBytes: POLICY_V1.shardChunkBytes,
    });
    assert.ok(chunks.length >= 2, `seed ${seed}: the body is split`);
    assert.ok(chunks.length <= POLICY_V1.maxShardParts, `seed ${seed}: part budget`);
    chunks.forEach((chunk, index) => {
      const rowBytes = chunkRowBytes("c1", fullKey, index, chunk);
      assert.ok(rowBytes <= POLICY_V1.shardChunkBytes, `seed ${seed}: chunk ${index} is ${rowBytes} bytes`);
      assert.ok(rowBytes <= POLICY_V1.maxValueBytes, `seed ${seed}: chunk ${index} under the platform limit`);
    });
    assert.equal(chunks.join(""), json, `seed ${seed}: chunks rebuild the body exactly`);
    assert.ok(JSON.parse(chunks.join("")) !== null);
  }
});

test("fuzz/storage: a sharded row round-trips with multibyte content and tenant isolation", async () => {
  for (let scenario = 0; scenario < 10; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const backend = createFakeStorage();
    const cloudId = `cloud-${seed}`;
    const store = createEntityStore({
      backend,
      cloudId,
      clock: fixedClock(AT),
      sleep: async () => undefined,
      random: () => 0.5,
    });
    const text = Array.from({ length: 220_000 }, () =>
      rng.pick(["漢", "🎯", '"', "\\", "a", "\ud800"]),
    ).join("");
    assert.ok(utf8Bytes(text) >= 220_000, `seed ${seed}: text is large enough`);
    const value = {
      cloudId,
      id: "sections:page:1",
      sourceId: "page:1",
      sections: [{ sectionId: "sec:1", headingPath: ["漢"], text }],
    };
    await store.put("ci-section", "page:1", value);
    assert.ok(backend.rows.size > 1, `seed ${seed}: the row is sharded`);
    assert.deepEqual(await store.get("ci-section", "page:1"), value, `seed ${seed}: round trip`);

    const other = createEntityStore({ backend, cloudId: "another", clock: fixedClock(AT) });
    assert.equal(await other.get("ci-section", "page:1"), undefined, `seed ${seed}: tenant read`);
    assert.deepEqual(await other.list("ci-section", ""), [], `seed ${seed}: tenant list`);
  }
});

function randomGap(rng: Rng, index: number): ContextGap {
  const evidence = Array.from({ length: rng.between(1, 3) }, (_, position) => `page:${rng.int(4)}:${index}:${position}`);
  return {
    id: `gap:${index}`,
    cloudId: "c1",
    workItemId: "jira:X-1",
    gapType: rng.pick(["outdatedDocument", "temporalDrift", "missingDocument"] as const),
    severity: rng.pick(["low", "medium", "high"] as const),
    evidenceIds: evidence,
    evidenceClass: rng.chance(0.9) ? "confirmed" : "requires_human_validation",
    ruleId: rng.pick(["outdatedDocument", "temporalDrift", "closedDependency"] as const),
    ruleVersion: "v1",
    explanation: "finding",
    detectedAt: "2026-12-10T00:00:00.000Z",
  };
}

const COVERAGE: AssessmentCoverage = {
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
};

test("fuzz/evidence: hidden gaps and suppressed evidence are counted exactly", () => {
  for (let scenario = 0; scenario < 40; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const issue = record();
    const page = record({ id: "page:0", kind: "confluencePage", sourceId: "0" });
    const gaps = Array.from({ length: rng.between(0, 6) }, (_, index) => randomGap(rng, index));
    const allIds = new Set([issue.id, page.id, ...gaps.flatMap((gap) => gap.evidenceIds)]);
    const verifiedSourceIds = new Set([...allIds].filter(() => rng.chance(0.6)));
    verifiedSourceIds.add(issue.id);

    const input: BuildIssueContextInput = {
      issue,
      pages: [page],
      gaps,
      coverage: COVERAGE,
      verifiedSourceIds,
      checkedAt: "2026-12-10T00:00:00.000Z",
      cloudId: "c1",
    };
    const response = buildIssueContextResponse(input);

    const open = gaps.filter((gap) => gap.resolvedAt === undefined && gap.supersededById === undefined);
    assert.equal(
      response.gaps.length + response.hiddenGapCount,
      open.length,
      `seed ${seed}: every open gap is shown or counted`,
    );
    const known = new Set([issue.id, page.id]);
    const expectedHidden = open.filter((gap) => {
      const confirmed = gap.evidenceClass === "confirmed" || (gap.evidenceClass === undefined && gap.ruleId !== "closedDependency");
      const verified = gap.evidenceIds.every((id) => verifiedSourceIds.has(id));
      const knownAll = gap.evidenceIds.every((id) => known.has(id));
      return !confirmed || !verified || !knownAll;
    });
    assert.equal(
      response.suppressedEvidenceCount,
      expectedHidden.reduce((sum, gap) => sum + gap.evidenceIds.length, 0),
      `seed ${seed}: suppressed evidence count`,
    );
    // A hidden gap blocks a `ready` verdict, it never produces one.
    if (response.hiddenGapCount > 0) {
      assert.notEqual(response.assessment?.state, "ready", `seed ${seed}: hidden gap blocks ready`);
    }
    // No suppressed gap leaks its evidence into the response.
    const shownIds = new Set(response.gaps.flatMap((gap) => gap.evidence.map((item) => item.sourceId)));
    for (const item of shownIds) {
      assert.ok(verifiedSourceIds.has(item), `seed ${seed}: only verified evidence is shown`);
    }
  }
});

test("fuzz/brief: every profile keeps the factual readiness and cites only verified ids", () => {
  for (let scenario = 0; scenario < 30; scenario += 1) {
    const seed = SEED + nextScenario();
    const rng = new Rng(seed);
    const gaps = Array.from({ length: rng.between(0, 5) }, (_, index) => randomGap(rng, index));
    const verified = new Set(gaps.flatMap((gap) => (rng.chance(0.7) ? gap.evidenceIds : [])));
    const before = buildIssueContextResponse({
      issue: record(),
      pages: [],
      gaps,
      coverage: COVERAGE,
      verifiedSourceIds: verified,
      checkedAt: "2026-12-10T00:00:00.000Z",
      cloudId: "c1",
    });

    for (const role of ["developer", "tech-lead", "qa", "pm"] as const) {
      const brief = DeterministicBriefSynthesizer.synthesize({
        gaps,
        verifiedEvidenceIds: verified,
        profile: {
          cloudId: "c1",
          accountId: "a1",
          enabled: true,
          activeRole: role,
          familiarity: "working",
          density: "brief-first",
          updatedAt: "2026-12-10T00:00:00.000Z",
        },
      });
      assert.equal(brief.readinessUnchanged, true, `seed ${seed}/${role}: readiness untouched`);
      assert.ok(
        brief.evidenceIds.every((id) => verified.has(id)),
        `seed ${seed}/${role}: no unverified citation`,
      );
      assert.ok(brief.bullets.every((bullet) => bullet.evidenceIds.length > 0), `seed ${seed}/${role}: no empty bullet`);
    }

    const after = buildIssueContextResponse({
      issue: record(),
      pages: [],
      gaps,
      coverage: COVERAGE,
      verifiedSourceIds: verified,
      checkedAt: "2026-12-10T00:00:00.000Z",
      cloudId: "c1",
    });
    assert.equal(after.assessment?.score, before.assessment?.score, `seed ${seed}: score unchanged`);
    assert.equal(after.assessment?.state, before.assessment?.state, `seed ${seed}: state unchanged`);
  }
});

test("fuzz/determinism: the whole suite is a pure function of the seed", () => {
  const run = (seed: number): string => {
    const rng = new Rng(seed);
    const { edges, startId } = randomGraph(rng);
    const blast = blastRadius(edges, startId, { maxDepth: 4, maxNodes: 100 });
    const doc = sectionsFromAdf(hostileAdf(rng));
    const next = sectionsFromAdf(hostileAdf(rng));
    const diff = diffSectionDocuments(doc, next, "page:x");
    return signature({ blast, diff, sections: doc.sections.length });
  };
  for (let scenario = 0; scenario < 20; scenario += 1) {
    const seed = SEED + nextScenario();
    assert.equal(run(seed), run(seed), `seed ${seed}: same seed, same result`);
  }
});

test("fuzz/coverage: the suite executed at least 200 seeded scenarios", () => {
  // 40 graph + 40 drift + 40 ADF + 40 sharding + 10 storage + 40 evidence
  // + 30 brief + 20 determinism = 260.
  assert.ok(executedScenarios >= 200, `executed ${executedScenarios} scenarios`);
});
