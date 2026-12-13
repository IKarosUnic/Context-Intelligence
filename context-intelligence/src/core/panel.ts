/**
 * Delivery assembly for the issue panel (steps 2.2–2.5, rules P3/P11).
 *
 * A stored gap is a candidate. It reaches the UI only if every evidence source
 * was verified by this user in this request. The rest are counted, never shown.
 *
 * Step 2.6 adds three honest fields: the previous check time, a count of the
 * evidence items that were suppressed, and a machine code for a degraded
 * answer. The code keeps our own refusal apart from an upstream status.
 */

import { assessFrom, evidenceFromRecord, hasUsefulContent } from "./rules";
import {
  evaluatePreFlight,
  type ImplementationSyncProposal,
  type PreFlightResult,
} from "./impact";
import type { NormativeContradiction } from "./contradictions";
import type { DescriptionState } from "./ingest";
import type { ContextBrief } from "./relevance";
import type { HumanProfile, ProfileView } from "./humanContext";
import type { CodeMatch } from "./codeContext";
import type { BlastRadius } from "./propagation";
import type { LinkLiteralTelemetry } from "./linkLabels";
import type { ReasonCode } from "./authz";
import type {
  Assessment,
  AssessmentCoverage,
  ContextGap,
  EvidenceRef,
  GapType,
  Severity,
  SourceRecord,
} from "./types";

export interface PanelGap {
  id: string;
  gapType: GapType;
  severity: Severity;
  explanation: string;
  ruleId: string;
  ruleVersion: string;
  detectedAt: string;
  evidence: EvidenceRef[];
  /** Certainty class of the finding (decision N1). Absent on legacy rows. */
  evidenceClass?: string;
  /** L6: verified block evidence (`sourceId#blockHash`), no record behind it. */
  blockEvidenceIds?: string[];
  /** L6: structural section that produced a requirementChange gap. */
  section?: {
    sectionId: string;
    headingPath: string[];
    changeKind: string;
    blockDiffs?: import("./adfDiff").BlockDiffDetail[];
  };
}

export interface IssueContextResponse {
  issue: { key: string; summary: string | null; url: string; updatedAt: string } | null;
  assessment: Assessment | null;
  gaps: PanelGap[];
  /** Gaps not shown because their evidence was not verified in this request. */
  hiddenGapCount: number;
  /** Evidence items dropped for the same reason. */
  suppressedEvidenceCount: number;
  coverage: AssessmentCoverage;
  identityMode: "asUser";
  checkedAt: string;
  /** Previous stored check for this issue, if any. */
  lastCheckedAt: string | null;
  /** Our own code for a degraded answer. Absent on success. */
  errorCode?: ReasonCode;
  /** HTTP equivalent of `errorCode`, for a future HTTP surface. */
  httpStatus?: 403 | 404 | 503;
  degradedReason?: string;
  descriptionState?: DescriptionState;
  briefs?: ContextBrief[];
  blastRadius?: BlastRadius | null;
  temporalDrift?: unknown[];
  profile?: HumanProfile | null;
  /** P1: the practical view for the active profile. */
  profileView?: ProfileView | null;
  /** P1: indexed code modules that match this issue, never an invented path. */
  codeMatches?: CodeMatch[];
  linkTelemetry?: LinkLiteralTelemetry[];
  evidenceVerifiedMode?: "asUser";
  /** P3+: verified normative contradictions among readable sources. */
  contradictions?: NormativeContradiction[];
  /** P3+: pre-flight gate before coding (`clear_to_code` vs `hold_*`). */
  preFlight?: PreFlightResult;
  /** P3+: pending post-code implementation sync proposals awaiting user approval. */
  pendingSyncProposals?: ImplementationSyncProposal[];
}

export interface BuildIssueContextInput {
  issue: SourceRecord | null;
  pages: SourceRecord[];
  gaps: ContextGap[];
  coverage: AssessmentCoverage;
  /** Source ids this user proved readable in this request (P11). */
  verifiedSourceIds: ReadonlySet<string>;
  checkedAt: string;
  cloudId: string;
  lastCheckedAt?: string | null;
  degradedReason?: string;
  errorCode?: ReasonCode;
  httpStatus?: 403 | 404 | 503;
  /** True when remote-link discovery failed in this request. */
  discoveryFailed?: boolean;
  /** True when the issue description was requested but absent from the read. */
  descriptionUnavailable?: boolean;
  descriptionState?: DescriptionState;
  briefs?: ContextBrief[];
  blastRadius?: BlastRadius | null;
  temporalDrift?: unknown[];
  profile?: HumanProfile | null;
  profileView?: ProfileView | null;
  codeMatches?: CodeMatch[];
  linkTelemetry?: LinkLiteralTelemetry[];
  contradictions?: NormativeContradiction[];
  pendingSyncProposals?: ImplementationSyncProposal[];
  /** True when this request carried the `ci:needs-spec` label. */
  needsSpec?: boolean;
}

