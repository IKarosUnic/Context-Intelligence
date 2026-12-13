/** P2: realteam radar, pure core module. */

import { workEntityId } from "./graph";
import type { Relationship } from "./types";

export interface TeamRadarTask {
  issueKey: string;
  projectKey: string;
  parentKey: string | null;
  assigneeAccountId: string | null;
  statusName: string | null;
  statusCategory: string | null;
  startedAt: string | null;
  updatedAt: string;
  title: string | null;
}

export interface TeamGivenContext {
  checkedAt: string;
  tasks: readonly TeamRadarTask[];
  edges: readonly Relationship[];
  activeDriftGaps: readonly { issueKey: string }[];
  activeRequirementGaps: readonly {
    issueKey: string;
    sourceId: string;
    evidenceIds: readonly string[];
  }[];
  contradictions: readonly {
    id: string;
    subject: string;
    sourceA: { sourceId: string; blockHash: string };
    sourceB: { sourceId: string; blockHash: string };
  }[];
  suppressedCount: number;
  truncatedEdges: boolean;
}

export interface TeamRadarSummary {
  checkedAt: string;
  perspective: string | null;
  suppressedCount: number;
  projects: TeamRadarProjectSlot[];
  persons: TeamRadarPerson[];
  coordinationGaps: TeamRadarCoordinationGap[];
  truncatedEdges: boolean;
}

export interface TeamRadarProjectSlot {
  projectKey: string;
  readyCount: number;
  atRiskCount: number;
  driftedCount: number;
  contradictionCount: number;
  bottleneck?: { accountId: string; downstreamCount: number } | null;
  coordinationGaps: TeamRadarCoordinationGap[];
}

export interface TeamRadarPerson {
  accountId: string;
  assignedCount: number;
  downstreamCount: number;
  driftedCount: number;
  blockedCount: number;
  coordinationGapCount: number;
}

export interface TeamRadarCoordinationGap {
  issueKey: string;
  kind: string;
  reason: string;
  evidenceIds: readonly string[];
  sourceId?: string;
}

export type TeamRoleView = "tech-lead" | "pm" | "qa" | "developer";

export function applyTeamRadar(ctx: TeamGivenContext, viewRole: TeamRoleView | null): TeamRadarSummary {
  return applyTeamRadarInner(ctx, viewRole);
}

