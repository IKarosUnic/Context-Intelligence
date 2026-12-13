/**
 * Browser-side copy of the Task 2 context contract.
 *
 * The backend owns response shaping. This file declares the types and a
 * tolerant parser, so the UI renders only what it received.
 */
import { invoke, view } from "@forge/bridge";

// Marker read by test/uiParser.test.ts, which imports this module with a
// stubbed bridge (see test/support/forgeBridgeStub.ts). Never read in
// production; it only documents the module identity.
export const _CONTEXT_PARSER_MARKER = "parseIssueContext-v2" as const;

export type GapSeverity = "low" | "medium" | "high";
export type AssessmentState = "ready" | "needs_attention" | "unknown";
export type DetectionResult = "gaps_found" | "no_gaps" | "incomplete";

export interface CoverageView {
  issueRead: number;
  pagesWithContent: number;
  pagesEmpty: number;
  pagesBodyUnavailable: number;
  pagesNotFound: number;
  pagesForbidden: number;
  pagesUnreadable: number;
  pagesNotChecked: number;
  linksTruncated: boolean;
  pagesTruncated: boolean;
  truncated: boolean;
}

export interface EvidenceView {
  sourceId: string;
  kind: string;
  title: string | null;
  url: string;
  sourceUpdatedAt: string;
  snapshotVersion: string | null;
  excerpt: string | null;
}

export interface TextDiffSegmentView {
  status: "added" | "removed" | "unchanged";
  value: string;
}

export interface BlockDiffView {
  blockHash: string;
  beforeBlockHash?: string;
  mode: "words" | "lines";
  segments: TextDiffSegmentView[];
}

export interface GapView {
  id: string;
  gapType: string;
  severity: GapSeverity;
  explanation: string;
  ruleId: string;
  ruleVersion: string;
  detectedAt: string;
  evidence: EvidenceView[];
  evidenceClass?: string;
  /** L6: verified block evidence (`sourceId#blockHash`). */
  blockEvidenceIds?: string[];
  /** L6: structural section that produced a requirementChange gap. */
  section?: {
    sectionId: string;
    headingPath: string[];
    changeKind: string;
    blockDiffs?: BlockDiffView[];
  };
}

export interface AssessmentView {
  state: AssessmentState;
  detection: DetectionResult;
  evidenceClass?: string;
  score: number | null;
  coverageReasons: string[];
  computedAt: string;
  ruleVersion: string;
  coverage: CoverageView;
}

export type DescriptionStateView = "present" | "absent" | "unreadable";
export type RelevanceLevelView = "CRITICAL" | "IMPORTANT" | "INFORMATIVE" | "ARCHIVED";
export interface BriefView { id: string; rootSourceId: string; count: number; latestAt: string; relevance: RelevanceLevelView; items: Array<{gapId:string;ruleId:string;severity:string;at:string;evidenceIds:string[]}>; }
export interface BlastView { totalScore: number; activeCount: number; truncated: boolean; affected: Array<{entityId:string;workItemKey:string|null;depth:number;score:number;path:Array<{fromId:string;toId:string;edgeType:string;evidenceSourceId:string;weight:number}>}>; }
export interface CodeMatchView {
  path: string;
  score: number;
  matchedTerms: string[];
  symbols: string[];
  description?: string;
}

export type ProfileViewView =
  | {
      kind: "startup-guide";
      objective: string;
      readFirst: Array<{ label: string; evidenceIds: string[] }>;
      codeEntryPoints: Array<{ path: string; symbols: string[]; matchedTerms: string[] }>;
      checklist: string[];
    }
  | {
      kind: "compact";
      normativeDiffs: Array<{ label: string; evidenceIds: string[] }>;
      blockingDependencies: Array<{ label: string; evidenceIds: string[] }>;
      temporalDrift: string[];
    }
  | {
      kind: "coordination";
      changedSources: Array<{ sourceId: string; affectedRoles: string[]; evidenceIds: string[] }>;
      affectedRoles: string[];
      withoutOwner: Array<{ label: string; evidenceIds: string[] }>;
      note: string;
    };

export type PreFlightStatusView = "clear_to_code" | "hold_conflicts" | "hold_unreviewed_drift";

export interface PreFlightView {
  status: PreFlightStatusView;
  label: string;
  headline: string;
  reasons: string[];
  conflictCount: number;
  driftCount: number;
  blockingGapCount: number;
  suppressedCount: number;
}

export interface ConfluenceSyncPatchProposalView {
  pageId: string;
  sourceId: string;
  headingPath: string[];
  targetBlockHash: string;
  currentText: string;
  proposedReplacementText: string;
  evidenceIds: string[];
}

export interface ImplementationSyncProposalView {
  proposalId: string;
  issueKey: string;
  createdAt: string;
  requiresUserApproval: boolean;
  autoApplied: boolean;
  implementationSummary: string;
  fileValidation: {
    indexAvailable: boolean;
    verifiedFiles: Array<{ path: string; symbols: string[] }>;
    unindexedFiles: string[];
    invalidPaths: string[];
  };
  jiraProposal: {
    issueKey: string;
    proposedNote: string;
    proposedCriteria: string[];
    evidenceIds: string[];
  };
  confluenceProposals: ConfluenceSyncPatchProposalView[];
}

