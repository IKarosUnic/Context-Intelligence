/**
 * L2 read-only tool contracts for the next Rovo/MCP block (no manifest change).
 * Handlers are pure over caller-supplied verified data; they invent no id.
 */
import { blastRadius } from "../core/propagation";
import type { Relationship } from "../core/types";
import { temporalDrift } from "../core/propagation";
import { temporalDriftFindings } from "../core/rules";
import { DeterministicBriefSynthesizer } from "../intelligence/adapter";
import type { BriefInput } from "../intelligence/adapter";
import type { ContextGap, SourceRecord } from "../core/types";

export const ROVO_TOOL_NAMES = ["getIssueContextBrief", "analyzeBlastRadius", "detectTemporalDrift", "simulateWhatIfImpact", "getBlastRadius", "explainContextGaps"] as const;
export type RovoToolName = (typeof ROVO_TOOL_NAMES)[number];

export function getIssueContextBrief(input: BriefInput) {
  return DeterministicBriefSynthesizer.synthesize(input);
}
export function analyzeBlastRadius(input: { edges: Relationship[]; startId: string; maxDepth?: number }) {
  return blastRadius(input.edges, input.startId, { maxDepth: input.maxDepth });
}
export const getBlastRadius = analyzeBlastRadius;
export function detectTemporalDrift(input: { issue: SourceRecord; documents: SourceRecord[]; detectedAt: string }) {
  const facts = temporalDrift(input.issue, input.documents, input.detectedAt);
  const gaps = temporalDriftFindings(input.issue, input.documents, input.detectedAt);
  return { facts, gaps };
}
export function explainContextGaps(gaps: ContextGap[], verified: ReadonlySet<string>) {
  return gaps.filter((g) => g.evidenceIds.every((id) => verified.has(id))).map((g) => ({ id: g.id, ruleId: g.ruleId, explanation: g.explanation, evidenceIds: [...g.evidenceIds] }));
}
/** What-if is a pure simulation over a copied edge list; stored data is never mutated. */
export function simulateWhatIfImpact(input: { edges: Relationship[]; startId: string; removeEdgeIds?: string[]; addEdges?: Relationship[]; maxDepth?: number }) {
  const removed = new Set(input.removeEdgeIds ?? []);
  const edges = [...input.edges.filter((e) => !removed.has(e.id)), ...(input.addEdges ?? [])];
  return blastRadius(edges, input.startId, { maxDepth: input.maxDepth });
}
export interface RovoActionDeps { brief: (input: BriefInput) => ReturnType<typeof getIssueContextBrief>; }
export const rovoHandlers = { getIssueContextBrief, analyzeBlastRadius, getBlastRadius, detectTemporalDrift, simulateWhatIfImpact, explainContextGaps } as const;
