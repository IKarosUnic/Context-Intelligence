/**
 * Pure editorial SVG/HTML diagram layout, role-based guided workflow builder,
 * and self-contained HTML exporter.
 *
 * Zero React or `@forge/bridge` runtime imports so it can be tested directly
 * in Node and reused inside Forge Custom UI with zero external assets.
 *
 * Security & privacy invariants:
 * - Strictly respects `asUser()` suppression: restricted nodes carry no title,
 *   sourceId, hash, or URL.
 * - Strictly Forge-CSP compliant: zero external scripts, fonts, or stylesheets.
 * - Only `https://` URLs are rendered as clickable links.
 * - All interpolated text is XML/HTML-escaped.
 */
import type {
  BlastView,
  BlockDiffView,
  CodeMatchView,
  GapView,
  IssueContextView,
  ProfileViewView,
} from "./context";

export type DiagramNodeKind =
  | "spec"
  | "decision"
  | "blocker"
  | "current"
  | "downstream"
  | "code"
  | "restricted";

export type DiagramNodeStatus =
  | "ready"
  | "temporal_drift"
  | "contradiction"
  | "restricted"
  | "verified";

export interface DiagramNode {
  id: string;
  label: string;
  kind: DiagramNodeKind;
  status: DiagramNodeStatus;
  hash?: string;
  sourceId?: string;
  blockHash?: string;
  sectionPath?: string[];
  changeKind?: string;
  blockDiffs?: BlockDiffView[];
  updatedAt?: string;
  url?: string;
  restricted?: boolean;
  suppressedCount?: number;
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  linkLabel: string;
  evidenceIds?: string[];
}

export interface WorkflowStep {
  stepNumber: number;
  title: string;
  detail: string;
  status: DiagramNodeStatus;
  evidenceIds: string[];
  targetUrl?: string;
  codePaths?: string[];
}

export interface DiagramExportInput {
  title: string;
  issueKey: string;
  checkedAt: string;
  lastCheckedAt: string | null;
  profileLabel: string;
  viewMode: "graph" | "workflow";
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  steps: WorkflowStep[];
  suppressedCount: number;
  isSandbox?: boolean;
}