export interface IssueContextView {
  issue: { key: string; summary: string | null; url: string; updatedAt: string } | null;
  assessment: AssessmentView | null;
  gaps: GapView[];
  hiddenGapCount: number;
  suppressedEvidenceCount: number;
  coverage: CoverageView;
  identityMode: "asUser";
  checkedAt: string;
  lastCheckedAt: string | null;
  errorCode?: string;
  httpStatus?: number;
  degradedReason?: string;
  descriptionState?: DescriptionStateView;
  briefs?: BriefView[];
  blastRadius?: BlastView | null;
  temporalDrift?: unknown[];
  profile?: { activeRole?: string; familiarity?: string; density?: string; enabled?: boolean } | null;
  profileView?: ProfileViewView | null;
  codeMatches?: CodeMatchView[];
  contradictions?: ContradictionView[];
  preFlight?: PreFlightView;
  pendingSyncProposals?: ImplementationSyncProposalView[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseGap(value: unknown): GapView | null {
  if (!isRecord(value) || !Array.isArray(value["evidence"])) {
    return null;
  }
  const evidence = value["evidence"].filter(isRecord).map((item) => ({
    sourceId: String(item["sourceId"] ?? ""),
    kind: String(item["kind"] ?? ""),
    title: typeof item["title"] === "string" ? item["title"] : null,
    url: String(item["url"] ?? ""),
    sourceUpdatedAt: String(item["sourceUpdatedAt"] ?? ""),
    snapshotVersion:
      typeof item["snapshotVersion"] === "string" ? item["snapshotVersion"] : null,
    excerpt: typeof item["excerpt"] === "string" ? item["excerpt"] : null,
  }));
  const blockEvidenceIds = Array.isArray(value["blockEvidenceIds"])
    ? value["blockEvidenceIds"].filter(
        (id): id is string => typeof id === "string" && id.includes("#"),
      )
    : [];
  if (evidence.length === 0 && blockEvidenceIds.length === 0) {
    return null;
  }
  const rawSection = isRecord(value["section"]) ? value["section"] : null;
  const rawBlockDiffs =
    rawSection !== null && Array.isArray(rawSection["blockDiffs"])
      ? rawSection["blockDiffs"]
          .filter(isRecord)
          .map((diff): BlockDiffView | null => {
            const blockHash = typeof diff["blockHash"] === "string" ? diff["blockHash"] : "";
            const mode = diff["mode"] === "lines" ? "lines" : diff["mode"] === "words" ? "words" : null;
            if (!blockHash || mode === null || !Array.isArray(diff["segments"])) {
              return null;
            }
            const segments: TextDiffSegmentView[] = diff["segments"]
              .filter(isRecord)
              .map((seg): TextDiffSegmentView | null => {
                const status = seg["status"];
                if (
                  (status === "added" || status === "removed" || status === "unchanged") &&
                  typeof seg["value"] === "string"
                ) {
                  return { status, value: seg["value"] };
                }
                return null;
              })
              .filter((seg): seg is TextDiffSegmentView => seg !== null);
            if (segments.length === 0) {
              return null;
            }
            return {
              blockHash,
              ...(typeof diff["beforeBlockHash"] === "string"
                ? { beforeBlockHash: diff["beforeBlockHash"] }
                : {}),
              mode,
              segments,
            };
          })
          .filter((diff): diff is BlockDiffView => diff !== null)
      : [];
  const section =
    rawSection !== null &&
    typeof rawSection["sectionId"] === "string" &&
    typeof rawSection["changeKind"] === "string"
      ? {
          sectionId: rawSection["sectionId"],
          headingPath: Array.isArray(rawSection["headingPath"])
            ? rawSection["headingPath"].filter((part): part is string => typeof part === "string")
            : [],
          changeKind: rawSection["changeKind"],
          ...(rawBlockDiffs.length > 0 ? { blockDiffs: rawBlockDiffs } : {}),
        }
      : undefined;
  const severity = value["severity"];
  return {
    id: String(value["id"] ?? ""),
    gapType: String(value["gapType"] ?? ""),
    severity: severity === "high" || severity === "medium" ? severity : "low",
    explanation: String(value["explanation"] ?? ""),
    ruleId: String(value["ruleId"] ?? ""),
    ruleVersion: String(value["ruleVersion"] ?? ""),
    detectedAt: String(value["detectedAt"] ?? ""),
    evidence,
    ...(typeof value["evidenceClass"] === "string"
      ? { evidenceClass: value["evidenceClass"] }
      : {}),
    ...(blockEvidenceIds.length === 0 ? {} : { blockEvidenceIds }),
    ...(section === undefined ? {} : { section }),
  };
}

function parseCoverage(value: unknown): CoverageView {
  const record = isRecord(value) ? value : {};
  const num = (key: string): number => {
    const raw = record[key];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : 0;
  };
  return {
    issueRead: num("issueRead"),
    pagesWithContent: num("pagesWithContent"),
    pagesEmpty: num("pagesEmpty"),
    pagesBodyUnavailable: num("pagesBodyUnavailable"),
    pagesNotFound: num("pagesNotFound"),
    pagesForbidden: num("pagesForbidden"),
    pagesUnreadable: num("pagesUnreadable"),
    pagesNotChecked: num("pagesNotChecked"),
    linksTruncated: record["linksTruncated"] === true,
    pagesTruncated: record["pagesTruncated"] === true,
    truncated: record["truncated"] === true,
  };
}

function parseState(value: unknown): AssessmentState {
  // Dual read (decision D2): a stored v1 row may still say `gapsFound`.
  // A raw `ready` is only a claim here; parseAssessment cross-checks it
  // against `detection` before it can render (H-1). Never trust a raw
  // state string alone as proof of a complete check.
  if (value === "ready") return "ready";
  if (value === "needs_attention" || value === "gapsFound") return "needs_attention";
  return "unknown";
}

function parseDetection(value: unknown): DetectionResult {
  if (value === "gaps_found" || value === "no_gaps" || value === "incomplete") {
    return value;
  }
  return "incomplete";
}

/**
 * Sanitise one assessment record (findings H-1, M-3).
 *
 * The only combinations the backend contract (v2) can produce are:
 *   gaps_found + needs_attention (numeric score)
 *   no_gaps    + ready            (score 1, no coverage reasons)
 *   incomplete + unknown          (score null)
 * Legacy dual read: `gapsFound` maps to `needs_attention` and is treated
 * as gaps_found. Anything else is contradictory and degrades:
 * - `ready` requires detection = no_gaps and score = 1 and no reasons;
 *   otherwise it degrades to `unknown`/`incomplete`/null (a legacy v1
 *   `ready` has no detection field and must never render "Ready").
 * - `needs_attention` requires detection = gaps_found; a contradictory
 *   detection (no_gaps/incomplete) degrades it to `unknown`/`incomplete`.
 * - `unknown` requires detection = incomplete and score = null.
 * - A numeric score with incomplete detection is dropped to null.
 * Inherited state strings are never treated as evidence of preparation.
 */
function parseAssessment(record: Record<string, unknown>) {
  const detection = parseDetection(record["detection"]);
  const rawState = parseState(record["state"]);
  const rawScore =
    typeof record["score"] === "number" && Number.isFinite(record["score"])
      ? record["score"]
      : null;
  const rawReasons = Array.isArray(record["coverageReasons"])
    ? record["coverageReasons"].filter(
        (item): item is string => typeof item === "string",
      )
    : [];
  const isLegacyGapsFound = record["state"] === "gapsFound";

  let state: AssessmentState = "unknown";
  let finalDetection: DetectionResult = "incomplete";
  let score: number | null = null;
  let coverageReasons: string[] = rawReasons;

  if (rawState === "needs_attention" && (detection === "gaps_found" || isLegacyGapsFound)) {
    state = "needs_attention";
    finalDetection = "gaps_found";
    score = rawScore;
  } else if (
    rawState === "ready" &&
    detection === "no_gaps" &&
    rawScore === 1 &&
    rawReasons.length === 0
  ) {
    state = "ready";
    finalDetection = "no_gaps";
    score = 1;
  } else if (rawState === "unknown" && detection === "incomplete") {
    state = "unknown";
    finalDetection = "incomplete";
    score = null;
  }
  // Every other combination (legacy `ready` without detection, ready with
  // incomplete detection, needs_attention with no_gaps, unknown with a
  // numeric score, ready with reasons or score != 1) stays degraded to
  // unknown/incomplete with the numeric score dropped, never to ready.

  return {
    state,
    detection: finalDetection,
    ...(typeof record["evidenceClass"] === "string"
      ? { evidenceClass: record["evidenceClass"] }
      : {}),
    score,
    coverageReasons,
    computedAt: String(record["computedAt"] ?? ""),
    ruleVersion: String(record["ruleVersion"] ?? ""),
    coverage: parseCoverage(record["coverage"]),
  };
}

function parsePreFlight(value: unknown): PreFlightView | undefined {
  if (!isRecord(value)) return undefined;
  const s = value["status"];
  if (s !== "clear_to_code" && s !== "hold_conflicts" && s !== "hold_unreviewed_drift") {
    return undefined;
  }
  return {
    status: s,
    label: String(value["label"] ?? ""),
    headline: String(value["headline"] ?? ""),
    reasons: Array.isArray(value["reasons"])
      ? value["reasons"].filter((r): r is string => typeof r === "string")
      : [],
    conflictCount: typeof value["conflictCount"] === "number" ? value["conflictCount"] : 0,
    driftCount: typeof value["driftCount"] === "number" ? value["driftCount"] : 0,
    blockingGapCount: typeof value["blockingGapCount"] === "number" ? value["blockingGapCount"] : 0,
    suppressedCount: typeof value["suppressedCount"] === "number" ? value["suppressedCount"] : 0,
  };
}

function parseSyncProposals(value: unknown): ImplementationSyncProposalView[] {
  if (!Array.isArray(value)) return [];
  const out: ImplementationSyncProposalView[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const proposalId = typeof raw["proposalId"] === "string" ? raw["proposalId"] : "";
    const issueKey = typeof raw["issueKey"] === "string" ? raw["issueKey"] : "";
    const summary = typeof raw["implementationSummary"] === "string" ? raw["implementationSummary"] : "";
    if (!proposalId || !issueKey) continue;
    const fv = isRecord(raw["fileValidation"]) ? raw["fileValidation"] : {};
    const jp = isRecord(raw["jiraProposal"]) ? raw["jiraProposal"] : {};
    const cp = Array.isArray(raw["confluenceProposals"])
      ? raw["confluenceProposals"].filter(isRecord).map((p) => ({
          pageId: String(p["pageId"] ?? ""),
          sourceId: String(p["sourceId"] ?? ""),
          headingPath: Array.isArray(p["headingPath"])
            ? p["headingPath"].filter((h): h is string => typeof h === "string")
            : [],
          targetBlockHash: String(p["targetBlockHash"] ?? ""),
          currentText: String(p["currentText"] ?? ""),
          proposedReplacementText: String(p["proposedReplacementText"] ?? ""),
          evidenceIds: Array.isArray(p["evidenceIds"])
            ? p["evidenceIds"].filter((id): id is string => typeof id === "string")
            : [],
        })).filter((p) => p.pageId.length > 0 && p.targetBlockHash.length > 0)
      : [];
    out.push({
      proposalId,
      issueKey,
      createdAt: String(raw["createdAt"] ?? ""),
      requiresUserApproval: raw["requiresUserApproval"] !== false,
      autoApplied: raw["autoApplied"] === true,
      implementationSummary: summary,
      fileValidation: {
        indexAvailable: fv["indexAvailable"] === true,
        verifiedFiles: Array.isArray(fv["verifiedFiles"])
          ? fv["verifiedFiles"].filter(isRecord).map((f) => ({
              path: String(f["path"] ?? ""),
              symbols: Array.isArray(f["symbols"])
                ? f["symbols"].filter((sym): sym is string => typeof sym === "string")
                : [],
            })).filter((f) => f.path.length > 0)
          : [],
        unindexedFiles: Array.isArray(fv["unindexedFiles"])
          ? fv["unindexedFiles"].filter((u): u is string => typeof u === "string")
          : [],
        invalidPaths: Array.isArray(fv["invalidPaths"])
          ? fv["invalidPaths"].filter((u): u is string => typeof u === "string")
          : [],
      },
      jiraProposal: {
        issueKey: String(jp["issueKey"] ?? issueKey),
        proposedNote: String(jp["proposedNote"] ?? ""),
        proposedCriteria: Array.isArray(jp["proposedCriteria"])
          ? jp["proposedCriteria"].filter((c): c is string => typeof c === "string")
          : [],
        evidenceIds: Array.isArray(jp["evidenceIds"])
          ? jp["evidenceIds"].filter((id): id is string => typeof id === "string")
          : [],
      },
      confluenceProposals: cp,
    });
  }
  return out;
}

/** Validate the resolver response. Throws rather than render invented data. */
export function parseIssueContext(value: unknown): IssueContextView {
  if (!isRecord(value) || !Array.isArray(value["gaps"])) {
    throw new Error("The backend returned an unexpected response.");
  }
  const assessment = isRecord(value["assessment"]) ? value["assessment"] : null;
  const state = assessment?.["state"];
  const preFlight = parsePreFlight(value["preFlight"]);
  const contradictions = Array.isArray(value["contradictions"])
    ? value["contradictions"]
        .filter(isRecord)
        .map((item) => {
          const a = side(item["sourceA"]);
          const b = side(item["sourceB"]);
          if (a === null || b === null) return null;
          return {
            id: String(item["id"] ?? ""),
            subject: String(item["subject"] ?? ""),
            kind: String(item["kind"] ?? ""),
            sourceA: a,
            sourceB: b,
            reason: String(item["reason"] ?? ""),
          };
        })
        .filter((item): item is ContradictionView => item !== null)
    : [];
  const pendingSyncProposals = parseSyncProposals(value["pendingSyncProposals"]);

  return {
    issue: isRecord(value["issue"])
      ? {
          key: String(value["issue"]["key"] ?? ""),
          summary:
            typeof value["issue"]["summary"] === "string"
              ? (value["issue"]["summary"] as string)
              : null,
          url: String(value["issue"]["url"] ?? ""),
          updatedAt: String(value["issue"]["updatedAt"] ?? ""),
        }
      : null,
                assessment: assessment === null ? null : parseAssessment(assessment),
    gaps: value["gaps"].map(parseGap).filter((gap): gap is GapView => gap !== null),
    hiddenGapCount:
      typeof value["hiddenGapCount"] === "number" ? value["hiddenGapCount"] : 0,
    suppressedEvidenceCount:
      typeof value["suppressedEvidenceCount"] === "number"
        ? value["suppressedEvidenceCount"]
        : 0,
    coverage: parseCoverage(value["coverage"]),
    identityMode: "asUser",
    checkedAt: String(value["checkedAt"] ?? ""),
    lastCheckedAt:
      typeof value["lastCheckedAt"] === "string" ? value["lastCheckedAt"] : null,
    ...(typeof value["errorCode"] === "string" ? { errorCode: value["errorCode"] } : {}),
    ...(typeof value["httpStatus"] === "number" ? { httpStatus: value["httpStatus"] } : {}),
    ...(typeof value["degradedReason"] === "string"
      ? { degradedReason: value["degradedReason"] }
      : {}),
    descriptionState: value["descriptionState"] === "present" || value["descriptionState"] === "absent" || value["descriptionState"] === "unreadable" ? value["descriptionState"] : "absent",
    briefs: Array.isArray(value["briefs"]) ? (value["briefs"] as BriefView[]) : [],
    blastRadius: (value["blastRadius"] as BlastView | null | undefined) ?? null,
    temporalDrift: Array.isArray(value["temporalDrift"]) ? value["temporalDrift"] : [],
    profile: (value["profile"] as IssueContextView["profile"]) ?? null,
    profileView: parseProfileView(value["profileView"]),
    codeMatches: Array.isArray(value["codeMatches"])
      ? value["codeMatches"].filter(isRecord).map((item) => ({
          path: String(item["path"] ?? ""),
          score: typeof item["score"] === "number" ? item["score"] : 0,
          matchedTerms: Array.isArray(item["matchedTerms"])
            ? item["matchedTerms"].filter((term): term is string => typeof term === "string")
            : [],
          symbols: Array.isArray(item["symbols"])
            ? item["symbols"].filter((term): term is string => typeof term === "string")
            : [],
          ...(typeof item["description"] === "string" ? { description: item["description"] } : {}),
        })).filter((item) => item.path.length > 0)
      : [],
    ...(contradictions.length > 0 ? { contradictions } : {}),
    ...(preFlight !== undefined ? { preFlight } : {}),
    ...(pendingSyncProposals.length > 0 ? { pendingSyncProposals } : {}),
  };
}

function refList(value: unknown): Array<{ label: string; evidenceIds: string[] }> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord).map((item) => ({
    label: String(item["label"] ?? ""),
    evidenceIds: Array.isArray(item["evidenceIds"])
      ? item["evidenceIds"].filter((id): id is string => typeof id === "string")
      : [],
  }));
}

