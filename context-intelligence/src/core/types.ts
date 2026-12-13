/**
 * Task 2 core entity types (DATA_MODEL.md + TASK_2_APPROVED_SPEC.md Section 4).
 *
 * Pure types only: no Forge import, no runtime code. Every stored row carries
 * `cloudId` so a tenant mix-up is detectable in code, not only by the platform.
 */

export type SourceKind = "jiraIssue" | "confluencePage";

/**
 * Whether the body was readable when the record was written.
 * - present: body read, hash covers body text.
 * - bodyUnavailable: metadata read, no body. The hash must not be treated as
 *   "unchanged", and `outdatedDocument` is excluded for this record.
 * - unreadable: the read was denied or failed. Never displayed.
 */
export type BodyState = "present" | "bodyUnavailable" | "unreadable";

export type StatusCategory = "new" | "indeterminate" | "done";

/**
 * Result of one page read, as seen by a rule. `forbidden` is not `notFound`: a
 * page the user may not read produces no gap and no page id in the response.
 */
export type PageAccess = "readable" | "notFound" | "forbidden" | "unavailable";

/** One normalised source item. Holds a pointer and a fingerprint, never a body. */
export interface SourceRecord {
  /** `jira:PROJ-42` or `page:12345`. */
  id: string;
  cloudId: string;
  kind: SourceKind;
  /** Numeric source id or issue key, as the product uses it. */
  sourceId: string;
  url: string;
  /** Null when the record came from an app-identity read (P5). */
  title: string | null;
  /** Null unless this record was read as a user (P5). Max 500 chars. */
  excerpt: string | null;
  contentHash: string;
  /** Hash before the latest real change. One generation only. */
  previousHash?: string;
  /** Confluence `version.number`, Jira `fields.updated`. Null if absent. */
  snapshotVersion: string | null;
  sourceUpdatedAt: string;
  ingestedAt: string;
  lastSeenAt: string;
  bodyState: BodyState;
  /**
   * Account that read `title` and `excerpt`. Null when they are null. Text is
   * stored for one user only and is never delivered to another user (P5).
   */
  textOwnerAccountId: string | null;
  statusCategory: StatusCategory | null;
  assigneeAccountId: string | null;
  deleted: boolean;
  /** True when a read cap dropped links, labels or pages. */
  truncated: boolean;
  /**
   * The converted text was non-empty after normalisation (decision D7).
   * Optional for compatibility: a stored row written before Phase A has no
   * value, and absence means "content unknown", never "with content".
   * Only meaningful for Confluence pages; `false` for 404 placeholders.
   */
  hasContent?: boolean;
  /**
   * Confluence native `status` (e.g. "current", "archived", "draft"),
   * preserved verbatim from ingest (L1-C). Optional: rows written before L1
   * have no value, and absence means "not captured", never a state. No rule
   * reads this field yet; it is provenance only.
   */
  confluenceStatus?: string | null;
  /** Confluence native `subtype` (e.g. "page", "blogpost"), preserved verbatim (L1-C). */
  confluenceSubtype?: string | null;
  /** Jira status display name (e.g. "In Progress"), verbatim from ingest. Optional: legacy rows have no value. */
  statusName?: string | null;
  /**
   * When the issue entered its current status category, when the payload
   * proves it (`statuscategorychangedate`). Null/absent means "not proven":
   * temporal drift must never be inferred from `updated` instead.
   */
  startedAt?: string | null;
  /** Issue description read state (L1-A), persisted for Jira records only. */
  descriptionState?: "present" | "absent" | "unreadable";
}

export interface ContextEntity {
  id: string;
  cloudId: string;
  type: "workItem" | "document";
  sourceRef: string;
  title: string | null;
  ownerAccountId: string | null;
  statusCategory: StatusCategory | null;
}

export type RelationshipType =
  | "dependsOn"
  | "blocks"
  | "linksTo"
  | "ownedBy"
  | "memberOf"
  | "documentsWorkItem"
  | "supersedes";