export interface LayoutNode extends DiagramNode {
  column: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutEdge extends DiagramEdge {
  d: string;
  labelX: number;
  labelY: number;
}

export interface DiagramLayout {
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

export const NODE_KIND_META: Record<
  DiagramNodeKind,
  { label: string; accent: string; surface: string; border: string }
> = {
  spec: {
    label: "Confluence Spec",
    accent: "#0052CC",
    surface: "#FFFFFF",
    border: "#C1C7D0",
  },
  decision: {
    label: "ADR Decision",
    accent: "#5243AA",
    surface: "#FFFFFF",
    border: "#C1C7D0",
  },
  blocker: {
    label: "Blocker",
    accent: "#BF2600",
    surface: "#FFF8F6",
    border: "#FFBDAD",
  },
  current: {
    label: "Current Issue",
    accent: "#0052CC",
    surface: "#F4F8FF",
    border: "#4C9AFF",
  },
  downstream: {
    label: "Downstream Impact",
    accent: "#00875A",
    surface: "#FFFFFF",
    border: "#C1C7D0",
  },
  code: {
    label: "Code Module",
    accent: "#0E7C7B",
    surface: "#F2FBF9",
    border: "#99E2D8",
  },
  restricted: {
    label: "Restricted",
    accent: "#6B778C",
    surface: "#F4F5F7",
    border: "#A5ADBA",
  },
};

export const NODE_STATUS_META: Record<
  DiagramNodeStatus,
  { label: string; bg: string; fg: string; border: string }
> = {
  ready: {
    label: "Ready",
    bg: "#E3FCEF",
    fg: "#006644",
    border: "#ABF5D1",
  },
  temporal_drift: {
    label: "Temporal Drift",
    bg: "#FFFAE6",
    fg: "#974F0C",
    border: "#FFE380",
  },
  contradiction: {
    label: "Contradiction",
    bg: "#FFEBE6",
    fg: "#BF2600",
    border: "#FFBDAD",
  },
  restricted: {
    label: "Restricted",
    bg: "#EBECF0",
    fg: "#42526E",
    border: "#C1C7D0",
  },
  verified: {
    label: "Verified",
    bg: "#DEEBFF",
    fg: "#0747A6",
    border: "#B3D4FF",
  },
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHttpsUrl(url: string | undefined): string | undefined {
  if (typeof url !== "string") {
    return undefined;
  }
  const trimmed = url.trim();
  if (trimmed.startsWith("https://")) {
    return trimmed;
  }
  return undefined;
}

export function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) {
    return value;
  }
  return `${value.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function resolveProfileLabel(role: string, familiarity?: string): string {
  if (familiarity === "onboarding") {
    return "Junior / Onboarding";
  }
  switch (role) {
    case "tech-lead":
      return "Tech Lead";
    case "qa":
      return "QA";
    case "pm":
      return "PM";
    case "developer":
    default:
      return "Senior";
  }
}

function classifyEvidenceKind(sourceId: string, title: string | null, kind: string): DiagramNodeKind {
  const haystack = `${sourceId} ${title ?? ""} ${kind}`.toLowerCase();
  if (haystack.includes("adr") || haystack.includes("decision")) {
    return "decision";
  }
  if (
    haystack.includes("blocker") ||
    haystack.includes("blocks") ||
    haystack.includes("brokenlink") ||
    haystack.includes("closeddependency")
  ) {
    return "blocker";
  }
  return "spec";
}

function statusFromGap(gap: GapView, hasDrift: boolean): DiagramNodeStatus {
  const text = `${gap.gapType} ${gap.ruleId}`.toLowerCase();
  if (text.includes("contradiction")) {
    return "contradiction";
  }
  if (text.includes("temporaldrift") || hasDrift) {
    return "temporal_drift";
  }
  return "verified";
}

function isBlockerGap(gap: GapView): boolean {
  const text = `${gap.gapType} ${gap.ruleId}`.toLowerCase();
  return (
    text.includes("blocker") ||
    text.includes("brokenlink") ||
    text.includes("closeddependency") ||
    text.includes("blocks")
  );
}

/**
 * Build classified diagram nodes and exact labeled edges from an authorized
 * `IssueContextView`. Suppressed items only produce one neutral `restricted`
 * node with zero leaked titles, IDs, hashes, or URLs.
 */
export function buildContextDiagramFromIssue(data: IssueContextView): {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
} {
  const nodeMap = new Map<string, DiagramNode>();
  const edgeSet = new Set<string>();
  const edges: DiagramEdge[] = [];

  const issueId = data.issue?.key || "current-issue";
  const hasDrift = Array.isArray(data.temporalDrift) && data.temporalDrift.length > 0;
  const hasContradiction =
    data.gaps.some((g) => `${g.gapType} ${g.ruleId}`.toLowerCase().includes("contradiction")) ||
    (data.contradictions?.length ?? 0) > 0;

  const currentStatus: DiagramNodeStatus =
    data.assessment?.state === "ready" && !hasDrift && !hasContradiction
      ? "ready"
      : hasContradiction
        ? "contradiction"
        : hasDrift
          ? "temporal_drift"
          : "verified";

  nodeMap.set(issueId, {
    id: issueId,
    label: data.issue?.key || "Current issue",
    kind: "current",
    status: currentStatus,
    sourceId: data.issue?.key || undefined,
    updatedAt: data.issue?.updatedAt || data.checkedAt,
    url: safeHttpsUrl(data.issue?.url),
  });

  const addNode = (node: DiagramNode) => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, node);
    }
  };

  const addEdge = (from: string, to: string, linkLabel: string, evidenceIds?: string[]) => {
    if (!nodeMap.has(from) || !nodeMap.has(to)) {
      return;
    }
    const cleanLabel = linkLabel.trim() || "linksTo";
    const key = `${from}->${to}::${cleanLabel}`;
    if (edgeSet.has(key)) {
      return;
    }
    edgeSet.add(key);
    edges.push({
      id: `edge:${edgeSet.size}`,
      from,
      to,
      linkLabel: cleanLabel,
      ...(evidenceIds && evidenceIds.length > 0 ? { evidenceIds } : {}),
    });
  };

  for (const gap of data.gaps) {
    const gapStatus = statusFromGap(gap, false);
    const gapIsBlocker = isBlockerGap(gap);

    for (const ev of gap.evidence) {
      if (!ev.sourceId) {
        continue;
      }
      const evKind = gapIsBlocker
        ? "blocker"
        : classifyEvidenceKind(ev.sourceId, ev.title, ev.kind);
      const rawHash = (ev as unknown as { contentHash?: string }).contentHash;
      const hash = typeof rawHash === "string" && rawHash.length > 0 ? rawHash : undefined;
      addNode({
        id: ev.sourceId,
        label: ev.title && ev.title.trim().length > 0 ? ev.title : ev.sourceId,
        kind: evKind,
        status: gapStatus,
        sourceId: ev.sourceId,
        hash,
        sectionPath: gap.section?.headingPath,
        changeKind: gap.section?.changeKind,
        ...(gap.section?.blockDiffs && gap.section.blockDiffs.length > 0
          ? { blockDiffs: gap.section.blockDiffs }
          : {}),
        updatedAt: ev.sourceUpdatedAt || gap.detectedAt,
        url: safeHttpsUrl(ev.url),
      });
      const linkLabel = gap.section?.changeKind || gap.gapType || "linksTo";
      addEdge(ev.sourceId, issueId, linkLabel, [ev.sourceId]);
    }

    for (const blockEvidenceId of gap.blockEvidenceIds ?? []) {
      const hashIdx = blockEvidenceId.indexOf("#");
      const sourceId = hashIdx >= 0 ? blockEvidenceId.slice(0, hashIdx) : blockEvidenceId;
      const blockHash = hashIdx >= 0 ? blockEvidenceId.slice(hashIdx + 1) : undefined;
      const label =
        gap.section && gap.section.headingPath.length > 0
          ? gap.section.headingPath.join(" / ")
          : blockEvidenceId;
      const parentUrl = safeHttpsUrl(
        gap.evidence.find((e) => e.sourceId === sourceId)?.url ?? gap.evidence[0]?.url,
      );
      addNode({
        id: blockEvidenceId,
        label,
        kind: gapIsBlocker ? "blocker" : classifyEvidenceKind(sourceId, label, "section"),
        status: gapStatus,
        sourceId,
        blockHash,
        hash: blockHash,
        sectionPath: gap.section?.headingPath,
        changeKind: gap.section?.changeKind,
        ...(gap.section?.blockDiffs && gap.section.blockDiffs.length > 0
          ? { blockDiffs: gap.section.blockDiffs }
          : {}),
        updatedAt: gap.detectedAt,
        url: parentUrl,
      });
      addEdge(
        blockEvidenceId,
        issueId,
        gap.section?.changeKind || gap.gapType || "documentsWorkItem",
        [blockEvidenceId],
      );
    }
  }

  for (const hit of data.contradictions ?? []) {
    for (const s of [hit.sourceA, hit.sourceB]) {
      if (!s.sourceId || s.sourceId === `jira:${issueId}` || s.sourceId === issueId) {
        continue;
      }
      const evId = s.blockHash ? `${s.sourceId}#${s.blockHash}` : s.sourceId;
      addNode({
        id: s.sourceId,
        label:
          s.headingPath.length > 0
            ? `${s.sourceId}: ${s.headingPath.join(" / ")}`
            : s.sourceId,
        kind: classifyEvidenceKind(s.sourceId, s.headingPath.join(" "), "confluencePage"),
        status: "contradiction",
        sourceId: s.sourceId,
        ...(s.blockHash ? { blockHash: s.blockHash, hash: s.blockHash } : {}),
        sectionPath: s.headingPath,
      });
      addEdge(s.sourceId, issueId, "contradiction", [evId]);
    }
  }

  for (const item of data.blastRadius?.affected ?? []) {
    const downId = item.entityId;
    if (!downId || downId === issueId) {
      continue;
    }
    const edgeType = item.path[0]?.edgeType || "impacts";
    addNode({
      id: downId,
      label: item.workItemKey || downId,
      kind: "downstream",
      status: "verified",
      sourceId: item.workItemKey || downId,
    });
    const evIds = item.path.map((p) => p.evidenceSourceId).filter((s) => s.length > 0);
    addEdge(issueId, downId, edgeType, evIds.length > 0 ? [...new Set(evIds)] : undefined);
  }

  for (const mod of data.codeMatches ?? []) {
    const codeNodeId = `code:${mod.path}`;
    addNode({
      id: codeNodeId,
      label: mod.path,
      kind: "code",
      status: "verified",
      sourceId: mod.path,
      ...(mod.symbols.length > 0 ? { sectionPath: mod.symbols.slice(0, 4) } : {}),
    });
    addEdge(issueId, codeNodeId, "implements");
  }

  if (data.suppressedEvidenceCount > 0) {
    const restrictedId = "restricted:summary";
    addNode({
      id: restrictedId,
      label: "Restricted source",
      kind: "restricted",
      status: "restricted",
      restricted: true,
      suppressedCount: data.suppressedEvidenceCount,
    });
    addEdge(restrictedId, issueId, "restricted");
  }

  return {
    nodes: [...nodeMap.values()],
    edges,
  };
}