/** P1: render only a known view shape; anything else is not shown. */
export function parseProfileView(value: unknown): ProfileViewView | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value["kind"] === "startup-guide") {
    return {
      kind: "startup-guide",
      objective: String(value["objective"] ?? ""),
      readFirst: refList(value["readFirst"]),
      codeEntryPoints: Array.isArray(value["codeEntryPoints"])
        ? value["codeEntryPoints"].filter(isRecord).map((item) => ({
            path: String(item["path"] ?? ""),
            symbols: Array.isArray(item["symbols"])
              ? item["symbols"].filter((s): s is string => typeof s === "string")
              : [],
            matchedTerms: Array.isArray(item["matchedTerms"])
              ? item["matchedTerms"].filter((s): s is string => typeof s === "string")
              : [],
          })).filter((item) => item.path.length > 0)
        : [],
      checklist: Array.isArray(value["checklist"])
        ? value["checklist"].filter((item): item is string => typeof item === "string")
        : [],
    };
  }
  if (value["kind"] === "compact") {
    return {
      kind: "compact",
      normativeDiffs: refList(value["normativeDiffs"]),
      blockingDependencies: refList(value["blockingDependencies"]),
      temporalDrift: Array.isArray(value["temporalDrift"])
        ? value["temporalDrift"].filter((item): item is string => typeof item === "string")
        : [],
    };
  }
  if (value["kind"] === "coordination") {
    return {
      kind: "coordination",
      changedSources: Array.isArray(value["changedSources"])
        ? value["changedSources"].filter(isRecord).map((item) => ({
            sourceId: String(item["sourceId"] ?? ""),
            affectedRoles: Array.isArray(item["affectedRoles"])
              ? item["affectedRoles"].filter((s): s is string => typeof s === "string")
              : [],
            evidenceIds: Array.isArray(item["evidenceIds"])
              ? item["evidenceIds"].filter((s): s is string => typeof s === "string")
              : [],
          }))
        : [],
      affectedRoles: Array.isArray(value["affectedRoles"])
        ? value["affectedRoles"].filter((s): s is string => typeof s === "string")
        : [],
      withoutOwner: refList(value["withoutOwner"]),
      note: String(value["note"] ?? ""),
    };
  }
  return null;
}

