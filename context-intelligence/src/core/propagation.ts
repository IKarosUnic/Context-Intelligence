/**
 * Context propagation (step 2.6, part C).
 *
 * A trigger changes one source. This module turns that change into a bounded,
 * deterministic plan:
 * - which work items are potentially affected, and by which path;
 * - which document gaps appear, stay, or must be resolved;
 * - one impact report that cites ids and hashes only.
 *
 * It is pure. The adapter loads rows and applies the plan, so a test can prove
 * the same input gives the same plan without storage or HTTP.
 *
 * Reverse walk: a document is linked to a work item by a `documentsWorkItem`
 * edge that leaves the document. Work items that depend on an affected work
 * item are reached through the incoming `dependsOn` edge. Depth and node count
 * are capped, and the result says when it was cut short.
 */

import { edgePrefix, docEntityId, workEntityId, type WalkResult } from "./graph";
import type { SectionChangeRef } from "./adfDiff";
import { isDocumentRule, outdatedDocumentGap } from "./rules";
import { POLICY_V1 } from "./policy";
import type {
  ContextGap,
  ImpactReport,
  ImpactStep,
  Relationship,
  SourceRecord,
} from "./types";

export interface WalkOptions {
  maxDepth?: number;
  maxNodes?: number;
}

/**
 * Which edges carry impact.
 * - From the changed document: the link to its work item.
 * - From a work item: the work items that depend on it (`dependsOn` points at
 *   the dependency, so the edge is followed backwards), and the work items it
 *   blocks (followed forwards).
 * A plain `linksTo` or a forward `dependsOn` is not impact.
 */
function nextHop(
  edge: Relationship,
  currentId: string,
  depth: number,
): string | null {
  if (depth === 0) {
    return edge.fromId === currentId && edge.type === "documentsWorkItem" ? edge.toId : null;
  }
  if (edge.toId === currentId && edge.type === "dependsOn") {
    return edge.fromId;
  }
  if (edge.fromId === currentId && edge.type === "blocks") {
    return edge.toId;
  }
  return null;
}

/**
 * Walk from a changed source to potential dependents.
 *
 * From the document we follow edges that leave it (document to work item). From
 * a work item we follow edges that point at it, because `B dependsOn A` is
 * stored as an edge from B to A. Closed edges are ignored.
 */
export function walkAffected(
  edges: Relationship[],
  startId: string,
  options: WalkOptions = {},
): WalkResult {
  const maxDepth = options.maxDepth ?? POLICY_V1.maxPropagationDepth;
  const maxNodes = options.maxNodes ?? POLICY_V1.maxGraphNodes;

  const open = edges
    .filter((edge) => edge.validTo === undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  const visited = new Set<string>([startId]);
  const queue: Array<{ entityId: string; depth: number; path: ImpactStep[] }> = [
    { entityId: startId, depth: 0, path: [] },
  ];
  const steps: WalkResult["steps"] = [];
  let truncated = false;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) {
      continue;
    }
    for (const edge of open) {
      const nextId = nextHop(edge, current.entityId, current.depth);
      if (nextId === null || visited.has(nextId)) {
        continue;
      }
      if (visited.size >= maxNodes) {
        truncated = true;
        break;
      }
      visited.add(nextId);
      const step = {
        entityId: nextId,
        depth: current.depth + 1,
        path: [
          ...current.path,
          {
            fromId: edge.fromId,
            toId: edge.toId,
            edgeType: edge.type,
            evidenceSourceId: edge.evidenceSourceId,
          },
        ],
      };
      steps.push(step);
      queue.push(step);
    }
  }

  return { steps, truncated };
}

/** Work item ids (issue keys) reached by a walk, in path order. */
export function affectedWorkItemIds(walk: WalkResult): string[] {
  const keys: string[] = [];
  for (const step of walk.steps) {
    if (!step.entityId.startsWith("work:")) {
      continue;
    }
    const key = step.entityId.slice("work:".length);
    if (!keys.includes(key)) {
      keys.push(key);
    }
  }
  return keys;
}