function collectGapEvidenceIds(gaps: GapView[]): string[] {
  const out = new Set<string>();
  for (const gap of gaps) {
    for (const id of gap.blockEvidenceIds ?? []) {
      out.add(id);
    }
    for (const ev of gap.evidence) {
      if (ev.sourceId) {
        out.add(ev.sourceId);
      }
    }
  }
  return [...out];
}

function firstUrl(gaps: GapView[]): string | undefined {
  for (const gap of gaps) {
    for (const ev of gap.evidence) {
      const safe = safeHttpsUrl(ev.url);
      if (safe) {
        return safe;
      }
    }
  }
  return undefined;
}

/**
 * Build sequential role-adapted workflow steps using only authorized evidence.
 */
export function buildGuidedWorkflowSteps(input: {
  issueKey: string;
  role: string;
  familiarity?: string;
  gaps: GapView[];
  profileView?: ProfileViewView | null;
  codeMatches?: CodeMatchView[];
  blastRadius?: BlastView | null;
  temporalDrift?: unknown[];
  suppressedCount: number;
}): WorkflowStep[] {
  const key = input.issueKey || "this issue";
  const sectionGaps = input.gaps.filter((g) => g.section !== undefined);
  const contradictionGaps = input.gaps.filter((g) =>
    `${g.gapType} ${g.ruleId}`.toLowerCase().includes("contradiction"),
  );
  const blockerGaps = input.gaps.filter(isBlockerGap);
  const hasDrift = Array.isArray(input.temporalDrift) && input.temporalDrift.length > 0;
  const allEvidence = collectGapEvidenceIds(input.gaps).slice(0, 6);
  const codePaths = (input.codeMatches ?? []).map((m) => m.path).slice(0, 4);
  const affectedLabels = (input.blastRadius?.affected ?? [])
    .map((a) => a.workItemKey || a.entityId)
    .slice(0, 4);

  if (input.familiarity === "onboarding") {
    const readIds =
      input.profileView?.kind === "startup-guide"
        ? [...new Set(input.profileView.readFirst.flatMap((r) => r.evidenceIds))].slice(0, 5)
        : allEvidence.slice(0, 4);
    const entryPaths =
      input.profileView?.kind === "startup-guide"
        ? input.profileView.codeEntryPoints.map((e) => e.path).slice(0, 4)
        : codePaths;

    return [
      {
        stepNumber: 1,
        title: "Read priority specs and ADRs",
        detail:
          readIds.length > 0
            ? `Start with the verified documents linked to ${key} before changing code.`
            : `Confirm there is a current specification linked to ${key} before starting.`,
        status: contradictionGaps.length > 0 ? "contradiction" : hasDrift ? "temporal_drift" : "verified",
        evidenceIds: readIds,
        targetUrl: firstUrl(input.gaps),
      },
      {
        stepNumber: 2,
        title: "Validate affected sections",
        detail:
          sectionGaps.length > 0
            ? `Review ${sectionGaps.length} changed section(s): ${sectionGaps
                .slice(0, 3)
                .map((g) => g.section?.headingPath.join(" / ") || "document body")
                .join(", ")}.`
            : "No normative section change was detected in the authorized read.",
        status: sectionGaps.length > 0 ? "temporal_drift" : "ready",
        evidenceIds: collectGapEvidenceIds(sectionGaps).slice(0, 4),
      },
      {
        stepNumber: 3,
        title: "Inspect code entry points",
        detail:
          entryPaths.length > 0
            ? "Open the indexed modules matched to this issue's terms and requirements."
            : "No code index entry points matched yet. Confirm the target module with your team.",
        status: "verified",
        evidenceIds: [],
        codePaths: entryPaths,
      },
      {
        stepNumber: 4,
        title: "Run verification checklist",
        detail:
          input.profileView?.kind === "startup-guide" && input.profileView.checklist.length > 0
            ? input.profileView.checklist.slice(0, 3).join(" · ")
            : "Implement the smallest change, run tests/typecheck, and confirm acceptance criteria.",
        status: input.gaps.length === 0 && !hasDrift ? "ready" : "verified",
        evidenceIds: input.suppressedCount > 0 ? [] : allEvidence.slice(0, 2),
      },
    ];
  }

  if (input.role === "tech-lead") {
    const affectedRoles =
      input.profileView?.kind === "coordination" ? input.profileView.affectedRoles : [];
    const withoutOwner =
      input.profileView?.kind === "coordination" ? input.profileView.withoutOwner.length : 0;

    return [
      {
        stepNumber: 1,
        title: "Assess upstream changes & blast radius",
        detail:
          affectedLabels.length > 0
            ? `${affectedLabels.length} downstream item(s) may be affected (${affectedLabels.join(", ")}).`
            : `Review ${input.gaps.length} visible finding(s) on ${key}.`,
        status: contradictionGaps.length > 0 ? "contradiction" : input.gaps.length > 0 ? "temporal_drift" : "ready",
        evidenceIds: allEvidence.slice(0, 4),
        targetUrl: firstUrl(input.gaps),
      },
      {
        stepNumber: 2,
        title: "Resolve drift and contradictions",
        detail:
          contradictionGaps.length > 0
            ? `${contradictionGaps.length} contradiction(s) need an explicit architectural decision.`
            : hasDrift
              ? `${input.temporalDrift?.length ?? 0} linked page(s) changed after work started.`
              : "No active contradiction or temporal drift detected in authorized sources.",
        status: contradictionGaps.length > 0 ? "contradiction" : hasDrift ? "temporal_drift" : "ready",
        evidenceIds: collectGapEvidenceIds(contradictionGaps).slice(0, 4),
      },
      {
        stepNumber: 3,
        title: "Assign owners & align roles",
        detail:
          withoutOwner > 0
            ? `${withoutOwner} finding(s) have no owner. Affected roles: ${affectedRoles.join(", ") || "confirm with team"}.`
            : `Confirm alignment across ${affectedRoles.join(", ") || "Dev and QA"}.`,
        status: withoutOwner > 0 ? "temporal_drift" : "verified",
        evidenceIds: [],
      },
      {
        stepNumber: 4,
        title: "Approve next action",
        detail:
          input.suppressedCount > 0
            ? `Note: ${input.suppressedCount} restricted source(s) are excluded for your account. Confirm readiness before proceeding.`
            : "Publish a context brief or create a guided subtask only after reviewing the preview.",
        status: input.gaps.length === 0 && input.suppressedCount === 0 ? "ready" : "verified",
        evidenceIds: [],
      },
    ];
  }

  if (input.role === "qa") {
    return [
      {
        stepNumber: 1,
        title: "Inspect changed requirement sections",
        detail:
          sectionGaps.length > 0
            ? `Verify updated requirements in ${sectionGaps
                .slice(0, 3)
                .map((g) => g.section?.headingPath.join(" / ") || "document body")
                .join(", ")}.`
            : `Review linked evidence on ${key} before executing tests.`,
        status: sectionGaps.length > 0 ? "temporal_drift" : "verified",
        evidenceIds: collectGapEvidenceIds(sectionGaps).slice(0, 4),
        targetUrl: firstUrl(input.gaps),
      },
      {
        stepNumber: 2,
        title: "Check drift & contradictions",
        detail:
          contradictionGaps.length > 0
            ? `Stop and clarify ${contradictionGaps.length} contradictory rule(s) before signing off.`
            : hasDrift
              ? `${input.temporalDrift?.length ?? 0} spec update(s) occurred after work started.`
              : "No active drift or contradiction visible in your read.",
        status: contradictionGaps.length > 0 ? "contradiction" : hasDrift ? "temporal_drift" : "ready",
        evidenceIds: allEvidence.slice(0, 3),
      },
      {
        stepNumber: 3,
        title: "Verify downstream impact",
        detail:
          affectedLabels.length > 0
            ? `Include regression checks for: ${affectedLabels.join(", ")}.`
            : "No downstream impacted issues recorded in this read.",
        status: "verified",
        evidenceIds: [],
      },
      {
        stepNumber: 4,
        title: "Execute QA checklist",
        detail: "Confirm legacy behavior still holds, validate the new wording, and record results.",
        status: input.gaps.length === 0 && !hasDrift ? "ready" : "verified",
        evidenceIds: [],
      },
    ];
  }

  if (input.role === "pm") {
    return [
      {
        stepNumber: 1,
        title: "Check readiness & coverage",
        detail:
          input.gaps.length === 0 && input.suppressedCount === 0
            ? `${key} has no visible context gaps in the authorized check.`
            : `${input.gaps.length} visible gap(s) found${
                input.suppressedCount > 0 ? ` (${input.suppressedCount} source(s) restricted)` : ""
              }.`,
        status: contradictionGaps.length > 0 ? "contradiction" : input.gaps.length > 0 ? "temporal_drift" : "ready",
        evidenceIds: allEvidence.slice(0, 4),
      },
      {
        stepNumber: 2,
        title: "Review dependencies & scope impact",
        detail:
          affectedLabels.length > 0
            ? `Potential blast radius reaches: ${affectedLabels.join(", ")}.`
            : blockerGaps.length > 0
              ? `${blockerGaps.length} blocking dependency finding(s) require tracking.`
              : "No downstream dependency expansion detected.",
        status: blockerGaps.length > 0 ? "contradiction" : "verified",
        evidenceIds: collectGapEvidenceIds(blockerGaps).slice(0, 3),
      },
      {
        stepNumber: 3,
        title: "Align stakeholders & publish brief",
        detail: "Share the authorized context snapshot with owners before locking sprint scope.",
        status: "verified",
        evidenceIds: [],
      },
    ];
  }

  // Default: Senior / Working developer
  return [
    {
      stepNumber: 1,
      title: "Review normative diffs & drift",
      detail:
        sectionGaps.length > 0
          ? `Focus on ${sectionGaps.length} normative section change(s) tied to ${key}.`
          : hasDrift
            ? `Check ${input.temporalDrift?.length ?? 0} linked page update(s) after work started.`
            : `No normative section drift detected for ${key}.`,
      status: contradictionGaps.length > 0 ? "contradiction" : hasDrift || sectionGaps.length > 0 ? "temporal_drift" : "ready",
      evidenceIds: allEvidence.slice(0, 4),
      targetUrl: firstUrl(input.gaps),
    },
    {
      stepNumber: 2,
      title: "Check blocking dependencies",
      detail:
        blockerGaps.length > 0
          ? `Resolve ${blockerGaps.length} blocking dependency or broken link finding(s).`
          : "No blocking dependency visible in this read.",
      status: blockerGaps.length > 0 ? "contradiction" : "ready",
      evidenceIds: collectGapEvidenceIds(blockerGaps).slice(0, 4),
    },
    {
      stepNumber: 3,
      title: "Update matched code modules",
      detail:
        codePaths.length > 0
          ? "Apply the minimal change across the matched modules from the code index."
          : "Confirm affected modules and implement the minimal change.",
      status: "verified",
      evidenceIds: [],
      codePaths,
    },
    {
      stepNumber: 4,
      title: "Verify & report",
      detail: "Run tests, typecheck, and build; verify downstream impact stays clean.",
      status: input.gaps.length === 0 && !hasDrift ? "ready" : "verified",
      evidenceIds: [],
    },
  ];
}

