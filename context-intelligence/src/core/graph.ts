/**
 * Context graph (step 2.3).
 *
 * The graph is a derived index over stored source records, never the source of
 * truth. Nodes are work items and documents only. Edges are ID-based: no fuzzy
 * matching, no text guessing.
 *
 * Validity windows: a missing edge is closed with `validTo`, never deleted.
 */

import type { IssueLinkRef } from "./ingest";
import type { ContextEntity, Relationship, RelationshipType, SourceRecord } from "./types";
import { POLICY_V1 } from "./policy";

export function workEntityId(issueKey: string): string {
  return `work:${issueKey.toUpperCase()}`;
}

export function docEntityId(pageId: string): string {
  return `doc:${pageId}`;
}

/** `#` is the only separator allowed by the Forge key pattern. */
export function edgeId(fromId: string, type: RelationshipType, toId: string): string {
  return `${fromId}#${type}#${toId}`;
}

/** Prefix for every edge that leaves `entityId`. */
export function edgePrefix(entityId: string): string {
  return `${entityId}#`;
}

export interface GraphBuild {
  entities: ContextEntity[];
  edges: Relationship[];
}

export interface GraphInput {
  issue: SourceRecord;
  pages: SourceRecord[];
  links: IssueLinkRef[];
  observedAt: string;
}

function issueKeyOf(record: SourceRecord): string {
  return record.sourceId.toUpperCase();
}