export async function saveHumanProfile(input: Record<string, unknown>): Promise<{ ok: boolean }> {
  const result: unknown = await invoke("saveHumanProfile", input);
  return { ok: isRecord(result) && result["ok"] === true };
}

export async function fetchHumanProfile(): Promise<{
  activeRole?: string;
  familiarity?: string;
  density?: string;
  enabled?: boolean;
} | null> {
  const result: unknown = await invoke("getHumanProfile", {});
  return isRecord(result) ? (result as { activeRole?: string; familiarity?: string; density?: string; enabled?: boolean }) : null;
}

export async function saveCodeIndex(index: unknown): Promise<{ ok: boolean; modules?: number; dropped?: number; reason?: string }> {
  const result: unknown = await invoke("saveCodeIndex", { index });
  if (!isRecord(result)) {
    return { ok: false };
  }
  return {
    ok: result["ok"] === true,
    ...(typeof result["modules"] === "number" ? { modules: result["modules"] } : {}),
    ...(typeof result["dropped"] === "number" ? { dropped: result["dropped"] } : {}),
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
  };
}

export async function currentIssueKey(): Promise<string | null> {
  try {
    const context = (await view.getContext()) as {
      extension?: { issue?: { key?: string }; modal?: { issueKey?: string } };
    };
    return context.extension?.modal?.issueKey || context.extension?.issue?.key || null;
  } catch {
    return null;
  }
}

