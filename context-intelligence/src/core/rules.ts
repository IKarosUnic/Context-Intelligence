/**
 * Deterministic gap rules v1 (step 2.5) and the assessment they feed.
 *
 * Pure: no HTTP, no storage, no clock. `detectedAt` comes from the caller, and
 * all comparisons use source timestamps. A rule never invents evidence: a gap
 * without evidence ids is not produced at all.
 */

import { sha256Hex } from "./sha256";
import { toExplanation } from "./text";
import { millisBetween } from "./hooks";
import { POLICY_V1 } from "./policy";
import type { IssueLinkRef } from "./ingest";
import { sectionEvidenceIds, type SectionChange } from "./adfDiff";
import type { EvidenceClass } from "./types";
import type {
  Assessment,
  AssessmentCoverage,
  ContextGap,
  CoverageReason,
  EvidenceRef,
  GapType,
  PageAccess,
  Severity,
  SourceRecord,
} from "./types";

export interface RulePage {
  record: SourceRecord;
  /**
   * Outcome of this request's read. Only `readable` can support a gap.
   * `forbidden` and `unavailable` are silent: no gap, no id, no title.
   */
  access: PageAccess;
}

export interface RuleContext {
  issue: SourceRecord;
  labels: string[];
  issueType: string | null;
  /** Page ids the issue points to (description links and remote links). */
  pageRefs: Array<{ pageId: string; url: string }>;
  pages: RulePage[];
  linkedIssues: IssueLinkRef[];
  detectedAt: string;
}

/** Rules whose sole subject is a document, so a page or link change can move them. */
export const DOCUMENT_RULE_IDS = ["outdatedDocument", "brokenLink"] as const;
const DOCUMENT_RULES = new Set<string>(DOCUMENT_RULE_IDS);

export function isDocumentRule(ruleId: string): boolean {
  return DOCUMENT_RULES.has(ruleId);
}

const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

function gapId(workItemId: string, ruleId: string, evidenceIds: string[]): string {
  const fingerprint = sha256Hex([...evidenceIds].sort().join("|")).slice(0, 12);
  return `gap:${workItemId}:${ruleId}:${fingerprint}`;
}

function makeGap(input: {
  cloudId: string;
  workItemId: string;
  gapType: GapType;
  severity: Severity;
  ruleId: string;
  evidenceIds: string[];
  explanation: string;
  detectedAt: string;
  evidenceClass?: EvidenceClass;
}): ContextGap | null {
  if (input.evidenceIds.length === 0) {
    return null;
  }
  return {
    id: gapId(input.workItemId, input.ruleId, input.evidenceIds),
    cloudId: input.cloudId,
    workItemId: input.workItemId,
    gapType: input.gapType,
    severity: input.severity,
    evidenceIds: input.evidenceIds,
    // N1/L1-B: `confirmed` only when the producer could verify every
    // evidence item as the user. closedDependency cannot (the linked issue
    // was never read as the user), so it passes requires_human_validation.
    evidenceClass: input.evidenceClass ?? "confirmed",
    ruleId: input.ruleId,
    ruleVersion: POLICY_V1.ruleVersion,
    explanation: toExplanation(input.explanation).value,
    detectedAt: input.detectedAt,
  };
}

/** Page is newer than the issue by at least the threshold. */
function outdatedGaps(ctx: RuleContext): ContextGap[] {
  const gaps: ContextGap[] = [];
  const workItemId = ctx.issue.id;

  for (const page of ctx.pages) {
    if (page.access !== "readable") {
      continue;
    }
    const gap = outdatedDocumentGap(ctx.issue, page.record, ctx.detectedAt);
    if (gap !== null) {
      gaps.push(gap);
    }
  }
  return gaps;
}

/**
 * One document-based gap, with no reference to a request.
 * Used by the panel rules and by trigger-driven propagation, so both paths give
 * the same id and the same explanation for the same evidence.
 */