const normLabel = (s: string | null | undefined): string =>
  (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** L1-D exact literal tables (normalised inward/outward strings). No substring heuristics. */
const BLOCKS_LITERALS = new Set(["blocks", "is blocking"]);
const BLOCKED_BY_LITERALS = new Set(["is blocked by", "blocked by"]);
const DEPENDS_ON_LITERALS = new Set(["depends on", "depends"]);
const DEPENDENCY_OF_LITERALS = new Set(["is depended on by", "depended on by"]);
const RELATES_LITERALS = new Set(["relates to", "relates"]);
const CLONES_LITERALS = new Set(["clones", "is cloned by", "cloned by", "clone"]);

/**
 * L1-D: map by EXACT inward/outward literals only. Direction comes from
 * which literal matched, never from a substring or an assumed direction.
 * Unknown literal -> linksTo (safe, directionless). Legacy refs without
 * labels: exact well-known names only. Never invents blocks/dependsOn.
 */
export function edgeFromIssueLink(
  link: IssueLinkRef,
  fromKey: string,
): { type: RelationshipType; toId: string } | null {
  const toId = workEntityId(link.key);
  const inward = normLabel(link.inwardLabel);
  const outward = normLabel(link.outwardLabel);
  if (inward || outward) {
    // Jira: this issue reads its OWN side's label. outwardIssue present =>
    // outward label describes this -> target ("blocks" = this blocks target).
    // inwardIssue present => inward label describes target -> this
    // ("is blocked by" = target blocks this, so this dependsOn target).
    const isOutward = link.direction === "outward";
    const isInward = link.direction === "inward";
    if (BLOCKS_LITERALS.has(outward) && isOutward) return { type: "blocks", toId };
    if (BLOCKED_BY_LITERALS.has(inward) && isInward) return { type: "dependsOn", toId };
    if (DEPENDS_ON_LITERALS.has(outward) && isOutward) return { type: "dependsOn", toId };
    if (DEPENDENCY_OF_LITERALS.has(inward) && isInward) return { type: "blocks", toId };
    if (RELATES_LITERALS.has(inward) || RELATES_LITERALS.has(outward)) return { type: "linksTo", toId };
    if (CLONES_LITERALS.has(inward) || CLONES_LITERALS.has(outward)) return { type: "linksTo", toId };
    // Side label absent or unknown literal: fall through to the legacy
    // exact-name mapping below instead of discarding a known name.
    const sideLabel = isOutward ? outward : isInward ? inward : "";
    if (sideLabel) return { type: "linksTo", toId };
  }
  const name = normLabel(link.type);
  if (name === "blocks") return link.direction === "outward" ? { type: "blocks", toId } : { type: "dependsOn", toId };
  if (name === "depends on") return link.direction === "outward" ? { type: "dependsOn", toId } : { type: "blocks", toId };
  return { type: "linksTo", toId };
}

export function buildGraph(input: GraphInput, cloudId: string): GraphBuild {
  const issueKey = issueKeyOf(input.issue);
  const workId = workEntityId(issueKey);

  const entities: ContextEntity[] = [
    {
      id: workId,
      cloudId,
      type: "workItem",
      sourceRef: input.issue.id,
      title: input.issue.title,
      ownerAccountId: input.issue.assigneeAccountId,
      statusCategory: input.issue.statusCategory,
    },
  ];

  const edges: Relationship[] = [];
  const seen = new Set<string>();

  for (const page of input.pages) {
    if (seen.has(page.id)) {
      continue;
    }
    seen.add(page.id);
    const docId = docEntityId(page.sourceId);
    entities.push({
      id: docId,
      cloudId,
      type: "document",
      sourceRef: page.id,
      title: page.title,
      ownerAccountId: null,
      statusCategory: null,
    });
    edges.push({
      id: edgeId(docId, "documentsWorkItem", workId),
      cloudId,
      fromId: docId,
      toId: workId,
      type: "documentsWorkItem",
      evidenceSourceId: page.id,
      validFrom: input.observedAt,
      firstSeenAt: input.observedAt,
      lastSeenAt: input.observedAt,
    });
  }

  for (const link of input.links) {
    const mapped = edgeFromIssueLink(link, issueKey);
    if (mapped === null) {
      continue;
    }
    edges.push({
      id: edgeId(workId, mapped.type, mapped.toId),
      cloudId,
      fromId: workId,
      toId: mapped.toId,
      type: mapped.type,
      evidenceSourceId: input.issue.id,
      validFrom: input.observedAt,
      firstSeenAt: input.observedAt,
      lastSeenAt: input.observedAt,
    });
  }

  const unique = new Map<string, Relationship>();
  for (const edge of edges) {
    if (!unique.has(edge.id)) {
      unique.set(edge.id, edge);
    }
  }

  return { entities, edges: [...unique.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

/**
 * Apply one observation of an edge to the stored version.
 * - Existing and still valid: refresh `lastSeenAt`, keep `validFrom`.
 * - Existing but closed: open a new window (new `validFrom`), history kept.
 * - New: insert.
 */
export function applyEdgeObservation(
  existing: Relationship | null,
  incoming: Relationship,
): Relationship {
  if (existing === null) {
    return incoming;
  }
  // A closure is authoritative: keep the window end and stop there.
  if (incoming.validTo !== undefined) {
    return { ...existing, validTo: incoming.validTo, lastSeenAt: incoming.lastSeenAt };
  }
  if (existing.validTo === undefined) {
    return { ...existing, lastSeenAt: incoming.lastSeenAt };
  }
  return { ...incoming, firstSeenAt: incoming.lastSeenAt };
}

/** Close edges that were not observed. Never delete. */
export function closeUnobservedEdges(
  existing: Relationship[],
  observedIds: Set<string>,
  at: string,
): Relationship[] {
  return existing
    .filter((edge) => edge.validTo === undefined && !observedIds.has(edge.id))
    .map((edge) => ({ ...edge, validTo: at }));
}

export interface WalkStep {
  entityId: string;
  depth: number;
  path: Array<{ fromId: string; toId: string; edgeType: RelationshipType; evidenceSourceId: string }>;
}

export interface WalkResult {
  steps: WalkStep[];
  truncated: boolean;
}

/**
 * Breadth-first walk over valid edges, bounded in depth and node count.
 * Deterministic: neighbours are visited in edge-id order.
 */
export function walkRelated(
  edges: Relationship[],
  startId: string,
  options: { maxDepth?: number; maxNodes?: number } = {},
): WalkResult {
  const maxDepth = options.maxDepth ?? POLICY_V1.maxPropagationDepth;
  const maxNodes = options.maxNodes ?? POLICY_V1.maxGraphNodes;

  const valid = edges
    .filter((edge) => edge.validTo === undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  const visited = new Set<string>([startId]);
  const queue: WalkStep[] = [{ entityId: startId, depth: 0, path: [] }];
  const steps: WalkStep[] = [];
  let truncated = false;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) {
      continue;
    }
    for (const edge of valid) {
      if (edge.fromId !== current.entityId) {
        continue;
      }
      if (visited.has(edge.toId)) {
        continue;
      }
      if (visited.size >= maxNodes) {
        truncated = true;
        break;
      }
      visited.add(edge.toId);
      const step: WalkStep = {
        entityId: edge.toId,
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