export async function currentModalView(): Promise<string | null> {
  try {
    const context = (await view.getContext()) as {
      extension?: { modal?: { modalView?: string } };
    };
    const modalView = context.extension?.modal?.modalView;
    return typeof modalView === "string" && modalView.length > 0 ? modalView : null;
  } catch {
    return null;
  }
}

export async function fetchIssueContext(issueKey: string): Promise<IssueContextView> {
  const result: unknown = await invoke("getIssueContext", { issueKey });
  return parseIssueContext(result);
}

// ---------------------------------------------------------------------------
// L8: hidden context, contradictions and approved remediation.
// ---------------------------------------------------------------------------

export interface DiscoveryEvidenceView {
  sourceId: string;
  blockHash: string;
  headingPath: string[];
}

export interface DiscoveryMatchView {
  sourceId: string;
  kind: string;
  title: string;
  url: string;
  score: number;
  matchedTerms: string[];
  evidence: DiscoveryEvidenceView[];
  evidenceClass?: string;
}

export interface ContradictionSideView {
  sourceId: string;
  blockHash: string;
  text: string;
  headingPath: string[];
}

export interface ContradictionView {
  id: string;
  subject: string;
  kind: string;
  sourceA: ContradictionSideView;
  sourceB: ContradictionSideView;
  reason: string;
}

export interface CommentDecisionView {
  id: string;
  issueKey: string;
  commentId: string;
  author: string | null;
  createdAt: string;
  issueUrl: string | null;
  sourceId: string;
  blockHash: string;
  text: string;
  subject: string;
  kind: "contradicts" | "extends";
  targetPageSourceId: string;
  targetPageId: string;
  targetBlockHash: string | null;
  targetHeadingPath: string[];
  targetText: string | null;
  evidenceIds: string[];
}

export interface DiscoveryView {
  issueKey: string;
  checkedAt: string;
  candidatesChecked: number;
  candidatesSkipped: number;
  discovery: DiscoveryMatchView[];
  contradictions: ContradictionView[];
  commentDecisions?: CommentDecisionView[];
  commentsRead?: number;
  degradedReason?: string;
}

export interface RemediationPreviewView {
  ok: boolean;
  reason?: string;
  preview?: string;
  result?: { operationKey?: string; payload?: unknown };
}