export function outdatedDocumentGap(
  issue: SourceRecord,
  document: SourceRecord,
  detectedAt: string,
): ContextGap | null {
  if (document.kind !== "confluencePage" || document.deleted) {
    return null;
  }
  if (document.bodyState !== "present") {
    return null;
  }
  // An empty page has no content to be out of date against. It is reported
  // through coverage (`page_empty`), not as a stale document. Legacy pages
  // without `hasContent` keep the old behaviour until they are re-read.
  if (document.hasContent === false) {
    return null;
  }
  const delta = millisBetween(issue.sourceUpdatedAt, document.sourceUpdatedAt);
  if (delta === null || delta < POLICY_V1.staleDocumentThresholdMs) {
    return null;
  }
  const version =
    document.snapshotVersion === null ? "unknown version" : `v${document.snapshotVersion}`;
  return makeGap({
    cloudId: issue.cloudId,
    workItemId: issue.id,
    gapType: "outdatedDocument",
    severity: "medium",
    ruleId: "outdatedDocument",
    evidenceIds: [document.id, issue.id],
    explanation:
      `The linked page "${document.title ?? document.id}" is on ${version}, updated ${document.sourceUpdatedAt}. ` +
      `The issue was last updated ${issue.sourceUpdatedAt}. Check that the issue still matches the page.`,
    detectedAt,
  });
}

/**
 * A page with useful content: the body is present **and** its converted text
 * is non-empty after normalisation (decisions D7, and the content half of
 * `missingDocument`). A legacy stored page without `hasContent` is never
 * treated as with-content: unknown content is not content.
 *
 * Audit-compatibility note: Phase A keeps the field optional so that rows
 * written before this change still parse. `undefined` means "not known".
 */
export function hasUsefulContent(record: SourceRecord): boolean {
  return record.bodyState === "present" && record.hasContent === true;
}

function missingDocumentGaps(ctx: RuleContext): ContextGap[] {
  if (!ctx.labels.includes(POLICY_V1.needsSpecLabel)) {
    return [];
  }
  if (ctx.pages.some((page) => page.access === "readable" && hasUsefulContent(page.record))) {
    return [];
  }
  if (ctx.pages.length === 0 && ctx.pageRefs.length === 0) {
    return makeDocumentGap(ctx);
  }
  // A readable page exists but has no useful content (empty text, no body,
  // or legacy content unknown). Phase A does not turn that into a
  // `missingDocument` gap: the page is linked, so "no page" would be false.
  // Coverage (`page_empty` / `page_body_unavailable`) blocks `ready`.
  return [];
}

function makeDocumentGap(ctx: RuleContext): ContextGap[] {
  const gap = makeGap({
    cloudId: ctx.issue.cloudId,
    workItemId: ctx.issue.id,
    gapType: "missingDocument",
    severity: "high",
    ruleId: "missingDocument",
    evidenceIds: [ctx.issue.id],
    explanation:
      `This issue is marked ${POLICY_V1.needsSpecLabel} but no Confluence page is linked to it. ` +
      "Link the specification page, or remove the label.",
    detectedAt: ctx.detectedAt,
  });
  return gap === null ? [] : [gap];
}

function brokenLinkGaps(ctx: RuleContext): ContextGap[] {
  // A placeholder for a 404 is in `pages` so the rule can see the answer; it
  // must not count as a successful read.
  const fetched = new Set(
    ctx.pages.filter((page) => page.access === "readable").map((page) => page.record.sourceId),
  );
  /** Only a confirmed 404 is a broken link. A 403 or a timeout says nothing. */
  const missing = new Set(
    ctx.pages.filter((page) => page.access === "notFound").map((page) => page.record.sourceId),
  );
  const gaps: ContextGap[] = [];
  for (const ref of ctx.pageRefs) {
    if (fetched.has(ref.pageId) || !missing.has(ref.pageId)) {
      continue;
    }
    const gap = makeGap({
      cloudId: ctx.issue.cloudId,
      workItemId: ctx.issue.id,
      gapType: "missingDocument",
      severity: "medium",
      ruleId: "brokenLink",
      evidenceIds: [ctx.issue.id],
      explanation:
        `The issue links to a Confluence page that no longer exists (page id ${ref.pageId}). ` +
        "Remove the link, or point it to the current page.",
      detectedAt: ctx.detectedAt,
    });
    if (gap !== null) {
      gaps.push(gap);
    }
  }
  return gaps;
}

