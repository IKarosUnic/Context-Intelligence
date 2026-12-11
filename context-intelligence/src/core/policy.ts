/**
 * One place for every threshold. Rules and tests read this object; no rule file
 * may hold a literal threshold (test C1).
 *
 * Values approved in TASK_2_APPROVED_SPEC.md. Storage limits verified on
 * 10 Dec 2026 against
 * https://developer.atlassian.com/platform/forge/limits-kvs-ce
 */

export const POLICY_V1 = {
  ruleVersion: "v1",

  /** A page must be this much newer than the issue to count as outdated. */
  staleDocumentThresholdMs: 60_000,

  maxIssueLinks: 50,
  maxPagesPerIssue: 10,
  maxPropagationDepth: 2,
  /** L2+: bounded multi-hop blast-radius walk. */
  maxBlastDepth: 5,
  maxCausalPaths: 50,
  /** Per-hop attenuation applied on top of the semantic edge weight. */
  blastDecayPerHop: 0.8,
  /** Semantic weights by relationship type (L2 blast radius). */
  blastEdgeWeights: {
    blocks: 1.0,
    dependsOn: 0.85,
    documentsWorkItem: 0.85,
    supersedes: 0.85,
    ownedBy: 0.5,
    memberOf: 0.5,
    linksTo: 0.35,
  },
  /** Drift at or beyond this delta is high severity; below it, medium. */
  temporalDriftHighMs: 86_400_000,
  retentionBatchSize: 500,
  maxAffectedWorkItems: 50,
  maxGraphNodes: 200,
  maxGraphEdgesRead: 1_000,

  sweepBatchSize: 25,
  deadLetterMaxAttempts: 3,
  resolverBudgetMs: 20_000,

  /** Step 2.6: trigger and propagation bounds. */
  maxEventPayloadChars: 1_048_576,
  maxDeliveryRechecks: 10,
  maxSignalsPerRead: 100,
  /** Search scopes are absent, so listing is bounded by pages of 100. */
  maxListPages: 10,
  maxImpactPaths: 50,

  /** Forge limit is 240 KiB per value (245,760 bytes). */
  maxValueBytes: 245_760,
  maxKeyChars: 500,
  maxObjectDepth: 31,
  maxEntityTypes: 20,

  excerptChars: 500,
  titleChars: 200,
  explanationChars: 400,
  urlChars: 2_000,

  /** Days. Enforced by the reconciliation sweep (AC13). */
  retention: {
    signalsDays: 30,
    impactsDays: 90,
    auditDays: 180,
  },

  /** Label that declares "this issue needs a linked document". */
  needsSpecLabel: "ci:needs-spec",
} as const;

export type Policy = typeof POLICY_V1;

/** The nine entity types used by the slice. Leaves 11 of 20 free. */
export const ENTITY_TYPES = [
  "ci-source",
  "ci-entity",
  "ci-edge",
  "ci-gap",
  "ci-signal",
  "ci-impact",
  "ci-assessment",
  "ci-audit",
  "ci-profile",
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];