function applyTeamRadarInner(ctx: TeamGivenContext, viewRole: TeamRoleView | null): TeamRadarSummary {
  const now = new Date(ctx.checkedAt);
  const byProject: Record<string, { issueKeys: string[]; ready: number; atRisk: number; drifted: number }> = {};

  for (const t of ctx.tasks) {
    const proj = t.projectKey;
    const s = byProject[proj] ??= { issueKeys: [], ready: 0, atRisk: 0, drifted: 0 };
    s.issueKeys.push(t.issueKey);
    if (t.statusCategory === "done") s.ready++;
    else s.atRisk++;
    if (t.startedAt) {
      const days = (now.getTime() - new Date(t.startedAt).getTime()) / 86400000;
      if (days > 7) s.drifted++;
    }
  }

  const suppressedIssueKeys = new Set(ctx.activeDriftGaps.map(g => g.issueKey));
  for (const g of ctx.activeRequirementGaps) suppressedIssueKeys.add(g.issueKey);
  const contradictionIssueKeys = new Set<string>();
  for (const c of ctx.contradictions) {
    if (c.sourceA.sourceId.startsWith("jira:") && c.sourceB.sourceId.startsWith("jira:")) {
      contradictionIssueKeys.add(c.sourceA.sourceId.slice("jira:".length));
      if (c.sourceA.sourceId !== c.sourceB.sourceId) contradictionIssueKeys.add(c.sourceB.sourceId.slice("jira:".length));
    }
  }

  for (const t of ctx.tasks) {
    const proj = t.projectKey;
    const s = byProject[proj];
    if (!s) continue;
    if (suppressedIssueKeys.has(t.issueKey)) s.atRisk++;
    if (contradictionIssueKeys.has(t.issueKey)) s.atRisk++;
  }

  const personMap = new Map<string, { accountId: string; assignedCount: number; downstreamCount: number; driftedCount: number }>();
  for (const t of ctx.tasks) {
    if (!t.assigneeAccountId) continue;
    let p = personMap.get(t.assigneeAccountId) ?? { accountId: t.assigneeAccountId, assignedCount: 0, downstreamCount: 0, driftedCount: 0 };
    p.assignedCount++;
    if (t.startedAt && (now.getTime() - new Date(t.startedAt).getTime()) / 86400000 > 7) p.driftedCount++;
    personMap.set(t.assigneeAccountId, p);
  }

  for (const edge of ctx.edges) {
    if (edge.type !== "dependsOn") continue;
    const owner = aliveTaskOf(ctx.tasks, edge.toId);
    if (owner?.assigneeAccountId) {
      const p = personMap.get(owner.assigneeAccountId);
      if (p) p.downstreamCount++;
    }
  }

  const personsBusy = [...personMap.values()].filter(p => p.downstreamCount >= 3 || p.driftedCount >= 2 || p.assignedCount >= 4);
  const persons: TeamRadarPerson[] = [];
  for (const p of personMap.values()) {
    persons.push({
      accountId: p.accountId,
      assignedCount: p.assignedCount,
      downstreamCount: p.downstreamCount,
      driftedCount: p.driftedCount,
      blockedCount: 0,
      coordinationGapCount: 0,
    });
  }

  const coordinationGaps: TeamRadarCoordinationGap[] = [];
  for (const t of ctx.tasks) {
    if (t.assigneeAccountId && t.statusCategory !== "done") {
      const effort = personMap.get(t.assigneeAccountId);
      if (effort && (effort.downstreamCount >= 2 || effort.driftedCount >= 1 || effort.assignedCount >= 3)) {
        coordinationGaps.push({
          issueKey: t.issueKey,
          kind: "coordination",
          reason: `Task ${t.issueKey} has active work and downstream pressure on ${t.assigneeAccountId}.`,
          evidenceIds: [],
          sourceId: undefined,
        });
      }
    }
  }

  const projects: TeamRadarProjectSlot[] = [];
  for (const [key, data] of Object.entries(byProject)) {
    const busyAccounts = new Set(
      data.issueKeys
        .map(ik => ctx.tasks.find(t => t.issueKey === ik)?.assigneeAccountId)
        .filter(Boolean)
        .filter(acc => personsBusy.some(p => p.accountId === acc))
    );
    const bottleneck = [...busyAccounts]
      .sort((a, b) => (personMap.get(b ?? "")?.downstreamCount ?? 0) - (personMap.get(a ?? "")?.downstreamCount ?? 0))
      .shift();
    const bottleneckEntry = bottleneck ? { accountId: bottleneck, downstreamCount: personMap.get(bottleneck)?.downstreamCount ?? 0 } : null;
    projects.push({
      projectKey: key,
      readyCount: data.ready,
      atRiskCount: data.atRisk,
      driftedCount: data.drifted,
      contradictionCount: 0,
      bottleneck: bottleneckEntry,
      coordinationGaps: [
        ...data.issueKeys
          .flatMap(ik => ctx.tasks.find(t => t.issueKey === ik))
          .filter((t): t is TeamRadarTask => t !== undefined)
          .flatMap(t => {
            if (t.statusCategory !== "done" && t.assigneeAccountId && busyAccounts.has(t.assigneeAccountId)) {
              return [{
                issueKey: t.issueKey,
                kind: "coordination",
                reason: `Active task ${t.issueKey} is assigned to a busy account (${t.assigneeAccountId}).`,
                evidenceIds: [],
                sourceId: undefined,
              } as TeamRadarCoordinationGap];
            }
            return [];
          }),
        ...ctx.activeRequirementGaps
          .filter(r => data.issueKeys.includes(r.issueKey))
          .map(r => ({
            issueKey: r.issueKey,
            kind: "requirementChange",
            reason: `Task ${r.issueKey} has a pending requirement change from ${r.sourceId || "a linked page"}.`,
            evidenceIds: [...r.evidenceIds],
            sourceId: r.sourceId || undefined,
          })),
      ],
    });
  }
  projects.sort((a, b) => (a.projectKey < b.projectKey ? -1 : 1));
  return {
    checkedAt: ctx.checkedAt,
    perspective: viewRole ?? null,
    suppressedCount: ctx.suppressedCount,
    projects,
    persons,
    coordinationGaps,
    truncatedEdges: ctx.truncatedEdges,
  };
}

function aliveTaskOf(tasks: readonly TeamRadarTask[], workId: string): TeamRadarTask | null {
  return tasks.find((t) => workEntityId(t.issueKey) === workId) ?? null;
}