import { classifyLink } from "./linkLabels";

/** L1-B: this issue depends on the linked issue, by exact literals from the shared tables. */
export function isClosedDependencyLink(link: IssueLinkRef): boolean {
  return classifyLink(link).edgeType === "dependsOn";
}

function closedDependencyGaps(ctx: RuleContext): ContextGap[] {
  if (ctx.issue.statusCategory === "done") {
    return [];
  }
  const gaps: ContextGap[] = [];
  for (const link of ctx.linkedIssues) {
    if (!isClosedDependencyLink(link) || link.statusCategory !== "done") {
      continue;
    }
    if (link.updatedAt === undefined) {
      continue;
    }
    const delta = millisBetween(ctx.issue.sourceUpdatedAt, link.updatedAt);
    if (delta === null || delta <= 0) {
      continue;
    }
    const gap = makeGap({
      cloudId: ctx.issue.cloudId,
      workItemId: ctx.issue.id,
      gapType: "brokenDependency",
      severity: "medium",
      ruleId: "closedDependency",
      evidenceIds: [ctx.issue.id, `jira:${link.key.toUpperCase()}`],
      evidenceClass: "requires_human_validation",
      explanation: `Possible dependency ${link.key} is done and changed after this issue (not verified as you; check it). Re-check the acceptance criteria.`,
      detectedAt: ctx.detectedAt,
    });
    if (gap !== null) {
      gaps.push(gap);
    }
  }
  return gaps;
}

function noOwnerGaps(ctx: RuleContext): ContextGap[] {
  if (ctx.issue.assigneeAccountId !== null || ctx.issue.statusCategory === "done") {
    return [];
  }
  if ((ctx.issueType ?? "").toLowerCase() === "epic") {
    return [];
  }
  const gap = makeGap({
    cloudId: ctx.issue.cloudId,
    workItemId: ctx.issue.id,
    gapType: "noOwner",
    severity: "low",
    ruleId: "noOwner",
    evidenceIds: [ctx.issue.id],
    explanation: "This issue has no assignee, so no one owns its context.",
    detectedAt: ctx.detectedAt,
  });
  return gap === null ? [] : [gap];
}

/**
 * L2 temporal drift: started (In Progress or later per startedAt) before the
 * latest verified update of a readable linked page. Needs BOTH timestamps:
 * startedAt proves entry; document.sourceUpdatedAt proves the specification
 * changed after it. updated/snippet alone never proves entry time.
 */
export function temporalDriftFindings(
  issue: SourceRecord,
  documents: SourceRecord[],
  detectedAt: string,
): ContextGap[] {
  if (issue.statusCategory === null || issue.statusCategory === "new") return [];
  const startedAt = issue.startedAt ?? null;
  if (startedAt === null) return [];
  const out: ContextGap[] = [];
  for (const document of documents) {
    if (document.kind !== "confluencePage" || document.deleted || document.bodyState !== "present") continue;
    if (document.hasContent === false) continue;
    const delta = millisBetween(startedAt, document.sourceUpdatedAt);
    if (delta === null || delta <= 0) continue;
    const gap = makeGap({
      cloudId: issue.cloudId,
      workItemId: issue.id,
      gapType: "temporalDrift",
      severity: delta >= POLICY_V1.temporalDriftHighMs ? "high" : "medium",
      ruleId: "temporalDrift",
      evidenceIds: [issue.id, document.id],
      explanation:
        `Work started ${startedAt} before linked page ${document.id} was updated ${document.sourceUpdatedAt} ` +
        `(${Math.round(delta / 60000)} minutes later). Re-check the issue against the current page version.`,
      detectedAt,
    });
    if (gap !== null) out.push(gap);
  }
  return out;
}

/**
 * L3: a section of a linked page changed its requirement content.
 *
 * This is not part of `runRules`, because the panel path has no section tree:
 * it runs only where a verified structural diff exists (Rovo / trigger path).
 * Evidence is the issue plus the exact blocks that moved.
 */
