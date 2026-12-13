/**
 * Rovo agent / MCP tool boundary (L3).
 *
 * Three hard rules, enforced here and not only in the manifest:
 * 1. Read-only. Every tool returns data. Nothing calls a write endpoint.
 * 2. `asUser` for every invocation. The caller injects a check that performs a
 *    real user-identity read; when it fails (revoked permission, no user), the
 *    tool does not run and no stored row is returned.
 * 3. One installation. A call whose `cloudId` is not the bound installation is
 *    refused before any handler runs.
 */

import {
  analyzeBlastRadius,
  detectTemporalDrift,
  explainSectionDiff,
  extractRequirementsTool,
  getIssueContextBrief,
  type SectionDiffRequest,
} from "./actions";
import type { BriefInput, BriefSectionInput } from "../intelligence/adapter";
import type { Relationship, ContextGap, SourceRecord } from "../core/types";
import type { SectionChangeRef, SectionDocument } from "../core/adfDiff";
import type { CodeIndex } from "../core/codeContext";
import { buildImplementationSyncProposal } from "../core/impact";

/** Tool names as they appear to Rovo and to an MCP client. */
export const ROVO_MCP_TOOLS = [
  "get-issue-context-brief",
  "analyze-blast-radius",
  "detect-temporal-drift",
  "explain-section-diff",
  "get-agent-handoff-package",
  "propose-implementation-sync",
  "list-comment-decisions",
] as const;
export type RovoMcpTool = (typeof ROVO_MCP_TOOLS)[number];

export interface RovoInvocationContext {
  /** Installation id from the function context. */
  cloudId?: string;
  /** Set only when the platform ran the call as a user. */
  accountId?: string;
}

export type RovoFailureReason =
  | "UNKNOWN_TOOL"
  | "NO_INSTALL_CONTEXT"
  | "TENANT_MISMATCH"
  | "AS_USER_REQUIRED"
  | "INVALID_INPUT"
  | "TOOL_FAILED";

export interface RovoInvocation {
  tool: RovoMcpTool;
  readOnly: true;
  asUser: true;
  cloudId: string;
  result: unknown;
}

export type RovoInvocationOutcome =
  | { ok: true; invocation: RovoInvocation }
  | { ok: false; tool: string | null; reason: RovoFailureReason };

export interface RovoToolkitDeps {
  /**
   * Performs a real user-identity read for this invocation. Returns false when
   * the platform did not run as a user, or the permission was revoked.
   */
  asUserCheck: (context: RovoInvocationContext) => Promise<boolean>;
  /** The installation this app is bound to. */
  allowedCloudId: string;
}

export interface RovoToolkit {
  readonly tools: readonly RovoMcpTool[];
  invoke(
    tool: string,
    payload: unknown,
    context: RovoInvocationContext,
  ): Promise<RovoInvocationOutcome>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asStringSet(value: unknown): ReadonlySet<string> {
  if (!Array.isArray(value)) {
    return new Set<string>();
  }
  return new Set(value.filter((item): item is string => typeof item === "string"));
}

function asSections(value: unknown): SectionChangeRef[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const refs: SectionChangeRef[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.sectionId !== "string" || typeof item.changeKind !== "string") {
      continue;
    }
    const headingPath = Array.isArray(item.headingPath)
      ? item.headingPath.filter((part): part is string => typeof part === "string")
      : [];
    refs.push({
      sectionId: item.sectionId,
      headingPath,
      changeKind: item.changeKind as SectionChangeRef["changeKind"],
    });
  }
  return refs;
}

/** Section changes as the brief expects them: ids plus the block evidence. */
function asBriefSections(value: unknown): BriefSectionInput[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const sections: BriefSectionInput[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.sectionId !== "string" || typeof item.changeKind !== "string") {
      continue;
    }
    const headingPath = Array.isArray(item.headingPath)
      ? item.headingPath.filter((part): part is string => typeof part === "string")
      : [];
    const evidence: Array<{ sourceId: string; blockHash: string }> = [];
    if (Array.isArray(item.evidence)) {
      for (const entry of item.evidence) {
        if (!isRecord(entry)) continue;
        if (typeof entry.sourceId !== "string" || typeof entry.blockHash !== "string") continue;
        evidence.push({ sourceId: entry.sourceId, blockHash: entry.blockHash });
      }
    }
    sections.push({
      sectionId: item.sectionId,
      headingPath,
      changeKind: item.changeKind as BriefSectionInput["changeKind"],
      evidence,
    });
  }
  return sections;
}

