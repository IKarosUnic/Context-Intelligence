/**
 * P3+: Pure Pre-Flight Gate, What-If Graph Simulator, and Post-Code Sync Proposal.
 *
 * Zero imports from `adapters`, `rovo`, `intelligence`, or `@forge/*`.
 * Every output is deterministic and grounded exclusively in verified inputs.
 */

import { normaliseModulePath, type CodeIndex } from "./codeContext";
import type { SectionDocument } from "./adfDiff";
import type { NormativeContradiction } from "./contradictions";
import { sha256Hex } from "./sha256";
import type { Assessment } from "./types";

export type PreFlightStatus = "clear_to_code" | "hold_conflicts" | "hold_unreviewed_drift";

export interface PreFlightInput {
  assessment: {
    state: Assessment["state"];
    detection: Assessment["detection"];
    coverageReasons?: readonly string[];
  } | null;
  gaps: readonly { gapType: string; ruleId: string; resolvedAt?: string; supersededById?: string }[];
  contradictions: readonly Pick<NormativeContradiction, "id" | "subject">[];
  temporalDriftCount: number;
  hiddenGapCount: number;
  suppressedEvidenceCount: number;
}

export interface PreFlightResult {
  status: PreFlightStatus;
  label: string;
  headline: string;
  reasons: string[];
  conflictCount: number;
  driftCount: number;
  blockingGapCount: number;
  suppressedCount: number;
}

/**
 * Compute Pre-Flight gate before a developer invests effort on an issue.
 * - `hold_conflicts`: active normative contradictions or contradiction gaps.
 * - `hold_unreviewed_drift`: unreviewed temporal drift, requirement changes,
 *   blocking/hidden gaps, or incomplete/non-ready assessment.
 * - `clear_to_code`: assessment is `ready` with zero conflicts, drift, or gaps.
 */
export function evaluatePreFlight(input: PreFlightInput): PreFlightResult {
  const openGaps = input.gaps.filter(
    (g) => g.resolvedAt === undefined && g.supersededById === undefined,
  );
  const contradictionGaps = openGaps.filter(
    (g) => g.ruleId === "contradiction" || g.gapType === "contradiction",
  );
  const conflictCount = input.contradictions.length + contradictionGaps.length;

  const driftGaps = openGaps.filter(
    (g) => g.ruleId === "temporalDrift" || g.gapType === "temporalDrift",
  );
  const driftCount = Math.max(input.temporalDriftCount, driftGaps.length);

  const requirementGaps = openGaps.filter(
    (g) => g.ruleId === "requirementChange" || g.gapType === "outdatedDocument",
  );
  const blockingGaps = openGaps.filter(
    (g) =>
      g.ruleId === "brokenLink" ||
      g.ruleId === "closedDependency" ||
      g.ruleId === "missingLink" ||
      g.ruleId === "emptyDescription" ||
      g.gapType === "brokenLink" ||
      g.gapType === "closedDependency" ||
      g.gapType === "missingLink",
  );
  const blockingGapCount = requirementGaps.length + blockingGaps.length;
  const suppressedCount = Math.max(input.hiddenGapCount, input.suppressedEvidenceCount);

  const reasons: string[] = [];

  if (conflictCount > 0) {
    reasons.push(
      `${conflictCount} active normative contradiction(s) across verified sources.`,
    );
    if (driftCount > 0) {
      reasons.push(`${driftCount} linked page(s) show temporal drift after work started.`);
    }
    if (blockingGapCount > 0) {
      reasons.push(`${blockingGapCount} open context/requirement gap(s) require review.`);
    }
    return {
      status: "hold_conflicts",
      label: "HOLD — CONFLICTS",
      headline: "Stop before coding: resolve active specification conflicts first.",
      reasons,
      conflictCount,
      driftCount,
      blockingGapCount,
      suppressedCount,
    };
  }

  if (driftCount > 0) {
    reasons.push(`${driftCount} linked page(s) changed after work started (temporal drift).`);
  }
  if (requirementGaps.length > 0) {
    reasons.push(`${requirementGaps.length} normative section change(s) pending review.`);
  }
  if (blockingGaps.length > 0) {
    reasons.push(`${blockingGaps.length} blocking context gap(s) detected.`);
  }
  if (input.hiddenGapCount > 0) {
    reasons.push(`${input.hiddenGapCount} finding(s) hidden by asUser() permissions.`);
  }
  if (input.assessment === null) {
    reasons.push("Issue context check could not be completed.");
  } else if (input.assessment.state !== "ready") {
    reasons.push(`Readiness state is "${input.assessment.state}".`);
  }

  if (reasons.length > 0) {
    return {
      status: "hold_unreviewed_drift",
      label: "HOLD — UNREVIEWED DRIFT",
      headline: "Review spec drift, changed sections, or incomplete evidence before coding.",
      reasons,
      conflictCount: 0,
      driftCount,
      blockingGapCount,
      suppressedCount,
    };
  }

  return {
    status: "clear_to_code",
    label: "CLEAR TO CODE",
    headline: "Verified specs, links, and requirements show no conflicts or drift.",
    reasons: ["Assessment is ready with zero active contradictions or drift."],
    conflictCount: 0,
    driftCount: 0,
    blockingGapCount: 0,
    suppressedCount,
  };
}