export function requirementChangeGap(
  issue: SourceRecord,
  change: SectionChange,
  detectedAt: string,
): ContextGap | null {
  if (change.changeKind !== "requirementChanged") {
    return null;
  }
  const evidenceIds = [issue.id, ...sectionEvidenceIds(change)];
  if (evidenceIds.length < 2) {
    return null;
  }
  const label = change.headingPath.length === 0 ? "document body" : change.headingPath.join(" / ");
  const gap = makeGap({
    cloudId: issue.cloudId,
    workItemId: issue.id,
    gapType: "outdatedDocument",
    severity: change.removedBlockHashes.length > 0 ? "high" : "medium",
    ruleId: "requirementChange",
    evidenceIds,
    explanation:
      `Section "${label}" of the linked page changed its requirement content: ` +
      `${change.addedBlockHashes.length} added, ${change.removedBlockHashes.length} removed block(s). ` +
      "Re-read the section against the issue before you continue.",
    detectedAt,
  });
  if (gap === null) {
    return null;
  }
  // L6: the panel and the briefs show the section path and the change kind.
  return {
    ...gap,
    sectionId: change.sectionId,
    headingPath: [...change.headingPath],
    changeKind: change.changeKind,
    ...(change.blockDiffs && change.blockDiffs.length > 0
      ? { blockDiffs: change.blockDiffs }
      : {}),
  };
}

function temporalDriftGaps(ctx: RuleContext): ContextGap[] {
  const readable = ctx.pages.filter((p) => p.access === "readable").map((p) => p.record);
  return temporalDriftFindings(ctx.issue, readable, ctx.detectedAt);
}

export const RULE_IDS = [
  "outdatedDocument",
  "missingDocument",
  "brokenLink",
  "closedDependency",
  "noOwner",
  "temporalDrift",
] as const;

/** All rules, sorted deterministically. */
export function runRules(ctx: RuleContext): ContextGap[] {
  const gaps = [
    ...outdatedGaps(ctx),
    ...missingDocumentGaps(ctx),
    ...brokenLinkGaps(ctx),
    ...closedDependencyGaps(ctx),
    ...noOwnerGaps(ctx),
    ...temporalDriftGaps(ctx),
  ];

  const unique = new Map<string, ContextGap>();
  for (const gap of gaps) {
    unique.set(gap.id, gap);
  }

  return [...unique.values()].sort((a, b) => {
    const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (bySeverity !== 0) {
      return bySeverity;
    }
    if (a.ruleId !== b.ruleId) {
      return a.ruleId < b.ruleId ? -1 : 1;
    }
    const aId = a.evidenceIds[0] ?? "";
    const bId = b.evidenceIds[0] ?? "";
    return aId < bId ? -1 : aId > bId ? 1 : 0;
  });
}

const SEVERITY_PENALTY: Record<Severity, number> = { high: 0.35, medium: 0.2, low: 0.1 };

/**
 * Reasons that matter for the verdict, in a fixed order. Each reason is a
 * closed code (decision N2): no id, title or URL of an unreadable source.
 */
const REASON_ORDER: CoverageReason[] = [
  "issue_not_read",
  "discovery_remote_links_failed",
  "truncated_links",
  "truncated_pages",
  "page_body_unavailable",
  "page_empty",
  "page_forbidden",
  "page_unavailable",
  "page_not_checked",
  "page_not_found",
  "hidden_gaps_present",
  "insufficient_evidence",
];

function orderedReasons(reasons: ReadonlySet<CoverageReason>): CoverageReason[] {
  return REASON_ORDER.filter((reason) => reasons.has(reason));
}

