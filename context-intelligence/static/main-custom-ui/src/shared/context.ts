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
  section?: { sectionId: string; headingPath: string[]; changeKind: string };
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

/** Validate the resolver response. Throws rather than render invented data. */
export function parseIssueContext(value: unknown): IssueContextView {
  if (!isRecord(value) || !Array.isArray(value["gaps"])) {
    throw new Error("The backend returned an unexpected response.");
  }
  const assessment = isRecord(value["assessment"]) ? value["assessment"] : null;
  const state = assessment?.["state"];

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
  };
}

export async function currentIssueKey(): Promise<string | null> {
  try {
    const context = (await view.getContext()) as {
      extension?: { issue?: { key?: string } };
    };
    return context.extension?.issue?.key ?? null;
  } catch {
    return null;
  }
}

export async function fetchIssueContext(issueKey: string): Promise<IssueContextView> {
  const result: unknown = await invoke("getIssueContext", { issueKey });
  return parseIssueContext(result);
}

export interface RecoveryStatusView {
  storageOk: boolean;
  dlqPending: number;
  dlqExhausted: number;
  checkedAt: string;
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