export interface WhatIfNode {
  id: string;
  label: string;
  kind: string;
  restricted?: boolean;
}

export interface WhatIfEdge {
  id: string;
  from: string;
  to: string;
  linkLabel: string;
}

export type WhatIfNodeRisk = "origin" | "blocked_risk" | "drift_risk";

export interface WhatIfAffectedNode {
  id: string;
  label: string;
  kind: string;
  depth: number;
  risk: WhatIfNodeRisk;
}

export interface WhatIfSimulationResult {
  originNodeId: string;
  originLabel: string;
  impactedNodeIds: string[];
  impactedEdgeIds: string[];
  affected: WhatIfAffectedNode[];
  blockedCount: number;
  driftCount: number;
  summary: string;
}

/**
 * Pure downstream cascade simulation for the `@xyflow/react` graph.
 * Starting from any node (`Confluence Spec`, `Code Module`, `Current Issue`,
 * etc.), traverses outgoing causal edges (`from -> to`) to identify every
 * downstream node that would enter drift or blocking risk.
 */
export function simulateWhatIfDownstream(
  nodes: readonly WhatIfNode[],
  edges: readonly WhatIfEdge[],
  originNodeId: string,
  maxDepth = 8,
): WhatIfSimulationResult {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const origin = nodeById.get(originNodeId);
  if (!origin || origin.restricted) {
    return {
      originNodeId,
      originLabel: origin?.restricted ? "Restricted source" : originNodeId,
      impactedNodeIds: [],
      impactedEdgeIds: [],
      affected: [],
      blockedCount: 0,
      driftCount: 0,
      summary: "Select an accessible node to simulate downstream impact.",
    };
  }

  const visited = new Set<string>([originNodeId]);
  const impactedEdgeIds: string[] = [];
  const affected: WhatIfAffectedNode[] = [];
  const queue: Array<{ id: string; depth: number; parentRisk: WhatIfNodeRisk }> = [
    { id: originNodeId, depth: 0, parentRisk: "origin" },
  ];

  const sortedEdges = [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) {
      continue;
    }
    for (const edge of sortedEdges) {
      if (edge.from !== current.id) {
        continue;
      }
      const target = nodeById.get(edge.to);
      if (!target || target.restricted) {
        continue;
      }
      if (!impactedEdgeIds.includes(edge.id)) {
        impactedEdgeIds.push(edge.id);
      }
      if (visited.has(edge.to)) {
        continue;
      }
      visited.add(edge.to);
      const labelLower = edge.linkLabel.toLowerCase();
      const isBlocking =
        current.parentRisk === "blocked_risk" ||
        target.kind === "blocker" ||
        labelLower.includes("block") ||
        labelLower.includes("contradiction") ||
        labelLower.includes("depends");
      const risk: WhatIfNodeRisk = isBlocking ? "blocked_risk" : "drift_risk";
      const depth = current.depth + 1;
      affected.push({
        id: target.id,
        label: target.label,
        kind: target.kind,
        depth,
        risk,
      });
      queue.push({ id: target.id, depth, parentRisk: risk });
    }
  }

  const blockedCount = affected.filter((a) => a.risk === "blocked_risk").length;
  const driftCount = affected.filter((a) => a.risk === "drift_risk").length;
  const impactedNodeIds = [originNodeId, ...affected.map((a) => a.id)];
  const summary =
    affected.length === 0
      ? `Simulating change on "${origin.label}": no downstream nodes affected in the current graph.`
      : `Simulating change on "${origin.label}": ${affected.length} downstream node(s) at risk (${driftCount} drift, ${blockedCount} block).`;

  return {
    originNodeId,
    originLabel: origin.label,
    impactedNodeIds,
    impactedEdgeIds,
    affected,
    blockedCount,
    driftCount,
    summary,
  };
}