interface CodeMatchBrief { path: string; score: number; matchedTerms: string[]; symbols: string[] }

function runTool(tool: RovoMcpTool, payload: unknown): unknown {
  if (!isRecord(payload)) {
    throw new Error("payload must be an object");
  }
  switch (tool) {
    case "get-issue-context-brief": {
      const input: BriefInput = {
        gaps: Array.isArray(payload.gaps) ? (payload.gaps as ContextGap[]) : [],
        verifiedEvidenceIds: asStringSet(payload.verifiedEvidenceIds),
        profile: isRecord(payload.profile) ? (payload.profile as unknown as BriefInput["profile"]) : null,
        blast: null,
      };
      const sections = asBriefSections(payload.sections);
      const codeMatches = Array.isArray(payload.codeMatches)
        ? (payload.codeMatches as BriefInput["codeMatches"])
        : undefined;
      const contradictions = Array.isArray(payload.contradictions)
        ? (payload.contradictions as BriefInput["contradictions"])
        : undefined;
      const discoveredSources = Array.isArray(payload.discoveredSources)
        ? (payload.discoveredSources as BriefInput["discoveredSources"])
        : undefined;
      const crossDocContradictions = Array.isArray(payload.crossDocContradictions)
        ? (payload.crossDocContradictions as BriefInput["crossDocContradictions"])
        : undefined;
      return getIssueContextBrief({
        ...input,
        ...(sections === undefined ? {} : { sections }),
        ...(codeMatches === undefined ? {} : { codeMatches }),
        ...(contradictions === undefined ? {} : { contradictions }),
        ...(discoveredSources === undefined ? {} : { discoveredSources }),
        ...(crossDocContradictions === undefined ? {} : { crossDocContradictions }),
      });
    }
    case "analyze-blast-radius": {
      if (!Array.isArray(payload.edges) || typeof payload.startId !== "string") {
        throw new Error("edges and startId are required");
      }
      const sectionChanges = new Map<string, SectionChangeRef[]>();
      if (Array.isArray(payload.sectionChanges)) {
        for (const entry of payload.sectionChanges) {
          if (!isRecord(entry) || typeof entry.entityId !== "string") continue;
          const refs = asSections(entry.sections);
          if (refs !== undefined) sectionChanges.set(entry.entityId, refs);
        }
      }
      return analyzeBlastRadius({
        edges: payload.edges as Relationship[],
        startId: payload.startId,
        maxDepth: typeof payload.maxDepth === "number" ? payload.maxDepth : undefined,
        ...(sectionChanges.size === 0 ? {} : { sectionChanges }),
      });
    }
    case "detect-temporal-drift": {
      if (!isRecord(payload.issue) || !Array.isArray(payload.documents)) {
        throw new Error("issue and documents are required");
      }
      if (typeof payload.detectedAt !== "string") {
        throw new Error("detectedAt is required");
      }
      return detectTemporalDrift({
        issue: payload.issue as unknown as SourceRecord,
        documents: payload.documents as SourceRecord[],
        detectedAt: payload.detectedAt,
      });
    }
    case "explain-section-diff": {
      if (typeof payload.sourceId !== "string") {
        throw new Error("sourceId is required");
      }
      const request: SectionDiffRequest = {
        sourceId: payload.sourceId,
        before: payload.before,
        after: payload.after,
        ...(payload.format === "adf" || payload.format === "xhtml" || payload.format === "sections"
          ? { format: payload.format }
          : {}),
        ...(isRecord(payload.issue) ? { issue: payload.issue as unknown as SourceRecord } : {}),
        ...(typeof payload.detectedAt === "string" ? { detectedAt: payload.detectedAt } : {}),
      };
      // The gap is built from the very block hashes the diff reported, so it
      // cannot cite a block that is not in this diff.
      return explainSectionDiff(request);
    }
    case "get-agent-handoff-package": {
      if (typeof payload.issueKey !== "string") {
        throw new Error("issueKey is required");
      }
      const issueKey = payload.issueKey;
      const summary = typeof payload.summary === "string" ? payload.summary : "";
      const requirements = Array.isArray(payload.requirements) ? payload.requirements : [];
      const contradictions = Array.isArray(payload.contradictions) ? payload.contradictions : [];
      const discoveredSources = Array.isArray(payload.discoveredSources) ? payload.discoveredSources : [];
      const crossDocContradictions = Array.isArray(payload.crossDocContradictions) ? payload.crossDocContradictions : [];
      const codeMatches = Array.isArray(payload.codeMatches) ? payload.codeMatches : undefined;
      const profile = payload.profile;
      return {
        issueKey,
        summary,
        requirements: requirements.map((r: BriefSectionInput) => {
          const e = Array.isArray(r.evidence) ? r.evidence : [];
          const first = e[0] as { sourceId: string } | undefined;
          return {
            sectionId: r.sectionId,
            headingPath: r.headingPath,
            changeKind: r.changeKind,
            evidenceIds: e.map((item: { sourceId: string; blockHash: string }) => `${item.sourceId}#${item.blockHash}`),
            sourceId: first?.sourceId ?? "",
          };
        }),
        contradictions: contradictions.map((c: { id: string; subject: string; sourceA?: {sourceId:string; blockHash:string}; sourceB?: {sourceId:string; blockHash:string} }) => {
          const sourceA = c.sourceA ?? { sourceId: "", blockHash: "" };
          const sourceB = c.sourceB ?? { sourceId: "", blockHash: "" };
          return {
            id: c.id,
            subject: c.subject,
            sourceA: `${sourceA.sourceId}#${sourceA.blockHash}`,
            sourceB: `${sourceB.sourceId}#${sourceB.blockHash}`,
          };
        }),
        discoveredSources: discoveredSources.map((d: { sourceId?: string; title?: string; score?: number; matchedTerms?: string[]; evidenceIds?: string[]; url?: string }) => ({
          sourceId: typeof d.sourceId === "string" ? d.sourceId : "",
          title: typeof d.title === "string" ? d.title : "",
          score: typeof d.score === "number" ? d.score : 0,
          matchedTerms: Array.isArray(d.matchedTerms) ? d.matchedTerms : [],
          evidenceIds: Array.isArray(d.evidenceIds) ? d.evidenceIds : [],
          url: typeof d.url === "string" ? d.url : "",
        })),
        crossDocContradictions: crossDocContradictions.map((c: { id: string; subject: string; sourceA?: {sourceId:string; blockHash:string}; sourceB?: {sourceId:string; blockHash:string} }) => {
          const sourceA = c.sourceA ?? { sourceId: "", blockHash: "" };
          const sourceB = c.sourceB ?? { sourceId: "", blockHash: "" };
          return {
            id: c.id,
            subject: c.subject,
            sourceA: `${sourceA.sourceId}#${sourceA.blockHash}`,
            sourceB: `${sourceB.sourceId}#${sourceB.blockHash}`,
          };
        }),
        codeMatches: codeMatches ? (codeMatches as CodeMatchBrief[]).map((m) => ({
          path: m.path, score: m.score, matchedTerms: m.matchedTerms, symbols: m.symbols,
        })) : undefined,
        profile: profile ? (() => { const p = profile as unknown as { activeRole?: unknown; familiarity?: unknown }; return { activeRole: typeof p.activeRole === "string" ? p.activeRole : "", familiarity: typeof p.familiarity === "string" ? p.familiarity : "" }; })() : undefined,
      };
    }
    case "propose-implementation-sync": {
      if (typeof payload.issueKey !== "string" || typeof payload.implementationSummary !== "string") {
        throw new Error("issueKey and implementationSummary are required");
      }
      const summary = payload.implementationSummary.trim();
      if (summary.length === 0) {
        throw new Error("implementationSummary cannot be empty");
      }
      const changedFiles = Array.isArray(payload.changedFiles)
        ? payload.changedFiles.filter((f): f is string => typeof f === "string")
        : typeof payload.changedFiles === "string"
          ? payload.changedFiles
              .split(/[\r\n,]+/)
              .map((s) => s.trim())
              .filter((s) => s.length > 0)
          : [];
      const linkedDocuments = Array.isArray(payload.linkedDocuments)
        ? (payload.linkedDocuments as Array<{ sourceId: string; document: SectionDocument }>)
        : [];
      const verifiedEvidenceIds = Array.isArray(payload.verifiedEvidenceIds)
        ? payload.verifiedEvidenceIds.filter((id): id is string => typeof id === "string")
        : [];
      const codeIndex = isRecord(payload.codeIndex) ? (payload.codeIndex as unknown as CodeIndex) : null;
      const createdAt =
        typeof payload.createdAt === "string" && payload.createdAt.length > 0
          ? payload.createdAt
          : "1970-01-01T00:00:00.000Z";
      return buildImplementationSyncProposal({
        issueKey: payload.issueKey,
        changedFiles,
        implementationSummary: summary,
        codeIndex,
        linkedDocuments,
        verifiedEvidenceIds,
        createdAt,
      });
    }
    case "list-comment-decisions": {
      if (typeof payload.issueKey !== "string") {
        throw new Error("issueKey is required");
      }
      const commentsRead = typeof payload.commentsRead === "number" ? payload.commentsRead : 0;
      const decisions = Array.isArray(payload.decisions) ? payload.decisions : [];
      return {
        issueKey: payload.issueKey,
        commentsRead,
        ...(payload.commentsUnavailable === true ? { commentsUnavailable: true } : {}),
        decisions,
      };
    }
    default:
      throw new Error(`unknown tool ${tool}`);
  }
}