export interface RemediationResultView {
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
  preview?: string;
}

function side(value: unknown): ContradictionSideView | null {
  if (!isRecord(value) || typeof value["sourceId"] !== "string") {
    return null;
  }
  return {
    sourceId: value["sourceId"],
    blockHash: String(value["blockHash"] ?? ""),
    text: String(value["text"] ?? ""),
    headingPath: Array.isArray(value["headingPath"])
      ? value["headingPath"].filter((part): part is string => typeof part === "string")
      : [],
  };
}

/** Strict: a row without both verified sides is dropped, never guessed. */
export function parseDiscovery(value: unknown): DiscoveryView {
  if (!isRecord(value)) {
    throw new Error("The backend returned an unexpected discovery response.");
  }
  const discovery = Array.isArray(value["discovery"])
    ? value["discovery"].filter(isRecord).map((item) => ({
        sourceId: String(item["sourceId"] ?? ""),
        kind: String(item["kind"] ?? ""),
        title: String(item["title"] ?? ""),
        url: String(item["url"] ?? ""),
        score: typeof item["score"] === "number" ? item["score"] : 0,
        matchedTerms: Array.isArray(item["matchedTerms"])
          ? item["matchedTerms"].filter((term): term is string => typeof term === "string")
          : [],
        evidence: Array.isArray(item["evidence"])
          ? item["evidence"].filter(isRecord).map((hit) => ({
              sourceId: String(hit["sourceId"] ?? ""),
              blockHash: String(hit["blockHash"] ?? ""),
              headingPath: Array.isArray(hit["headingPath"])
                ? hit["headingPath"].filter((part): part is string => typeof part === "string")
                : [],
            }))
          : [],
        ...(typeof item["evidenceClass"] === "string"
          ? { evidenceClass: item["evidenceClass"] }
          : {}),
      }))
    : [];
  const contradictions = Array.isArray(value["contradictions"])
    ? value["contradictions"]
        .filter(isRecord)
        .map((item) => {
          const a = side(item["sourceA"]);
          const b = side(item["sourceB"]);
          if (a === null || b === null) {
            return null;
          }
          return {
            id: String(item["id"] ?? ""),
            subject: String(item["subject"] ?? ""),
            kind: String(item["kind"] ?? ""),
            sourceA: a,
            sourceB: b,
            reason: String(item["reason"] ?? ""),
          };
        })
        .filter((item): item is ContradictionView => item !== null)
    : [];
  const commentDecisions: CommentDecisionView[] = Array.isArray(value["commentDecisions"])
    ? value["commentDecisions"]
        .filter(isRecord)
        .map((item): CommentDecisionView | null => {
          const id = typeof item["id"] === "string" ? item["id"] : "";
          const targetPageId =
            typeof item["targetPageId"] === "string" ? item["targetPageId"] : "";
          if (!id || !targetPageId) {
            return null;
          }
          const kind = item["kind"] === "contradicts" ? "contradicts" : "extends";
          return {
            id,
            issueKey: String(item["issueKey"] ?? ""),
            commentId: String(item["commentId"] ?? ""),
            author: typeof item["author"] === "string" ? item["author"] : null,
            createdAt: String(item["createdAt"] ?? ""),
            issueUrl: typeof item["issueUrl"] === "string" ? item["issueUrl"] : null,
            sourceId: String(item["sourceId"] ?? ""),
            blockHash: String(item["blockHash"] ?? ""),
            text: String(item["text"] ?? ""),
            subject: String(item["subject"] ?? ""),
            kind,
            targetPageSourceId: String(item["targetPageSourceId"] ?? `page:${targetPageId}`),
            targetPageId,
            targetBlockHash:
              typeof item["targetBlockHash"] === "string" ? item["targetBlockHash"] : null,
            targetHeadingPath: Array.isArray(item["targetHeadingPath"])
              ? item["targetHeadingPath"].filter((h): h is string => typeof h === "string")
              : [],
            targetText: typeof item["targetText"] === "string" ? item["targetText"] : null,
            evidenceIds: Array.isArray(item["evidenceIds"])
              ? item["evidenceIds"].filter((ev): ev is string => typeof ev === "string")
              : [],
          };
        })
        .filter((item): item is CommentDecisionView => item !== null)
    : [];
  const commentsRead =
    typeof value["commentsRead"] === "number" ? value["commentsRead"] : 0;
  return {
    issueKey: String(value["issueKey"] ?? ""),
    checkedAt: String(value["checkedAt"] ?? ""),
    candidatesChecked:
      typeof value["candidatesChecked"] === "number" ? value["candidatesChecked"] : 0,
    candidatesSkipped:
      typeof value["candidatesSkipped"] === "number" ? value["candidatesSkipped"] : 0,
    discovery,
    contradictions,
    commentDecisions,
    commentsRead,
    ...(typeof value["degradedReason"] === "string"
      ? { degradedReason: value["degradedReason"] }
      : {}),
  };
}

export async function fetchDiscovery(issueKey: string): Promise<DiscoveryView> {
  const result: unknown = await invoke("getDiscovery", { issueKey });
  return parseDiscovery(result);
}

export async function previewRemediation(
  input: Record<string, unknown>,
): Promise<RemediationPreviewView> {
  const result: unknown = await invoke("previewRemediation", input);
  if (!isRecord(result)) {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }
  return {
    ok: result["ok"] === true,
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
    ...(typeof result["preview"] === "string" ? { preview: result["preview"] } : {}),
    ...(isRecord(result["result"])
      ? { result: result["result"] as RemediationPreviewView["result"] }
      : {}),
  };
}