export interface ValidatedChangedFiles {
  indexAvailable: boolean;
  verifiedFiles: Array<{ path: string; symbols: string[] }>;
  unindexedFiles: string[];
  invalidPaths: string[];
}

/**
 * Validate `changedFiles` against the Graphify / code index when available.
 * Never invents paths; separates indexed files from unindexed/invalid ones.
 */
export function validateChangedFilesAgainstIndex(
  changedFiles: readonly string[],
  codeIndex: CodeIndex | null | undefined,
): ValidatedChangedFiles {
  const indexAvailable = codeIndex !== null && codeIndex !== undefined && codeIndex.modules.length > 0;
  const byPath = new Map<string, string[]>();
  if (indexAvailable && codeIndex) {
    for (const mod of codeIndex.modules) {
      byPath.set(mod.path, [...mod.symbols]);
    }
  }

  const verifiedFiles: Array<{ path: string; symbols: string[] }> = [];
  const unindexedFiles: string[] = [];
  const invalidPaths: string[] = [];
  const seen = new Set<string>();

  for (const raw of changedFiles) {
    const normalised = normaliseModulePath(raw);
    if (normalised === null) {
      if (raw.trim().length > 0) {
        invalidPaths.push(raw.trim().slice(0, 120));
      }
      continue;
    }
    if (seen.has(normalised)) {
      continue;
    }
    seen.add(normalised);
    if (indexAvailable) {
      const symbols = byPath.get(normalised);
      if (symbols !== undefined) {
        verifiedFiles.push({ path: normalised, symbols });
      } else {
        unindexedFiles.push(normalised);
      }
    } else {
      unindexedFiles.push(normalised);
    }
  }

  return { indexAvailable, verifiedFiles, unindexedFiles, invalidPaths };
}

export interface ConfluenceSyncPatchProposal {
  pageId: string;
  sourceId: string;
  headingPath: string[];
  targetBlockHash: string;
  currentText: string;
  proposedReplacementText: string;
  evidenceIds: string[];
}

export interface ImplementationSyncProposal {
  proposalId: string;
  issueKey: string;
  createdAt: string;
  requiresUserApproval: true;
  autoApplied: false;
  implementationSummary: string;
  fileValidation: ValidatedChangedFiles;
  jiraProposal: {
    issueKey: string;
    proposedNote: string;
    proposedCriteria: string[];
    evidenceIds: string[];
  };
  confluenceProposals: ConfluenceSyncPatchProposal[];
}

export interface BuildImplementationSyncInput {
  issueKey: string;
  changedFiles: readonly string[];
  implementationSummary: string;
  codeIndex?: CodeIndex | null;
  linkedDocuments?: readonly { sourceId: string; document: SectionDocument }[];
  verifiedEvidenceIds?: readonly string[];
  createdAt: string;
}

const MAX_SUMMARY_LEN = 2_000;

function termsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const part of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (part.length >= 3) {
      out.add(part);
    }
  }
  return out;
}

/**
 * Build a structured post-code synchronization proposal for Jira and linked
 * Confluence specs. Never mutates Jira or Confluence; awaits user approval
 * in the issue panel.
 */