export function buildIssueContextResponse(input: BuildIssueContextInput): IssueContextResponse {
  const base: Pick<
    IssueContextResponse,
    "identityMode" | "checkedAt" | "lastCheckedAt"
  > = {
    identityMode: "asUser",
    checkedAt: input.checkedAt,
    lastCheckedAt: input.lastCheckedAt ?? null,
  };

  if (input.issue === null) {
    const preFlight = evaluatePreFlight({
      assessment: null,
      gaps: [],
      contradictions: [],
      temporalDriftCount: 0,
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
    });
    return {
      ...base,
      issue: null,
      assessment: null,
      gaps: [],
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
      coverage: input.coverage,
      descriptionState: input.descriptionState ?? "absent",
      briefs: input.briefs ?? [],
      blastRadius: input.blastRadius ?? null,
      temporalDrift: input.temporalDrift ?? [],
      profile: input.profile ?? null,
      profileView: input.profileView ?? null,
      codeMatches: input.codeMatches ?? [],
      linkTelemetry: input.linkTelemetry ?? [],
      evidenceVerifiedMode: "asUser",
      contradictions: [],
      preFlight,
      pendingSyncProposals: [],
      ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
      ...(input.httpStatus === undefined ? {} : { httpStatus: input.httpStatus }),
      ...(input.degradedReason === undefined ? {} : { degradedReason: input.degradedReason }),
    };
  }

  const records = new Map<string, SourceRecord>();
  records.set(input.issue.id, input.issue);
  for (const page of input.pages) {
    records.set(page.id, page);
  }

  const visible: PanelGap[] = [];
  let hidden = 0;
  let suppressedEvidence = 0;

  for (const gap of input.gaps) {
    if (gap.resolvedAt !== undefined || gap.supersededById !== undefined) {
      continue;
    }
    // L1-B: a non-confirmed gap (e.g. closedDependency requires_human_validation)
    // is never shown as a finding, even if its ids were somehow verified. It
    // stays hidden and counted below and blocks ready via hasHiddenGaps.
    const isConfirmed =
      gap.evidenceClass === "confirmed" ||
      (gap.evidenceClass === undefined && gap.ruleId !== "closedDependency");
    // L6: a section gap cites `sourceId#blockHash`. The block has no record of
    // its own; it is verified when the page it belongs to was read as the user.
    const evidence: EvidenceRef[] = [];
    const blockEvidenceIds: string[] = [];
    let fullyVerified = true;
    for (const id of gap.evidenceIds) {
      const record = records.get(id);
      if (record !== undefined) {
        if (!input.verifiedSourceIds.has(id)) {
          fullyVerified = false;
          continue;
        }
        evidence.push(evidenceFromRecord(record));
        continue;
      }
      const hashAt = id.indexOf("#");
      const baseId = hashAt > 0 ? id.slice(0, hashAt) : null;
      if (baseId !== null && input.verifiedSourceIds.has(baseId)) {
        blockEvidenceIds.push(id);
        continue;
      }
      fullyVerified = false;
    }

    if (
      !isConfirmed ||
      !fullyVerified ||
      (evidence.length === 0 && blockEvidenceIds.length === 0)
    ) {
      hidden += 1;
      suppressedEvidence += gap.evidenceIds.length;
      continue;
    }

    visible.push({
      id: gap.id,
      gapType: gap.gapType,
      severity: gap.severity,
      explanation: gap.explanation,
      ruleId: gap.ruleId,
      ruleVersion: gap.ruleVersion,
      detectedAt: gap.detectedAt,
      evidence,
      ...(gap.evidenceClass === undefined ? {} : { evidenceClass: gap.evidenceClass }),
      ...(blockEvidenceIds.length === 0 ? {} : { blockEvidenceIds }),
      ...(gap.sectionId === undefined || gap.headingPath === undefined || gap.changeKind === undefined
        ? {}
        : {
            section: {
              sectionId: gap.sectionId,
              headingPath: [...gap.headingPath],
              changeKind: gap.changeKind,
              ...(gap.blockDiffs && gap.blockDiffs.length > 0
                ? { blockDiffs: gap.blockDiffs }
                : {}),
            },
          }),
    });
  }

  const expectedEvidencePresent =
    input.needsSpec !== true ||
    input.pages.some((page) => hasUsefulContent(page));

  const verifiedContradictions: NormativeContradiction[] = [];
  for (const c of input.contradictions ?? []) {
    if (
      input.verifiedSourceIds.has(c.sourceA.sourceId) &&
      input.verifiedSourceIds.has(c.sourceB.sourceId)
    ) {
      verifiedContradictions.push(c);
    } else {
      hidden += 1;
      suppressedEvidence += 2;
    }
  }

  const visibleGaps = input.gaps.filter((gap) => visible.some((item) => item.id === gap.id));
  const assessment = assessFrom({
    workItemId: input.issue.id,
    cloudId: input.cloudId,
    gaps: visibleGaps,
    coverage: input.coverage,
    computedAt: input.checkedAt,
    expectedEvidencePresent,
    hasHiddenGaps: hidden > 0,
    discoveryFailed: input.discoveryFailed === true,
    descriptionUnavailable: input.descriptionUnavailable === true || (input.descriptionState !== undefined && input.descriptionState !== "present"),
  });

  const preFlight = evaluatePreFlight({
    assessment,
    gaps: visibleGaps,
    contradictions: verifiedContradictions,
    temporalDriftCount: Array.isArray(input.temporalDrift) ? input.temporalDrift.length : 0,
    hiddenGapCount: hidden,
    suppressedEvidenceCount: suppressedEvidence,
  });

  return {
    ...base,
    issue: {
      key: input.issue.sourceId,
      summary: input.issue.title,
      url: input.issue.url,
      updatedAt: input.issue.sourceUpdatedAt,
    },
    assessment,
    gaps: visible,
    hiddenGapCount: hidden,
    suppressedEvidenceCount: suppressedEvidence,
    coverage: input.coverage,
    descriptionState: input.descriptionState ?? "present",
    briefs: input.briefs ?? [],
    blastRadius: input.blastRadius ?? null,
    temporalDrift: input.temporalDrift ?? [],
    profile: input.profile ?? null,
    profileView: input.profileView ?? null,
    codeMatches: input.codeMatches ?? [],
    linkTelemetry: input.linkTelemetry ?? [],
    evidenceVerifiedMode: "asUser",
    contradictions: verifiedContradictions,
    preFlight,
    pendingSyncProposals: input.pendingSyncProposals ?? [],
    ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
    ...(input.httpStatus === undefined ? {} : { httpStatus: input.httpStatus }),
    ...(input.degradedReason === undefined ? {} : { degradedReason: input.degradedReason }),
  };
}