export async function applyRemediation(
  input: Record<string, unknown>,
): Promise<RemediationResultView> {
  const result: unknown = await invoke("applyRemediation", input);
  if (!isRecord(result)) {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }
  return {
    ok: result["ok"] === true,
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
    ...(result["idempotent"] === true ? { idempotent: true } : {}),
    ...(typeof result["preview"] === "string" ? { preview: result["preview"] } : {}),
  };
}

export interface DirectEditResultView {
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
  preview?: string;
  diffMode?: "words" | "lines";
  diffSegments?: TextDiffSegmentView[];
  versionNumber?: number;
}

function parseDirectEditResult(result: unknown): DirectEditResultView {
  if (!isRecord(result)) {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }
  const diffSegments = Array.isArray(result["diffSegments"])
    ? result["diffSegments"]
        .filter(isRecord)
        .map((s): TextDiffSegmentView | null => {
          const status = s["status"];
          if (
            (status === "added" || status === "removed" || status === "unchanged") &&
            typeof s["value"] === "string"
          ) {
            return { status, value: s["value"] };
          }
          return null;
        })
        .filter((s): s is TextDiffSegmentView => s !== null)
    : undefined;
  return {
    ok: result["ok"] === true,
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
    ...(result["idempotent"] === true ? { idempotent: true } : {}),
    ...(typeof result["preview"] === "string" ? { preview: result["preview"] } : {}),
    ...(result["diffMode"] === "lines" || result["diffMode"] === "words"
      ? { diffMode: result["diffMode"] }
      : {}),
    ...(diffSegments && diffSegments.length > 0 ? { diffSegments } : {}),
    ...(typeof result["versionNumber"] === "number"
      ? { versionNumber: result["versionNumber"] }
      : {}),
  };
}

export async function previewAcceptanceCriteriaSync(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("previewAcceptanceCriteriaSync", input));
}

export async function applyAcceptanceCriteriaSync(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("applyAcceptanceCriteriaSync", input));
}

export async function previewConfluenceSectionPatch(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("previewConfluenceSectionPatch", input));
}

export async function applyConfluenceSectionPatch(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("applyConfluenceSectionPatch", input));
}

export async function dismissImplementationSyncProposal(
  issueKey: string,
  proposalId: string,
): Promise<{ ok: boolean }> {
  const result: unknown = await invoke("dismissImplementationSyncProposal", { issueKey, proposalId });
  return { ok: isRecord(result) && result["ok"] === true };
}

export async function previewPromoteComment(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("previewPromoteComment", input));
}

export async function applyPromoteComment(
  input: Record<string, unknown>,
): Promise<DirectEditResultView> {
  return parseDirectEditResult(await invoke("applyPromoteComment", input));
}

export interface BatchSyncPreviewItemView {
  issueKey: string;
  status: "ready" | "skipped";
  reason?: string;
  preview?: string;
  diffMode?: "words" | "lines";
  diffSegments?: TextDiffSegmentView[];
}

export interface BatchSyncPreviewView {
  ok: boolean;
  reason?: string;
  sourceId: string;
  checkedAt: string;
  items: BatchSyncPreviewItemView[];
  suppressedCount: number;
}

export interface BatchSyncResultView {
  ok: boolean;
  reason?: string;
  sourceId: string;
  results: Array<{ issueKey: string; ok: boolean; reason?: string; idempotent?: boolean }>;
  updated: number;
  skipped: number;
  suppressedCount: number;
}

export async function previewBatchSync(sourceId: string): Promise<BatchSyncPreviewView> {
  const result: unknown = await invoke("previewBatchSyncImpactedIssues", { sourceId });
  if (!isRecord(result)) {
    return { ok: false, reason: "INVALID_RESPONSE", sourceId, checkedAt: "", items: [], suppressedCount: 0 };
  }
  const items: BatchSyncPreviewItemView[] = Array.isArray(result["items"])
    ? result["items"]
        .filter(isRecord)
        .map((item): BatchSyncPreviewItemView => {
          const parsed = parseDirectEditResult(item);
          return {
            issueKey: String(item["issueKey"] ?? ""),
            status: item["status"] === "ready" ? "ready" : "skipped",
            ...(typeof item["reason"] === "string" ? { reason: item["reason"] } : {}),
            ...(parsed.preview !== undefined ? { preview: parsed.preview } : {}),
            ...(parsed.diffMode !== undefined ? { diffMode: parsed.diffMode } : {}),
            ...(parsed.diffSegments !== undefined ? { diffSegments: parsed.diffSegments } : {}),
          };
        })
        .filter((item) => item.issueKey.length > 0)
    : [];
  return {
    ok: result["ok"] === true,
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
    sourceId: String(result["sourceId"] ?? sourceId),
    checkedAt: String(result["checkedAt"] ?? ""),
    items,
    suppressedCount: typeof result["suppressedCount"] === "number" ? result["suppressedCount"] : 0,
  };
}

export async function applyBatchSync(
  sourceId: string,
  issueKeys: string[],
): Promise<BatchSyncResultView> {
  const result: unknown = await invoke("applyBatchSyncImpactedIssues", {
    sourceId,
    approved: true,
    issueKeys,
  });
  if (!isRecord(result)) {
    return {
      ok: false,
      reason: "INVALID_RESPONSE",
      sourceId,
      results: [],
      updated: 0,
      skipped: 0,
      suppressedCount: 0,
    };
  }
  return {
    ok: result["ok"] === true,
    ...(typeof result["reason"] === "string" ? { reason: result["reason"] } : {}),
    sourceId: String(result["sourceId"] ?? sourceId),
    results: Array.isArray(result["results"])
      ? result["results"].filter(isRecord).map((r) => ({
          issueKey: String(r["issueKey"] ?? ""),
          ok: r["ok"] === true,
          ...(typeof r["reason"] === "string" ? { reason: r["reason"] } : {}),
          ...(r["idempotent"] === true ? { idempotent: true } : {}),
        }))
      : [],
    updated: typeof result["updated"] === "number" ? result["updated"] : 0,
    skipped: typeof result["skipped"] === "number" ? result["skipped"] : 0,
    suppressedCount: typeof result["suppressedCount"] === "number" ? result["suppressedCount"] : 0,
  };
}