export function buildImplementationSyncProposal(
  input: BuildImplementationSyncInput,
): ImplementationSyncProposal {
  const issueKey = input.issueKey.trim().toUpperCase();
  const summary = input.implementationSummary.trim().slice(0, MAX_SUMMARY_LEN);
  const fileValidation = validateChangedFilesAgainstIndex(input.changedFiles, input.codeIndex);

  const validFilesList = [
    ...fileValidation.verifiedFiles.map((f) => f.path),
    ...fileValidation.unindexedFiles,
  ].slice(0, 20);

  const summaryTerms = termsOf(
    `${summary} ${validFilesList.join(" ")} ${fileValidation.verifiedFiles.flatMap((f) => f.symbols).join(" ")}`,
  );

  const confluenceProposals: ConfluenceSyncPatchProposal[] = [];
  const docEvidenceIds: string[] = [];

  for (const doc of input.linkedDocuments ?? []) {
    const pageMatch = /^page:(\d+)$/.exec(doc.sourceId);
    if (!pageMatch) {
      continue;
    }
    const pageId = pageMatch[1]!;
    let bestBlock: {
      headingPath: string[];
      blockHash: string;
      text: string;
      score: number;
    } | null = null;

    for (const section of doc.document.sections) {
      const headingTerms = termsOf(section.headingPath.join(" "));
      for (const block of section.blocks) {
        if (!block.text.trim()) {
          continue;
        }
        const blockTerms = termsOf(block.text);
        let overlap = 0;
        for (const t of summaryTerms) {
          if (headingTerms.has(t) || blockTerms.has(t)) {
            overlap += 1;
          }
        }
        const score = overlap + (section.normative ? 0.5 : 0);
        if (bestBlock === null || score > bestBlock.score) {
          bestBlock = {
            headingPath: [...section.headingPath],
            blockHash: block.blockHash,
            text: block.text,
            score,
          };
        }
      }
    }

    if (bestBlock !== null) {
      const evId = `${doc.sourceId}#${bestBlock.blockHash}`;
      docEvidenceIds.push(evId);
      const filesSuffix =
        validFilesList.length > 0 ? ` (Implemented in: ${validFilesList.slice(0, 5).join(", ")})` : "";
      confluenceProposals.push({
        pageId,
        sourceId: doc.sourceId,
        headingPath: bestBlock.headingPath,
        targetBlockHash: bestBlock.blockHash,
        currentText: bestBlock.text,
        proposedReplacementText: `${summary}${filesSuffix}`.slice(0, 1_000),
        evidenceIds: [evId],
      });
    }
  }

  const evidenceIds = [
    ...new Set([...(input.verifiedEvidenceIds ?? []), ...docEvidenceIds]),
  ].slice(0, 12);

  const verifiedSection =
    fileValidation.verifiedFiles.length > 0
      ? `Graphify-verified files:\n${fileValidation.verifiedFiles.map((f) => `- ${f.path}${f.symbols.length > 0 ? ` (${f.symbols.slice(0, 4).join(", ")})` : ""}`).join("\n")}`
      : fileValidation.indexAvailable
        ? "Graphify-verified files: none matched the stored index."
        : "Graphify index: not loaded for this installation.";

  const unindexedSection =
    fileValidation.unindexedFiles.length > 0
      ? `\nUnindexed files:\n${fileValidation.unindexedFiles.map((p) => `- ${p}`).join("\n")}`
      : "";

  const proposedNote = [
    `Post-code implementation sync proposal for ${issueKey}:`,
    summary,
    "",
    verifiedSection + unindexedSection,
    evidenceIds.length > 0 ? `\nEvidence: ${evidenceIds.join(", ")}` : "",
  ]
    .filter((line) => line.length > 0)
    .join("\n")
    .slice(0, 4_500);

  const proposedCriteria = [
    summary.slice(0, 280),
    ...(validFilesList.length > 0
      ? [`Verified implementation paths: ${validFilesList.slice(0, 8).join(", ")}`]
      : []),
  ];

  const proposalId = `sync:${issueKey}:${sha256Hex([issueKey, summary, ...validFilesList, input.createdAt].join("|")).slice(0, 12)}`;

  return {
    proposalId,
    issueKey,
    createdAt: input.createdAt,
    requiresUserApproval: true,
    autoApplied: false,
    implementationSummary: summary,
    fileValidation,
    jiraProposal: {
      issueKey,
      proposedNote,
      proposedCriteria,
      evidenceIds,
    },
    confluenceProposals,
  };
}
