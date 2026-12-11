/**
 * Impact report delivery (step 2.6, part B and D).
 *
 * A stored report was built by an app-identity trigger. It is a candidate, not a
 * fact the user may see. Before delivery, every work item and every changed
 * source in the report is re-read as the requesting user:
 * - only a source this user can read is named;
 * - a work item this user cannot read is removed and counted;
 * - no stored title or excerpt is ever returned (P5), because a trigger has no
 *   user identity.
 *
 * The report can never say that Jira was changed. It only describes context.
 */

import { denialFor, type ReadOutcome } from "../core/authz";
import { POLICY_V1 } from "../core/policy";
import type { ImpactReport, ImpactStep } from "../core/types";

export interface ReportRead {
  outcome: ReadOutcome;
}

export interface ImpactDeliveryDeps {
  readIssue(issueKey: string): Promise<ReportRead>;
  readPage(pageId: string): Promise<ReportRead>;
  now: string;
}

export interface DeliveredImpact {
  id: string;
  /** Null when this user cannot read the changed source. */
  triggerSourceId: string | null;
  triggerTitle: null;
  triggerUpdatedAt: string;
  previousHash: string | null;
  currentHash: string;
  affectedWorkItemIds: string[];
  paths: ImpactStep[];
  gapsCreated: number;
  gapsResolved: number;
  /** Evidence items dropped because this user could not verify them. */
  suppressedEvidenceCount: number;
  truncated: boolean;
  status: "complete" | "partial";
  computedAt: string;
  lastCheckedAt: string;
  ruleVersion: string;
  /** User-facing note. No ids, no titles. */
  note: string;
}

/** Re-verify a stored report against the requesting user's permissions. */
export async function deliverImpactReport(
  report: ImpactReport,
  deps: ImpactDeliveryDeps,
): Promise<DeliveredImpact> {
  const triggerKind = report.triggerSourceId.startsWith("page:") ? "page" : "issue";
  const triggerId = report.triggerSourceId.replace(/^(page|jira):/, "");
  const triggerRead =
    triggerKind === "page" ? await deps.readPage(triggerId) : await deps.readIssue(triggerId);

  let suppressed = 0;
  const visible: string[] = [];

  const budget = Math.min(report.affectedWorkItemIds.length, POLICY_V1.maxDeliveryRechecks);
  for (const key of report.affectedWorkItemIds.slice(0, budget)) {
    const read = await deps.readIssue(key);
    if (read.outcome === "ok") {
      visible.push(key);
    } else {
      suppressed += 1;
    }
  }
  const droppedForBudget = report.affectedWorkItemIds.length - budget;

  if (triggerRead.outcome !== "ok") {
    const denial = denialFor(triggerRead.outcome, triggerKind);
    return {
      id: report.id,
      triggerSourceId: null,
      triggerTitle: null,
      triggerUpdatedAt: report.triggerUpdatedAt,
      previousHash: report.previousHash,
      currentHash: report.currentHash,
      affectedWorkItemIds: [],
      paths: [],
      gapsCreated: 0,
      gapsResolved: 0,
      suppressedEvidenceCount: suppressed + report.affectedWorkItemIds.length,
      truncated: false,
      status: "partial",
      computedAt: report.computedAt,
      lastCheckedAt: deps.now,
      ruleVersion: report.ruleVersion,
      note: denial.message,
    };
  }

  const note =
    report.affectedWorkItemIds.length === 0
      ? "The changed source has no linked work item."
      : suppressed > 0
        ? "Some affected work items are not visible to you."
        : "Context only. Nothing in Jira was changed.";

  return {
    id: report.id,
    triggerSourceId: report.triggerSourceId,
    triggerTitle: null,
    triggerUpdatedAt: report.triggerUpdatedAt,
    previousHash: report.previousHash,
    currentHash: report.currentHash,
    affectedWorkItemIds: visible,
    paths: report.paths,
    gapsCreated: report.gapsCreated,
    gapsResolved: report.gapsResolved,
    suppressedEvidenceCount:
      suppressed + droppedForBudget + (report.suppressedEvidenceCount ?? 0),
    truncated: report.truncated || droppedForBudget > 0,
    status: suppressed > 0 || droppedForBudget > 0 ? "partial" : "complete",
    computedAt: report.computedAt,
    lastCheckedAt: deps.now,
    ruleVersion: report.ruleVersion,
    note,
  };
}