/**
 * Edges from documents to one work item, read from an edge list.
 * Used for a Jira-side change, where the affected work item is known.
 */
export function documentEdgesFor(
  edges: Relationship[],
  workItemId: string,
): Relationship[] {
  return edges.filter(
    (edge) =>
      edge.validTo === undefined &&
      edge.type === "documentsWorkItem" &&
      edge.toId === workItemId,
  );
}

export interface GapDiff {
  /** Gaps to write: new ids, and reopened ids. */
  created: ContextGap[];
  /** Open gaps that no longer hold. */
  resolved: string[];
  /** Gaps that already exist and stay unchanged. */
  unchanged: ContextGap[];
}

/**
 * Compare the recomputed gaps for one work item with the stored ones.
 * Only document rules move here; other rules are owned by the panel path.
 */
export function diffDocumentGaps(
  existing: ContextGap[],
  next: ContextGap[],
): GapDiff {
  const openExisting = existing.filter(
    (gap) =>
      gap.resolvedAt === undefined &&
      gap.supersededById === undefined &&
      isDocumentRule(gap.ruleId),
  );
  const nextIds = new Set(next.map((gap) => gap.id));

  const created: ContextGap[] = [];
  const unchanged: ContextGap[] = [];

  for (const gap of next) {
    const stored = openExisting.find((item) => item.id === gap.id);
    if (stored !== undefined) {
      unchanged.push(stored);
      continue;
    }
    // A gap that was resolved earlier and now holds again is reopened with a
    // fresh detection time, so the stored row keeps its single resolved window.
    created.push(gap);
  }

  const resolved = openExisting
    .filter((gap) => !nextIds.has(gap.id))
    .map((gap) => gap.id);

  return { created, resolved, unchanged };
}

export interface ImpactPlanInput {
  cloudId: string;
  signalId: string;
  changed: SourceRecord;
  previousHash: string | null;
  /** Work item id (`jira:PROJ-42`) to stored record. Missing means unreadable. */
  workItems: ReadonlyMap<string, SourceRecord>;
  /** Documents reached by the same change, by record id. */
  documents: ReadonlyMap<string, SourceRecord>;
  /** Stored gaps per work item record id. */
  existingGaps: ReadonlyMap<string, ContextGap[]>;
  walk: WalkResult;
  now: string;
}

export interface ImpactPlan {
  report: ImpactReport;
  gapsToSave: ContextGap[];
  gapsToResolve: Array<{ workItemId: string; gapId: string }>;
  unchangedGapCount: number;
}

function pathKey(step: ImpactStep): string {
  return `${step.fromId}>${step.edgeType}>${step.toId}@${step.evidenceSourceId}`;
}

/**
 * Build the impact report and the gap writes for one change.
 * Deterministic: same inputs, same report id and same body.
 */