export interface DegradedOptions {
  code?: ReasonCode;
  httpStatus?: 403 | 404 | 503;
  lastCheckedAt?: string | null;
}

/**
 * A response that claims nothing. No issue, no assessment, no gap, no id.
 * `coverage.pagesUnreadable` is 1 so the UI cannot read it as success.
 */
export function degradedResponse(
  checkedAt: string,
  reason: string,
  options: DegradedOptions = {},
): IssueContextResponse {
  return {
    issue: null,
    assessment: null,
    gaps: [],
    hiddenGapCount: 0,
    suppressedEvidenceCount: 0,
        coverage: {
      issueRead: 0,
      pagesWithContent: 0,
      pagesEmpty: 0,
      pagesBodyUnavailable: 0,
      pagesNotFound: 0,
      pagesForbidden: 0,
      pagesUnreadable: 1,
      pagesNotChecked: 0,
      linksTruncated: false,
      pagesTruncated: false,
      truncated: false,
    },
    identityMode: "asUser",
    checkedAt,
    lastCheckedAt: options.lastCheckedAt ?? null,
    preFlight: evaluatePreFlight({
      assessment: null,
      gaps: [],
      contradictions: [],
      temporalDriftCount: 0,
      hiddenGapCount: 0,
      suppressedEvidenceCount: 0,
    }),
    contradictions: [],
    pendingSyncProposals: [],
    ...(options.code === undefined ? {} : { errorCode: options.code }),
    ...(options.httpStatus === undefined ? {} : { httpStatus: options.httpStatus }),
    degradedReason: reason,
    descriptionState: "absent", briefs: [], blastRadius: null, temporalDrift: [], profile: null, linkTelemetry: [], evidenceVerifiedMode: "asUser",
  };
}