/**
 * Pure assessment of one panel request (contract v2, decisions D1/D3/N2/N3).
 *
 * Precedence (readiness plan §2.3, decision D1):
 * 1. At least one verified visible gap ⇒ `needs_attention`,
 *    `detection = gaps_found`, even when detection is otherwise incomplete.
 *    Coverage reasons are still reported. A proven gap is never hidden by an
 *    unrelated incomplete read.
 * 2. No visible gap and complete detection with complete coverage ⇒ `ready`,
 *    `detection = no_gaps`, score 1.
 * 3. Otherwise ⇒ `unknown`, `detection = incomplete`, score `null`.
 *
 * `ready` therefore needs all of: issue read; no truncated read; no failed
 * remote-link discovery; every referenced page either read with content or
 * confirmed absent (which is itself a gap); no empty, body-unavailable,
 * forbidden, errored or unchecked referenced page; and no hidden gap.
 * `expectedEvidencePresent` carries the `ci:needs-spec` half of §2.2.5: with
 * that label, `ready` also needs at least one page with useful content. The
 * rule that produces `missingDocument` already fired inside `runRules`, so
 * this input only ever blocks `ready`; it never invents a gap.
 *
 * Backwards compatibility: a coverage object written before Phase A has none
 * of the per-type counters. `normaliseCoverage` treats missing counters as 0
 * and keeps `truncated`, so an old row can never be read as a complete check
 * that the old code did not perform. A legacy `gapsFound` state is not
 * produced any more; stored rows are overwritten on the next panel request.
 */
export interface AssessInput {
  workItemId: string;
  cloudId: string;
  /** Verified visible gaps only (P11). Hidden gaps arrive via `coverage`. */
  gaps: ContextGap[];
  coverage: AssessmentCoverage;
  computedAt: string;
  /** True when the applicable policy's required evidence is present. */
  expectedEvidencePresent?: boolean;
  /** True when one hidden (unverified) gap exists. */
  hasHiddenGaps?: boolean;
  /** True when remote-link discovery failed in this request. */
  discoveryFailed?: boolean;
  /** True when the issue description was requested but absent from the read. */
  descriptionUnavailable?: boolean;
}

export function normaliseCoverage(
  coverage: AssessmentCoverage,
): AssessmentCoverage {
  const linksTruncated = coverage.linksTruncated === true;
  const pagesTruncated = coverage.pagesTruncated === true;
  return {
    issueRead: coverage.issueRead ?? 0,
    pagesWithContent: coverage.pagesWithContent ?? 0,
    pagesEmpty: coverage.pagesEmpty ?? 0,
    pagesBodyUnavailable: coverage.pagesBodyUnavailable ?? 0,
    pagesNotFound: coverage.pagesNotFound ?? 0,
    pagesForbidden: coverage.pagesForbidden ?? 0,
    pagesUnreadable: coverage.pagesUnreadable ?? 0,
    pagesNotChecked: coverage.pagesNotChecked ?? 0,
    linksTruncated,
    pagesTruncated,
    // Aggregate kept for stored-row compatibility. A legacy row that only
    // carries `truncated` keeps its meaning: something was cut.
    truncated: coverage.truncated === true || linksTruncated || pagesTruncated,
  };
}