export function planImpact(input: ImpactPlanInput): ImpactPlan {
  const reached = new Set(affectedWorkItemIds(input.walk));
  // A Jira-side change is its own affected work item even when no walk runs.
  for (const id of input.workItems.keys()) {
    if (id.startsWith("jira:")) {
      reached.add(id.slice("jira:".length));
    }
  }
  const keys = [...reached].slice(0, POLICY_V1.maxAffectedWorkItems);
  const allPaths: ImpactStep[] = [];
  const seenPaths = new Set<string>();
  for (const walked of input.walk.steps) {
    for (const step of walked.path) {
      const key = pathKey(step);
      if (!seenPaths.has(key)) {
        seenPaths.add(key);
        allPaths.push(step);
      }
    }
  }

  const gapsToSave: ContextGap[] = [];
  const gapsToResolve: Array<{ workItemId: string; gapId: string }> = [];
  let unchanged = 0;
  const knownDocuments = new Set(input.documents.keys());

  for (const key of keys) {
    const workItemId = `jira:${key}`;
    const issue = input.workItems.get(workItemId);
    if (issue === undefined) {
      continue;
    }
    // A deleted work item gets no new document gaps, and its open document
    // gaps close. The issue rows and the audit history stay.
    if (input.changed.deleted && input.changed.id === workItemId) {
      for (const gap of input.existingGaps.get(workItemId) ?? []) {
        if (
          gap.resolvedAt === undefined &&
          gap.supersededById === undefined &&
          isDocumentRule(gap.ruleId)
        ) {
          gapsToResolve.push({ workItemId, gapId: gap.id });
        }
      }
      continue;
    }
    const next: ContextGap[] = [];
    for (const document of input.documents.values()) {
      const gap = outdatedDocumentGap(issue, document, input.now);
      if (gap !== null) {
        next.push(gap);
      }
    }
    const diff = diffDocumentGaps(input.existingGaps.get(workItemId) ?? [], next);
    gapsToSave.push(...diff.created);
    unchanged += diff.unchanged.length;
    for (const gapId of diff.resolved) {
      // Only resolve a gap whose document this run actually saw. A missing
      // document is a coverage gap, not evidence that the gap is gone.
      const stored = (input.existingGaps.get(workItemId) ?? []).find((gap) => gap.id === gapId);
      if (stored !== undefined && stored.evidenceIds.some((id) => knownDocuments.has(id))) {
        gapsToResolve.push({ workItemId, gapId });
      }
    }
  }

  const report: ImpactReport = {
    id: `imp:${input.signalId}`,
    cloudId: input.cloudId,
    signalId: input.signalId,
    triggerSourceId: input.changed.id,
    triggerTitle: null,
    triggerUpdatedAt: input.changed.sourceUpdatedAt,
    previousHash: input.previousHash,
    currentHash: input.changed.contentHash,
    affectedWorkItemIds: keys,
    paths: allPaths.slice(0, POLICY_V1.maxImpactPaths),
    gapsCreated: gapsToSave.length,
    gapsResolved: gapsToResolve.length,
    suppressedEvidenceCount: 0,
    truncated:
      input.walk.truncated ||
      reached.size > POLICY_V1.maxAffectedWorkItems ||
      allPaths.length > POLICY_V1.maxImpactPaths,
    status: "complete",
    computedAt: input.now,
    lastCheckedAt: input.now,
    ruleVersion: POLICY_V1.ruleVersion,
  };

  return { report, gapsToSave, gapsToResolve, unchangedGapCount: unchanged };
}

/** Entity id for a changed record, so the walk starts in the right place. */
export function startEntityIdFor(record: SourceRecord): string {
  return record.kind === "confluencePage"
    ? docEntityId(record.sourceId)
    : workEntityId(record.sourceId);
}

export { edgePrefix };