export function createRovoToolkit(deps: RovoToolkitDeps): RovoToolkit {
  return {
    tools: ROVO_MCP_TOOLS,
    async invoke(tool, payload, context) {
      if (!(ROVO_MCP_TOOLS as readonly string[]).includes(tool)) {
        return { ok: false, tool, reason: "UNKNOWN_TOOL" };
      }
      if (typeof context.cloudId !== "string" || context.cloudId.length === 0) {
        return { ok: false, tool, reason: "NO_INSTALL_CONTEXT" };
      }
      if (context.cloudId.toLowerCase() !== deps.allowedCloudId.toLowerCase()) {
        return { ok: false, tool, reason: "TENANT_MISMATCH" };
      }
      let isUser = false;
      try {
        isUser = await deps.asUserCheck(context);
      } catch {
        isUser = false;
      }
      if (!isUser) {
        return { ok: false, tool, reason: "AS_USER_REQUIRED" };
      }
      try {
        const result = runTool(tool as RovoMcpTool, payload);
        return {
          ok: true,
          invocation: {
            tool: tool as RovoMcpTool,
            readOnly: true,
            asUser: true,
            cloudId: context.cloudId,
            result,
          },
        };
      } catch {
        // A tool never throws to the platform. The caller gets a coded failure
        // and no partial data.
        return { ok: false, tool, reason: "INVALID_INPUT" };
      }
    },
  };
}

export const ROVO_TOOL_DESCRIPTIONS: Record<RovoMcpTool, string> = {
  "get-issue-context-brief": "Read-only context brief for one issue, with evidence ids.",
  "analyze-blast-radius": "Read-only multi-hop impact of a changed page or issue.",
  "detect-temporal-drift": "Read-only check for work started before a linked page changed.",
  "explain-section-diff": "Read-only structural diff of two versions of one page, by section.",
  "get-agent-handoff-package": "Hydrated issue handoff: summary, requirements, contradictions and code matches for external agents.",
  "propose-implementation-sync": "Validates changed files against Graphify and prepares human-approved Jira/Confluence sync proposals.",
  "list-comment-decisions": "Read-only normative decisions rescued from accessible Jira comments against linked Confluence pages.",
};

export { extractRequirementsTool };