function columnForKind(kind: DiagramNodeKind): number {
  switch (kind) {
    case "spec":
    case "decision":
    case "restricted":
      return 0;
    case "blocker":
      return 1;
    case "current":
      return 2;
    case "downstream":
    case "code":
      return 3;
  }
}

/**
 * Deterministic layered DAG layout with guaranteed non-overlapping node boxes
 * and smooth cubic-Bezier connector paths with pill label positions.
 */
export function layoutContextGraph(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
): DiagramLayout {
  const CARD_W = 184;
  const CARD_H = 76;
  const COL_GAP = 76;
  const ROW_GAP = 20;
  const PAD = 24;

  if (nodes.length === 0) {
    return { width: 420, height: 120, nodes: [], edges: [] };
  }

  const buckets = new Map<number, DiagramNode[]>();
  for (const node of nodes) {
    const col = columnForKind(node.kind);
    const list = buckets.get(col) ?? [];
    list.push(node);
    buckets.set(col, list);
  }

  const usedCols = [...buckets.keys()].sort((a, b) => a - b);
  const maxRows = Math.max(...usedCols.map((c) => (buckets.get(c) ?? []).length), 1);
  const contentHeight = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalWidth =
    PAD * 2 + usedCols.length * CARD_W + Math.max(0, usedCols.length - 1) * COL_GAP;
  const totalHeight = PAD * 2 + contentHeight;

  const layoutNodes: LayoutNode[] = [];
  const byId = new Map<string, LayoutNode>();

  usedCols.forEach((rawCol, compactCol) => {
    const colNodes = buckets.get(rawCol) ?? [];
    const colHeight = colNodes.length * CARD_H + (colNodes.length - 1) * ROW_GAP;
    const startY = PAD + (contentHeight - colHeight) / 2;
    const x = PAD + compactCol * (CARD_W + COL_GAP);

    colNodes.forEach((node, row) => {
      const y = startY + row * (CARD_H + ROW_GAP);
      const ln: LayoutNode = {
        ...node,
        column: compactCol,
        row,
        x,
        y,
        width: CARD_W,
        height: CARD_H,
      };
      layoutNodes.push(ln);
      byId.set(node.id, ln);
    });
  });

  const parallelCount = new Map<string, number>();
  const layoutEdges: LayoutEdge[] = [];

  for (const edge of edges) {
    const src = byId.get(edge.from);
    const dst = byId.get(edge.to);
    if (!src || !dst) {
      continue;
    }
    const pairKey = `${src.id}->${dst.id}`;
    const idx = parallelCount.get(pairKey) ?? 0;
    parallelCount.set(pairKey, idx + 1);
    const stagger = idx * 16;

    let d: string;
    let labelX: number;
    let labelY: number;

    if (src.column < dst.column) {
      const x1 = src.x + src.width;
      const y1 = src.y + src.height / 2;
      const x2 = dst.x;
      const y2 = dst.y + dst.height / 2;
      const cx = (x1 + x2) / 2;
      d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
      labelX = cx;
      labelY = (y1 + y2) / 2 - 8 + stagger;
    } else if (src.column === dst.column) {
      const x1 = src.x + src.width / 2;
      const y1 = src.y + src.height;
      const x2 = dst.x + dst.width / 2;
      const y2 = dst.y;
      const bendX = src.x + src.width + 26 + stagger;
      if (src.y < dst.y) {
        d = `M ${x1} ${y1} C ${bendX} ${y1 + 12}, ${bendX} ${y2 - 12}, ${x2} ${y2}`;
        labelX = bendX;
        labelY = (y1 + y2) / 2;
      } else {
        d = `M ${x1} ${src.y} C ${bendX} ${src.y - 12}, ${bendX} ${dst.y + dst.height + 12}, ${x2} ${dst.y + dst.height}`;
        labelX = bendX;
        labelY = (src.y + dst.y + dst.height) / 2;
      }
    } else {
      const x1 = src.x;
      const y1 = src.y + src.height / 2;
      const x2 = dst.x + dst.width;
      const y2 = dst.y + dst.height / 2;
      const cx = (x1 + x2) / 2;
      d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
      labelX = cx;
      labelY = (y1 + y2) / 2 - 8 + stagger;
    }

    layoutEdges.push({
      ...edge,
      d,
      labelX,
      labelY,
    });
  }

  return {
    width: Math.max(totalWidth, 420),
    height: Math.max(totalHeight, 124),
    nodes: layoutNodes,
    edges: layoutEdges,
  };
}