export interface CausalStep {
  fromId: string;
  toId: string;
  edgeType: Relationship["type"];
  evidenceSourceId: string;
  weight: number;
  validFrom: string;
  validTo?: string;
}
export interface BlastRadius {
  triggerId: string;
  affected: Array<{
    entityId: string;
    workItemKey: string | null;
    depth: number;
    score: number;
    path: CausalStep[];
    /** L3: the exact sections that moved under this entity, if any. */
    sections: SectionChangeRef[];
  }>;
  totalScore: number;
  activeCount: number;
  byEdgeType: Record<string, number>;
  truncated: boolean;
  maxDepth: number;
}
export function edgeWeight(type: Relationship["type"]): number {
  return (POLICY_V1.blastEdgeWeights as Record<string, number>)[type] ?? 0.35;
}
function causalNext(edge: Relationship, currentId: string, depth: number): string | null {
  if (depth === 0 && currentId.startsWith("doc:")) {
    return edge.fromId === currentId && edge.type === "documentsWorkItem" ? edge.toId : null;
  }
  if (edge.toId === currentId && edge.type === "dependsOn") return edge.fromId;
  if (edge.fromId === currentId && edge.type === "blocks") return edge.toId;
  if (depth > 0 && edge.fromId === currentId && edge.type === "documentsWorkItem") return edge.toId;
  return null;
}
/** Bounded DFS multi-hop (default 5) with strict visitedPath cycle guard. Closed edges never traversed. */
export function blastRadius(edges: Relationship[], startId: string, opts: { maxDepth?: number; maxNodes?: number; statuses?: ReadonlyMap<string, SourceRecord>; sectionChanges?: ReadonlyMap<string, SectionChangeRef[]> } = {}): BlastRadius {
  const maxDepth = Math.min(opts.maxDepth ?? POLICY_V1.maxBlastDepth, POLICY_V1.maxBlastDepth);
  const maxNodes = opts.maxNodes ?? POLICY_V1.maxGraphNodes;
  const decay = POLICY_V1.blastDecayPerHop;
  const sectionsFor = (entityId: string): SectionChangeRef[] => {
    const direct = opts.sectionChanges?.get(entityId);
    if (direct !== undefined && direct.length > 0) return [...direct];
    // A work item reached without a document hop still gets the section that
    // moved, when the caller keyed it by the bare issue key.
    const bare = entityId.startsWith("work:") ? opts.sectionChanges?.get(entityId.slice(5)) : undefined;
    return bare === undefined ? [] : [...bare];
  };
  const open = edges.filter(e => e.validTo === undefined).sort((a,b)=>(a.id<b.id?-1:1));
  const best = new Map<string, BlastRadius["affected"][number]>();
  const byEdgeType: Record<string, number> = {};
  let truncated = false;
  const walk = (currentId: string, depth: number, path: CausalStep[], visitedPath: ReadonlySet<string>, score: number) => {
    if (depth >= maxDepth) { if (open.some(e=>causalNext(e,currentId,depth)!==null)) truncated = true; return; }
    for (const edge of open) {
      const nextId = causalNext(edge, currentId, depth);
      if (!nextId || visitedPath.has(nextId)) continue;
      if (best.size >= maxNodes && !best.has(nextId)) { truncated = true; continue; }
      const w = edgeWeight(edge.type);
      const stepScore = score * w * Math.pow(decay, depth);
      const step: CausalStep = { fromId: edge.fromId, toId: edge.toId, edgeType: edge.type, evidenceSourceId: edge.evidenceSourceId, weight: w, validFrom: edge.validFrom, ...(edge.validTo?{validTo:edge.validTo}:{}) };
      const newPath = [...path, step];
      const prev = best.get(nextId);
      if (!prev || stepScore > prev.score) {
        best.set(nextId, { entityId: nextId, workItemKey: nextId.startsWith("work:") ? nextId.slice(5) : null, depth: depth+1, score: Math.round(stepScore*10000)/10000, path: newPath, sections: sectionsFor(nextId) });
      }
      byEdgeType[edge.type] = (byEdgeType[edge.type] ?? 0) + 1;
      walk(nextId, depth+1, newPath, new Set([...visitedPath, nextId]), stepScore);
    }
  };
  walk(startId, 0, [], new Set([startId]), 1);
  const affected = [...best.values()].sort((a,b)=> b.score-a.score || (a.entityId<b.entityId?-1:1));
  const activeCount = affected.filter(a => {
    if (!a.workItemKey) return true;
    const rec = opts.statuses?.get(`jira:${a.workItemKey}`) ?? opts.statuses?.get(a.workItemKey);
    return !rec || rec.statusCategory !== "done";
  }).length;
  return { triggerId: startId, affected, totalScore: Math.round(affected.reduce((s,a)=>s+a.score,0)*10000)/10000, activeCount, byEdgeType, truncated, maxDepth };
}
export function temporalDrift(issue: SourceRecord, documents: SourceRecord[], detectedAt: string) {
  // Thin re-export shape for Rovo: delegate to rules implementation via dynamic import avoided - duplicate minimal check kept in rules; this helper computes delta facts only.
  const startedAt = issue.startedAt ?? null;
  return documents.filter(d=>d.kind==="confluencePage" && !d.deleted && d.bodyState==="present" && d.hasContent!==false && startedAt!==null && Date.parse(d.sourceUpdatedAt) > Date.parse(startedAt)).map(d=>({ workItemId: issue.id, documentId: d.id, startedAt: startedAt as string, documentUpdatedAt: d.sourceUpdatedAt, deltaMs: Date.parse(d.sourceUpdatedAt)-Date.parse(startedAt as string), detectedAt, evidenceIds: [issue.id, d.id] }));
}

