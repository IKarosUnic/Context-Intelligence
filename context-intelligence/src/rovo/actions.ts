/**
 * L2/L3 read-only tool contracts for Rovo and MCP.
 *
 * Handlers are pure over caller-supplied verified data; they invent no id.
 * Nothing here writes to Jira, Confluence or storage.
 */
import { blastRadius, temporalDrift } from "../core/propagation";
import type { Relationship } from "../core/types";
import { temporalDriftFindings, requirementChangeGap } from "../core/rules";
import { DeterministicBriefSynthesizer } from "../intelligence/adapter";
import type { BriefInput, StructuredExtraction } from "../intelligence/adapter";
import type { ContextGap, SourceRecord } from "../core/types";
import {
  diffSectionDocuments,
  explainSectionDiff as explainDiff,
  sectionsFromAdf,
  sectionsFromXhtml,
  verifiedBlockKeys,
  type SectionDiff,
  type SectionDocument,
} from "../core/adfDiff";
import { extractRequirements } from "../intelligence/adapter";

export const ROVO_TOOL_NAMES = [
  "getIssueContextBrief",
  "analyzeBlastRadius",
  "detectTemporalDrift",
  "simulateWhatIfImpact",
  "getBlastRadius",
  "explainContextGaps",
  "explainSectionDiff",
  "extractRequirements",
] as const;
export type RovoToolName = (typeof ROVO_TOOL_NAMES)[number];

export function getIssueContextBrief(input: BriefInput) {
  return DeterministicBriefSynthesizer.synthesize(input);
}
export function analyzeBlastRadius(input: {
  edges: Relationship[];
  startId: string;
  maxDepth?: number;
  sectionChanges?: ReadonlyMap<string, import("../core/adfDiff").SectionChangeRef[]>;
}) {
  return blastRadius(input.edges, input.startId, {
    maxDepth: input.maxDepth,
    ...(input.sectionChanges === undefined ? {} : { sectionChanges: input.sectionChanges }),
  });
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

export interface SectionDiffRequest {
  sourceId: string;
  /** ADF, XHTML strings, or an already-built section document. */
  before: unknown;
  after: unknown;
  format?: "adf" | "xhtml" | "sections";
  /** Optional: produce a requirement-change gap for this issue. */
  issue?: SourceRecord;
  detectedAt?: string;
}

export interface SectionDiffResult {
  sourceId: string;
  diff: SectionDiff;
  explanation: string;
  gaps: ContextGap[];
}

function isSectionDocument(value: unknown): value is SectionDocument {
  if (value === null || typeof value !== "object") {
    return false;
  }
  return Array.isArray((value as { sections?: unknown }).sections);
}

function toSections(value: unknown, format: SectionDiffRequest["format"]): SectionDocument {
  if (isSectionDocument(value)) {
    return value;
  }
  if (format === "xhtml" && typeof value === "string") {
    return sectionsFromXhtml(value);
  }
  return sectionsFromAdf(value);
}

/**
 * Structural diff of two versions of one page, with the exact blocks that moved.
 * A requirement gap is produced only when the caller supplies the issue and a
 * detection time; the gap cites real block hashes.
 */
export function explainSectionDiff(input: SectionDiffRequest): SectionDiffResult {
  const before = toSections(input.before, input.format);
  const after = toSections(input.after, input.format);
  const diff = diffSectionDocuments(before, after, input.sourceId);
  const gaps: ContextGap[] = [];
  if (input.issue !== undefined && input.detectedAt !== undefined) {
    for (const change of diff.changes) {
      const gap = requirementChangeGap(input.issue, change, input.detectedAt);
      if (gap !== null) {
        gaps.push(gap);
      }
    }
  }
  return {
    sourceId: input.sourceId,
    diff,
    explanation: explainDiff(diff),
    gaps,
  };
}

export interface ExtractionRequest {
  sourceId: string;
  document: SectionDocument;
}

/** Structured extraction over a verified section tree. */
export function extractRequirementsTool(input: ExtractionRequest): StructuredExtraction {
  return extractRequirements({
    sourceId: input.sourceId,
    document: input.document,
    verifiedBlocks: verifiedBlockKeys(input.sourceId, input.document),
  });
}

export interface RovoActionDeps { brief: (input: BriefInput) => ReturnType<typeof getIssueContextBrief>; }
export const rovoHandlers = { getIssueContextBrief, analyzeBlastRadius, getBlastRadius, detectTemporalDrift, simulateWhatIfImpact, explainContextGaps, explainSectionDiff } as const;