/**
 * Pure editorial SVG renderer (zero drop-shadows, zero external fonts/scripts).
 */
export function renderContextDiagramSvg(layout: DiagramLayout): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="100%" role="img" aria-label="Context dependency graph">`,
  );
  parts.push(
    `<defs>` +
      `<marker id="ci-arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">` +
      `<path d="M0,1 L7,4 L0,7 Z" fill="#5E6C84" />` +
      `</marker>` +
      `<marker id="ci-arr-restricted" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">` +
      `<path d="M0,1 L7,4 L0,7 Z" fill="#8993A4" />` +
      `</marker>` +
      `</defs>`,
  );
  parts.push(
    `<rect x="0" y="0" width="${layout.width}" height="${layout.height}" rx="8" fill="#FAFBFC" stroke="#DFE1E6" stroke-width="1" />`,
  );

  for (const edge of layout.edges) {
    const isRestricted = edge.linkLabel === "restricted";
    const stroke = isRestricted ? "#8993A4" : "#5E6C84";
    const dash = isRestricted ? ` stroke-dasharray="4 3"` : "";
    const marker = isRestricted ? "url(#ci-arr-restricted)" : "url(#ci-arr)";
    parts.push(
      `<path d="${escapeXml(edge.d)}" fill="none" stroke="${stroke}" stroke-width="1.5"${dash} marker-end="${marker}" />`,
    );
    const labelText = truncateText(edge.linkLabel, 18);
    const pillW = Math.max(46, labelText.length * 6 + 12);
    parts.push(
      `<g>` +
        `<rect x="${edge.labelX - pillW / 2}" y="${edge.labelY - 9}" width="${pillW}" height="18" rx="9" fill="#FFFFFF" stroke="#DFE1E6" stroke-width="1" />` +
        `<text x="${edge.labelX}" y="${edge.labelY + 3.5}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="9.5" font-weight="600" fill="#42526E">${escapeXml(labelText)}</text>` +
        `</g>`,
    );
  }

  for (const node of layout.nodes) {
    const kindMeta = NODE_KIND_META[node.kind];
    const statusMeta = NODE_STATUS_META[node.status];
    const dash = node.restricted ? ` stroke-dasharray="5 3"` : "";
    const displayLabel = node.restricted ? "Restricted source" : truncateText(node.label, 24);
    const subText = node.restricted
      ? `${node.suppressedCount ?? 1} hidden via asUser()`
      : truncateText(
          node.blockHash
            ? `${node.sourceId ?? node.id}#${node.blockHash.slice(0, 8)}`
            : node.sourceId || node.hash?.slice(0, 12) || node.id,
          28,
        );
    const badgeW = Math.max(44, statusMeta.label.length * 5.6 + 10);
    const badgeX = node.x + node.width - badgeW - 8;
    const badgeY = node.y + 8;

    parts.push(`<g>`);
    parts.push(
      `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="6" fill="${kindMeta.surface}" stroke="${kindMeta.border}" stroke-width="1.2"${dash} />`,
    );
    parts.push(
      `<rect x="${node.x}" y="${node.y}" width="4" height="${node.height}" rx="2" fill="${kindMeta.accent}" />`,
    );
    parts.push(
      `<text x="${node.x + 12}" y="${node.y + 20}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="9" font-weight="700" fill="${kindMeta.accent}">${escapeXml(kindMeta.label.toUpperCase())}</text>`,
    );
    parts.push(
      `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="15" rx="7.5" fill="${statusMeta.bg}" stroke="${statusMeta.border}" stroke-width="0.8" />`,
    );
    parts.push(
      `<text x="${badgeX + badgeW / 2}" y="${badgeY + 10.5}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="8.5" font-weight="600" fill="${statusMeta.fg}">${escapeXml(statusMeta.label)}</text>`,
    );
    parts.push(
      `<text x="${node.x + 12}" y="${node.y + 42}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="12" font-weight="600" fill="#172B4D">${escapeXml(displayLabel)}</text>`,
    );
    parts.push(
      `<text x="${node.x + 12}" y="${node.y + 60}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="9.5" fill="#5E6C84">${escapeXml(subText)}</text>`,
    );
    parts.push(`</g>`);
  }

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Generate a strictly self-contained HTML5 document containing the editorial
 * inline SVG, status legend, `lastCheckedAt` timestamp, optional workflow steps,
 * and authorized evidence table. Zero external scripts, fonts, or CDNs.
 */