export interface RecoveryStatusView {
  storageOk: boolean;
  dlqPending: number;
  dlqExhausted: number;
  checkedAt: string;
}

export interface TeamRadarSummaryView {
  checkedAt: string;
  perspective?: string | null;
  suppressedCount: number;
  projects: Array<{
    projectKey: string;
    readyCount: number;
    atRiskCount: number;
    driftedCount: number;
    contradictionCount: number;
    bottleneck?: { accountId: string; downstreamCount: number } | null;
    coordinationGaps: TeamRadarCoordinationGapView[];
  }>;
  persons: Array<{ accountId: string; assignedCount: number; downstreamCount: number; driftedCount: number; blockedCount: number; coordinationGapCount: number }>;
  coordinationGaps: TeamRadarCoordinationGapView[];
  truncatedEdges?: boolean;
}

interface TeamRadarCoordinationGapView { issueKey: string; kind: string; reason: string; evidenceIds: string[]; sourceId?: string }

function parseTeamRadar(value: unknown): TeamRadarSummaryView | null {
  if (!isRecord(value)) return null;
  return {
    checkedAt: String(value["checkedAt"] ?? ""),
    ...(typeof value["perspective"] === "string" ? { perspective: value["perspective"] } : {}),
    suppressedCount: typeof value["suppressedCount"] === "number" ? value["suppressedCount"] : 0,
    projects: Array.isArray(value["projects"])
      ? value["projects"].filter(isRecord).map((item) => ({
          projectKey: String(item["projectKey"] ?? ""),
          readyCount: typeof item["readyCount"] === "number" ? item["readyCount"] : 0,
          atRiskCount: typeof item["atRiskCount"] === "number" ? item["atRiskCount"] : 0,
          driftedCount: typeof item["driftedCount"] === "number" ? item["driftedCount"] : 0,
          contradictionCount: typeof item["contradictionCount"] === "number" ? item["contradictionCount"] : 0,
          bottleneck: isRecord(item["bottleneck"]) ? { accountId: String(item["bottleneck"]["accountId"] ?? ""), downstreamCount: typeof item["bottleneck"]["downstreamCount"] === "number" ? item["bottleneck"]["downstreamCount"] : 0 } : null,
          coordinationGaps: Array.isArray(item["coordinationGaps"])
            ? item["coordinationGaps"].filter(isRecord).map((gap) => ({
                issueKey: String(gap["issueKey"] ?? ""),
                kind: String(gap["kind"] ?? ""),
                reason: String(gap["reason"] ?? ""),
                evidenceIds: Array.isArray(gap["evidenceIds"])
                  ? gap["evidenceIds"].filter((id): id is string => typeof id === "string")
                  : [],
                ...(typeof gap["sourceId"] === "string" ? { sourceId: gap["sourceId"] } : {}),
              }))
            : [],
        }))
      : [],
    persons: Array.isArray(value["persons"])
      ? value["persons"].filter(isRecord).map((p) => ({
          accountId: String(p["accountId"] ?? ""),
          assignedCount: typeof p["assignedCount"] === "number" ? p["assignedCount"] : 0,
          downstreamCount: typeof p["downstreamCount"] === "number" ? p["downstreamCount"] : 0,
          driftedCount: typeof p["driftedCount"] === "number" ? p["driftedCount"] : 0,
          blockedCount: typeof p["blockedCount"] === "number" ? p["blockedCount"] : 0,
          coordinationGapCount: typeof p["coordinationGapCount"] === "number" ? p["coordinationGapCount"] : 0,
        }))
      : [],
    coordinationGaps: Array.isArray(value["coordinationGaps"])
      ? value["coordinationGaps"].filter(isRecord).map((gap) => ({
          issueKey: String(gap["issueKey"] ?? ""),
          kind: String(gap["kind"] ?? ""),
          reason: String(gap["reason"] ?? ""),
          evidenceIds: Array.isArray(gap["evidenceIds"])
            ? gap["evidenceIds"].filter((id): id is string => typeof id === "string")
            : [],
          ...(typeof gap["sourceId"] === "string" ? { sourceId: gap["sourceId"] } : {}),
        }))
      : [],
    ...(typeof value["truncatedEdges"] === "boolean" ? { truncatedEdges: value["truncatedEdges"] } : {}),
  };
}

export async function fetchTeamRadar(role?: string): Promise<TeamRadarSummaryView> {
  const result: unknown = await invoke("getTeamRadar", role ? { role } : {});
  return parseTeamRadar(result) ?? { checkedAt: "", perspective: null, suppressedCount: 0, projects: [], persons: [], coordinationGaps: [], truncatedEdges: false };
}

/** L6: counts only. A failed call is reported as unknown storage, never as OK. */
export async function fetchRecoveryStatus(): Promise<RecoveryStatusView> {
  const result: unknown = await invoke("getRecoveryStatus", {});
  if (!isRecord(result)) {
    return { storageOk: false, dlqPending: 0, dlqExhausted: 0, checkedAt: "" };
  }
  const count = (key: string): number => {
    const raw = result[key];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : 0;
  };
  return {
    storageOk: result["storageOk"] === true,
    dlqPending: count("dlqPending"),
    dlqExhausted: count("dlqExhausted"),
    checkedAt: typeof result["checkedAt"] === "string" ? result["checkedAt"] : "",
  };
}