export function assessFrom(input: AssessInput): Assessment {
  // L1-B review B2/X2: never score a non-confirmed gap as a finding. A
  // closedDependency stored by an older build (evidenceClass undefined or
  // requires_human_validation) must not ground needs_attention/score here
  // either; panel delivery already hides it and reports it via hasHiddenGaps.
  const visibleGaps = input.gaps.filter(
    (gap) => gap.evidenceClass !== "requires_human_validation" && gap.ruleId !== "closedDependency",
  );
  const effectiveInput: AssessInput =
    visibleGaps.length === input.gaps.length
      ? input
      : { ...input, gaps: visibleGaps, hasHiddenGaps: input.hasHiddenGaps ?? true };
  input = effectiveInput;
  const coverage = normaliseCoverage(input.coverage);
  const reasons = new Set<CoverageReason>();

  if (coverage.issueRead === 0) {
    reasons.add("issue_not_read");
  }
  if (input.descriptionUnavailable === true) {
    reasons.add("insufficient_evidence");
  }
  if (input.discoveryFailed === true) {
    reasons.add("discovery_remote_links_failed");
  }
  // Link truncation and page truncation are distinct signals (M-2).
  // The coarse `truncated` flag covers legacy rows that carry no split;
  // when the split is present it wins, so a cap drop is never mislabelled
  // as truncated links.
  if (coverage.linksTruncated || coverage.pagesTruncated) {
    if (coverage.linksTruncated) {
      reasons.add("truncated_links");
    }
    if (coverage.pagesTruncated) {
      reasons.add("truncated_pages");
    }
  } else if (coverage.truncated) {
    reasons.add("truncated_links");
  }
  if (coverage.pagesBodyUnavailable > 0) {
    reasons.add("page_body_unavailable");
  }
  if (coverage.pagesEmpty > 0) {
    reasons.add("page_empty");
  }
  if (coverage.pagesForbidden > 0) {
    reasons.add("page_forbidden");
  }
  if (coverage.pagesUnreadable > 0) {
    reasons.add("page_unavailable");
  }
  if (coverage.pagesNotChecked > 0) {
    reasons.add("page_not_checked");
  }
  if (coverage.pagesNotFound > 0) {
    // A confirmed absent page blocks `ready` even when no visible gap
    // carries it (direct callers, stored rows): absence is incompleteness
    // for a no-gap verdict until the broken-link gap is shown (M-4).
    reasons.add("page_not_found");
  }
  if (input.hasHiddenGaps === true) {
    reasons.add("hidden_gaps_present");
  }
  if (input.expectedEvidencePresent === false) {
    reasons.add("insufficient_evidence");
  }

  const detectionComplete = reasons.size === 0;
  const gapIds = input.gaps.map((gap) => gap.id).sort();

  if (input.gaps.length > 0) {
    let score = 1;
    for (const gap of input.gaps) {
      score -= SEVERITY_PENALTY[gap.severity];
    }
    score = Math.max(0, Math.round(score * 100) / 100);
    return {
      id: `asm:${input.workItemId}`,
      cloudId: input.cloudId,
      workItemId: input.workItemId,
      state: "needs_attention",
      detection: "gaps_found",
      evidenceClass: detectionComplete ? "confirmed" : "incomplete",
      gapIds,
      score,
      coverageReasons: orderedReasons(reasons),
      computedAt: input.computedAt,
      computedBy: "rules",
      ruleVersion: POLICY_V1.ruleVersion,
      coverage,
    };
  }

  if (detectionComplete) {
    return {
      id: `asm:${input.workItemId}`,
      cloudId: input.cloudId,
      workItemId: input.workItemId,
      state: "ready",
      detection: "no_gaps",
      evidenceClass: "confirmed",
      gapIds,
      score: 1,
      coverageReasons: [],
      computedAt: input.computedAt,
      computedBy: "rules",
      ruleVersion: POLICY_V1.ruleVersion,
      coverage,
    };
  }

  return {
    id: `asm:${input.workItemId}`,
    cloudId: input.cloudId,
    workItemId: input.workItemId,
    state: "unknown",
    detection: "incomplete",
    evidenceClass: "incomplete",
    gapIds,
    score: null,
    coverageReasons: orderedReasons(reasons),
    computedAt: input.computedAt,
    computedBy: "rules",
    ruleVersion: POLICY_V1.ruleVersion,
    coverage,
  };
}

/**
 * Backwards-compatible wrapper. Old callers passed only the visible gaps and
 * the raw coverage; the wrapper derives the extra inputs conservatively: a
 * legacy coverage row (no per-type counters) can never yield `ready`, and a
 * visible gap still wins over incompleteness.
 */
export function assess(
  workItemId: string,
  cloudId: string,
  gaps: ContextGap[],
  coverage: AssessmentCoverage,
  computedAt: string,
): Assessment {
  const normalised = normaliseCoverage(coverage);
  const legacy = (
    coverage as Partial<AssessmentCoverage>
  ).issueRead === undefined;
  return assessFrom({
    workItemId,
    cloudId,
    gaps,
    coverage: normalised,
    computedAt,
    discoveryFailed: false,
    // With no counters at all we cannot prove a complete read, so block
    // `ready` rather than repeat the v1 false-ready bug.
    expectedEvidencePresent: legacy ? false : undefined,
  });
}

export function evidenceFromRecord(record: SourceRecord): EvidenceRef {
  return {
    sourceId: record.id,
    kind: record.kind,
    title: record.title,
    url: record.url,
    sourceUpdatedAt: record.sourceUpdatedAt,
    snapshotVersion: record.snapshotVersion,
    excerpt: record.excerpt,
    contentHash: record.contentHash,
  };
}