export function buildSelfContainedExportHtml(input: DiagramExportInput): string {
  const layout = layoutContextGraph(input.nodes, input.edges);
  const svg = renderContextDiagramSvg(layout);
  const authorizedNodes = input.nodes.filter((n) => !n.restricted);

  const legendItems = (Object.keys(NODE_STATUS_META) as DiagramNodeStatus[])
    .map((status) => {
      const m = NODE_STATUS_META[status];
      return `<span class="badge" style="background:${m.bg};color:${m.fg};border-color:${m.border}">${escapeXml(m.label)}</span>`;
    })
    .join("");

  const stepsHtml =
    input.steps.length > 0
      ? `<section class="card"><h2>Guided Workflow (${escapeXml(input.profileLabel)})</h2><ol class="steps">${input.steps
          .map((s) => {
            const m = NODE_STATUS_META[s.status];
            const ev =
              s.evidenceIds.length > 0
                ? `<div class="meta">Evidence: <code>${escapeXml(s.evidenceIds.join(", "))}</code></div>`
                : "";
            const codes =
              s.codePaths && s.codePaths.length > 0
                ? `<div class="meta">Code: <code>${escapeXml(s.codePaths.join(", "))}</code></div>`
                : "";
            return `<li><div class="step-head"><strong>${s.stepNumber}. ${escapeXml(s.title)}</strong><span class="badge" style="background:${m.bg};color:${m.fg};border-color:${m.border}">${escapeXml(m.label)}</span></div><p>${escapeXml(s.detail)}</p>${ev}${codes}</li>`;
          })
          .join("")}</ol></section>`
      : "";

  const rowsHtml = authorizedNodes
    .map((n) => {
      const k = NODE_KIND_META[n.kind];
      const s = NODE_STATUS_META[n.status];
      const evId = n.blockHash
        ? `${n.sourceId ?? n.id}#${n.blockHash}`
        : n.sourceId ?? n.id;
      const section =
        n.sectionPath && n.sectionPath.length > 0
          ? `${n.sectionPath.join(" / ")}${n.changeKind ? ` (${n.changeKind})` : ""}`
          : n.changeKind ?? "—";
      const safeUrl = safeHttpsUrl(n.url);
      const link = safeUrl
        ? `<a href="${escapeXml(safeUrl)}" target="_blank" rel="noreferrer">Open</a>`
        : "—";
      return `<tr><td>${escapeXml(k.label)}</td><td><strong>${escapeXml(n.label)}</strong></td><td><code>${escapeXml(evId)}</code></td><td>${escapeXml(section)}</td><td><span class="badge" style="background:${s.bg};color:${s.fg};border-color:${s.border}">${escapeXml(s.label)}</span></td><td>${escapeXml(n.updatedAt ?? "—")}</td><td>${link}</td></tr>`;
    })
    .join("");

  const suppressedNote =
    input.suppressedCount > 0
      ? `<p class="note">${input.suppressedCount} restricted source(s) excluded by asUser() permissions. No titles, IDs, or URLs were exported.</p>`
      : "";

  const sandboxBanner = input.isSandbox
    ? `<div class="banner">Sandbox demo data — not verified Atlassian evidence.</div>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeXml(input.title)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #F4F5F7; color: #172B4D; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.45; }
  .wrap { max-width: 1040px; margin: 0 auto; }
  header { margin-bottom: 16px; }
  h1 { margin: 0 0 4px 0; font-size: 20px; }
  h2 { margin: 0 0 10px 0; font-size: 15px; }
  .meta { font-size: 12px; color: #5E6C84; }
  .banner { background: #FFFAE6; border: 1px dashed #974F0C; color: #974F0C; padding: 8px 12px; border-radius: 6px; font-size: 12px; margin-bottom: 12px; }
  .card { background: #FFFFFF; border: 1px solid #DFE1E6; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  .legend { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .badge { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid transparent; }
  .steps { margin: 0; padding-left: 20px; display: grid; gap: 10px; }
  .step-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .steps p { margin: 4px 0; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid #EBECF0; vertical-align: top; }
  th { color: #5E6C84; font-weight: 600; background: #FAFBFC; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; background: #F4F5F7; padding: 1px 4px; border-radius: 3px; }
  .note { font-size: 12px; color: #5E6C84; margin-top: 10px; }
  a { color: #0052CC; text-decoration: none; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${escapeXml(input.title)}</h1>
    <div class="meta">Issue: ${escapeXml(input.issueKey || "—")} · Profile: ${escapeXml(input.profileLabel)} · Mode: ${escapeXml(input.viewMode)} · checkedAt: ${escapeXml(input.checkedAt || "—")} · lastCheckedAt: ${escapeXml(input.lastCheckedAt ?? input.checkedAt ?? "—")}</div>
  </header>
  ${sandboxBanner}
  <section class="card">
    <h2>Context &amp; Dependency Map (asUser authorized)</h2>
    ${svg}
    <div class="legend">${legendItems}</div>
    ${suppressedNote}
  </section>
  ${stepsHtml}
  <section class="card">
    <h2>Authorized Evidence</h2>
    <table>
      <thead><tr><th>Type</th><th>Label</th><th>Evidence ID</th><th>Section</th><th>Status</th><th>Updated</th><th>Link</th></tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="7">No authorized evidence rows.</td></tr>`}</tbody>
    </table>
  </section>
</div>
</body>
</html>`;
}

/**
 * Trigger a client-side download of the self-contained `.html` visual map.
 */
export function downloadContextDiagramHtml(input: DiagramExportInput): void {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof Blob === "undefined") {
    return;
  }
  const html = buildSelfContainedExportHtml(input);
  const safeKey = (input.issueKey || "context").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `context-diagram-${safeKey}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