/** `mentions` is deferred to Task 3 (TASK_2_APPROVED_SPEC.md Section 8). */
export interface Relationship {
  id: string;
  cloudId: string;
  fromId: string;
  toId: string;
  type: RelationshipType;
  evidenceSourceId: string;
  validFrom: string;
  /** Set when the link disappeared. The row is kept (history). */
  validTo?: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export type GapType =
  | "missingDocument"
  | "outdatedDocument"
  | "staleDescription"
  | "brokenDependency"
  | "noOwner"
  | "contradictionFlag"
  | "temporalDrift";

/**
 * How sure the engine is allowed to be about a finding (decision N1, Phase A
 * scope: gaps and assessments only; edges follow in Phase C, impact in D).
 *
 * - `confirmed`: every evidence item was read as the user in this request (P11).
 * - `inferred`: derived from confirmed facts; may explain, never ground, a gap.
 * - `unavailable`: a required read failed or was forbidden; code only, no id.
 * - `incomplete`: detection ran partially (truncated, discovery failed).
 * - `contradictory`: two confirmed sources disagree. Reserved: no producer in
 *   Phases A–E (decision N7).
 * - `requires_human_validation`: a rule or policy cannot decide fairly.
 */
export type EvidenceClass =
  | "confirmed"
  | "inferred"
  | "unavailable"
  | "incomplete"
  | "contradictory"
  | "requires_human_validation";

/**
 * Closed coverage-reason codes (decision N2). A reason carries no id, title or
 * URL. It tells the user *that* something could not be checked, never *what*
 * it was. The list is the vocabulary Phase A may emit; order is the order of
 * first detection and is deterministic for the same inputs.
 */
export type CoverageReason =
  | "issue_not_read"
  | "page_body_unavailable"
  | "page_empty"
  | "page_forbidden"
  | "page_unavailable"
  | "page_not_checked"
  | "page_not_found"
  | "discovery_remote_links_failed"
  | "truncated_links"
  | "truncated_pages"
  | "hidden_gaps_present"
  | "insufficient_evidence";

export type Severity = "low" | "medium" | "high";

/**
 * A pointer plus a fingerprint. `title` and `excerpt` are null unless the
 * requesting user read the source in this request (P5, P11).
 */
export interface EvidenceRef {
  sourceId: string;
  kind: SourceKind;
  title: string | null;
  url: string;
  sourceUpdatedAt: string;
  snapshotVersion: string | null;
  excerpt: string | null;
  /** Content fingerprint of the verified read (L2 tracer). Absent on legacy rows. */
  contentHash?: string;
}

export interface ContextGap {
  id: string;
  cloudId: string;
  workItemId: string;
  gapType: GapType;
  severity: Severity;
  /** Non-empty by invariant. A gap without evidence is never stored. */
  evidenceIds: string[];
  /**
   * Producer-set certainty class (decision N1). A gap is `confirmed` only
   * when every evidence item was read as the user in this request (P11).
   * `closedDependency` cannot verify the linked issue as the user, so it
   * produces `requires_human_validation` (L1-B): potential, never shown as
   * confirmed. Optional only so that rows stored before Phase A still parse;
   * absence reads as `confirmed` for a stored gap, because a gap was only
   * ever stored from verified evidence.
   */
  evidenceClass?: EvidenceClass;
  ruleId: string;
  ruleVersion: string;
  explanation: string;
  detectedAt: string;
  /** L6: structural section that produced a requirementChange gap. */
  sectionId?: string;
  headingPath?: string[];
  changeKind?: "requirementChanged" | "contextChanged" | "contextAdded" | "cosmetic";
  /** Structured word/line diffs for verified normative requirement changes. */
  blockDiffs?: import("./adfDiff").BlockDiffDetail[];
  resolvedAt?: string;
  supersededById?: string;
}

export type AssessmentState = "ready" | "needs_attention" | "unknown";

/**
 * What the engine did in this request (decision D1), reported separately from
 * the evaluation the user acts on.
 *
 * - `gaps_found`: at least one verified visible gap.
 * - `no_gaps`: zero visible gaps **and** detection complete (see
 *   `TASK_2_READINESS_CONTRACT_REVISION_PLAN.md` §2.2).
 * - `incomplete`: detection could not finish, or the evidence does not justify
 *   a conclusion. Absence of findings is not sufficiency.
 */
export type DetectionResult = "gaps_found" | "no_gaps" | "incomplete";

/**
 * Per-source-type coverage counters (decision N3). The old aggregate
 * `sourcesRead` mixed the issue, 404 placeholders and body-unavailable pages
 * into one "read" count (audit D-07), so it is removed from the contract.
 * Every field is a count of sources in that exact state in this request:
 *
 * - `issueRead`: the issue itself was read (0 or 1 in the panel path).
 * - `pagesWithContent`: referenced pages read with non-empty converted text.
 * - `pagesEmpty`: referenced pages read (200, storage present) but the
 *   converted text was empty after normalisation.
 * - `pagesBodyUnavailable`: referenced pages read as 200 with no storage body.
 * - `pagesNotFound`: referenced pages confirmed absent (404).
 * - `pagesForbidden`: referenced pages the user may not read (403). A subset
 *   of `pagesUnreadable`; counted here so `assessFrom` can emit the precise
 *   `page_forbidden` reason. Count only: no id, title or URL ever attaches.
 * - `pagesUnreadable`: referenced pages not usable in this request:
 *   forbidden, timed out, or whose response could not be parsed.
 * - `pagesNotChecked`: referenced pages never read in this request (a cap or
 *   an earlier failure stopped the loop before them).
 * - `linksTruncated`: issue-link reading hit its cap.
 * - `pagesTruncated`: referenced pages were dropped by the per-issue cap
 *   before any read was attempted. Distinct from `linksTruncated`; either
 *   one blocks `ready`.
 * - `truncated`: aggregate kept for stored-row compatibility: true when
 *   links, labels or pages were cut by a cap.
 */
export interface AssessmentCoverage {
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

export interface Assessment {
  id: string;
  cloudId: string;
  workItemId: string;
  state: AssessmentState;
  /** Detection result for the request that produced this assessment (D1). */
  detection: DetectionResult;
  /**
   * Certainty class of the assessment itself (decision N1). `ready` is only
   * ever `confirmed`; an incomplete detection is `incomplete` even when a
   * confirmed gap was also found, so the class never overstates the verdict.
   * Optional for rows stored before Phase A; absence reads as `incomplete`,
   * never as proof of a complete check.
   */
  evidenceClass?: EvidenceClass;
  gapIds: string[];
  /**
   * `null` when `detection` is `incomplete` (decision D3): a number computed
   * from partial detection asserts a measurement that does not exist.
   */
  score: number | null;
  /** Closed coverage-reason codes for this request (decision N2). */
  coverageReasons: CoverageReason[];
  computedAt: string;
  computedBy: "rules";
  ruleVersion: string;
  coverage: AssessmentCoverage;
}

export type SignalType =
  | "created"
  | "updated"
  | "deleted"
  | "assigned"
  | "polledNoChange";

export type SignalStatus = "pending" | "processed" | "failedDeadLetter";

export interface Signal {
  id: string;
  cloudId: string;
  /** `{sourceId}:{contentHash}:{eventType}`. Replay must be a no-op. */
  idempotencyKey: string;
  sourceId: string;
  signalType: SignalType;
  payloadSummary: string;
  receivedAt: string;
  processedAt?: string;
  status: SignalStatus;
  attempts: number;
  /** Code only, never payload text or a source title. */
  lastErrorCode?: string;
}

export interface ImpactStep {
  fromId: string;
  toId: string;
  edgeType: RelationshipType;
  evidenceSourceId: string;
}

export type ImpactStatus = "complete" | "partial" | "failed";

/**
 * A stored, deterministic record of one propagation. It cites ids and hashes
 * only: no title and no excerpt, because triggers run without a user.
 */
export interface ImpactReport {
  id: string;
  cloudId: string;
  signalId: string;
  triggerSourceId: string;
  /** Always null: a trigger has no user identity, so it reads no text (P5). */
  triggerTitle: string | null;
  triggerUpdatedAt: string;
  previousHash: string | null;
  currentHash: string;
  affectedWorkItemIds: string[];
  paths: ImpactStep[];
  gapsCreated: number;
  gapsResolved: number;
  suppressedEvidenceCount: number;
  truncated: boolean;
  status: ImpactStatus;
  computedAt: string;
  lastCheckedAt: string;
  ruleVersion: string;
}

export type AuditActor = "user" | "app" | "rovoAction" | "scheduled";

export interface AuditRecord {
  id: string;
  cloudId: string;
  actor: AuditActor;
  action: string;
  targetId: string;
  at: string;
}
