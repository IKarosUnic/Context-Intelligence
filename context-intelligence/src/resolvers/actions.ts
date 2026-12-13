/**
 * L8: UI resolver calls for discovery and human-approved remediation.
 *
 * The browser may only send the fields below. Nothing here runs on a trigger:
 * a write requires a click, then a confirmation, then this call.
 */

import type Resolver from "@forge/resolver";
import { sanitizeIssueKey } from "../shared/status";
import { loadDiscovery, type DiscoveryResponse } from "../adapters/discoveryContext";
import { applyRemediation, previewRemediation, type RemediationResult } from "../adapters/remediation";
import {
  previewIssueAcceptanceCriteria,
  syncIssueAcceptanceCriteria,
  type JiraWriterResult,
} from "../adapters/jiraWriter";
import {
  applyConfluenceSectionPatch,
  previewConfluenceSectionPatch,
  previewPromoteCommentDecision,
  promoteCommentToConfluence,
  type ConfluenceWriterResult,
} from "../adapters/confluenceWriter";
import {
  applyBatchSync,
  previewBatchSync,
  type BatchSyncApplyResult,
  type BatchSyncPreviewResult,
} from "../adapters/batchSync";
import { saveCodeIndex, type SaveCodeIndexResult } from "../adapters/codeIndex";
import { dismissImplementationSyncProposal } from "../adapters/implementationSync";
import type { RemediationInput } from "../rovo/remediation";
import { applyTeamRadar, type TeamRoleView, type TeamRadarSummary, type TeamRadarTask, type TeamGivenContext } from "../core/teamRadar";
import { createEntityStore } from "../adapters/store";
import { createKvsBackend } from "../adapters/kvsBackend";
import { createRepositories } from "../adapters/repositories";
import { systemClock } from "../core/hooks";
import kvs, { WhereConditions } from "@forge/kvs";
import api, { route } from "@forge/api";
import type { SourceRecord } from "../core/types";
import { isRecord } from "../shared/typeGuards";

interface ActionRequest {
  payload?: Record<string, unknown>;
  context?: {
    cloudId?: unknown;
    accountId?: unknown;
    extension?: { issue?: { key?: unknown } };
  };
}

const KINDS = new Set(["createSubtask", "linkSource", "postNote"]);

function remediationInput(payload: Record<string, unknown>, issueKey: string): RemediationInput {
  const kind = typeof payload["kind"] === "string" ? payload["kind"] : "";
  const read = (key: string): string | undefined =>
    typeof payload[key] === "string" ? (payload[key] as string) : undefined;
  return {
    kind: KINDS.has(kind) ? kind : "",
    issueKey,
    operationKey: read("operationKey") ?? "",
    approved: payload["approved"] === true,
    ...(read("summary") === undefined ? {} : { summary: read("summary") }),
    ...(read("description") === undefined ? {} : { description: read("description") }),
    ...(read("sourceId") === undefined ? {} : { sourceId: read("sourceId") }),
    ...(read("sourceUrl") === undefined ? {} : { sourceUrl: read("sourceUrl") }),
    ...(read("sourceTitle") === undefined ? {} : { sourceTitle: read("sourceTitle") }),
    ...(read("note") === undefined ? {} : { note: read("note") }),
  };
}

export function registerActions(resolver: Resolver): void {
  resolver.define("getDiscovery", async (req: ActionRequest): Promise<DiscoveryResponse> => {
    const nowIso = new Date().toISOString();
    const issueKey =
      sanitizeIssueKey(req.payload?.["issueKey"]) ??
      sanitizeIssueKey(req.context?.extension?.issue?.key);
    if (issueKey === null) {
      return {
        issueKey: "",
        checkedAt: nowIso,
        candidatesChecked: 0,
        candidatesSkipped: 0,
        discovery: [],
        contradictions: [],
        commentDecisions: [],
        commentsRead: 0,
        degradedReason: "No issue key in the request.",
        errorCode: "INVALID_INPUT",
      };
    }
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    try {
      return await loadDiscovery({ issueKey, cloudId, accountId, nowIso });
    } catch {
      return {
        issueKey,
        checkedAt: nowIso,
        candidatesChecked: 0,
        candidatesSkipped: 0,
        discovery: [],
        contradictions: [],
        commentDecisions: [],
        commentsRead: 0,
        degradedReason: "The discovery read failed.",
        errorCode: "INTERNAL",
      };
    }
  });

  // P1: one compact code index per installation. The panel and Rovo read it.
  resolver.define("saveCodeIndex", async (req: ActionRequest): Promise<SaveCodeIndexResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const raw = req.payload?.["index"];
    return saveCodeIndex(cloudId, raw, new Date().toISOString());
  });

  // P3+: dismiss one pending implementation sync proposal from the panel.
  resolver.define("dismissImplementationSyncProposal", async (req: ActionRequest): Promise<{ ok: boolean }> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    const proposalId = typeof req.payload?.["proposalId"] === "string" ? req.payload["proposalId"] : "";
    if (issueKey === null || proposalId.trim().length === 0) {
      return { ok: false };
    }
    return dismissImplementationSyncProposal(cloudId, issueKey, proposalId);
  });

  resolver.define("previewRemediation", async (req: ActionRequest): Promise<RemediationResult> => {
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    if (issueKey === null) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    return previewRemediation(remediationInput(req.payload ?? {}, issueKey));
  });

  resolver.define("applyRemediation", async (req: ActionRequest): Promise<RemediationResult> => {
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    if (issueKey === null) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    return applyRemediation({
      ...remediationInput(req.payload ?? {}, issueKey),
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  // P3: assisted direct editing (Jira Acceptance Criteria & Confluence block patch)
  resolver.define("previewAcceptanceCriteriaSync", async (req: ActionRequest): Promise<JiraWriterResult> => {
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    if (issueKey === null) return { ok: false, reason: "INVALID_INPUT" };
    const criteria = Array.isArray(req.payload?.["criteria"])
      ? req.payload["criteria"].filter((x): x is string => typeof x === "string")
      : typeof req.payload?.["criteria"] === "string"
        ? req.payload["criteria"].split(/\r?\n/)
        : [];
    const evidenceIds = Array.isArray(req.payload?.["evidenceIds"])
      ? req.payload["evidenceIds"].filter((x): x is string => typeof x === "string")
      : [];
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    return previewIssueAcceptanceCriteria({ issueKey, operationKey, criteria, evidenceIds });
  });

  resolver.define("applyAcceptanceCriteriaSync", async (req: ActionRequest): Promise<JiraWriterResult> => {
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    if (issueKey === null) return { ok: false, reason: "INVALID_INPUT" };
    const criteria = Array.isArray(req.payload?.["criteria"])
      ? req.payload["criteria"].filter((x): x is string => typeof x === "string")
      : typeof req.payload?.["criteria"] === "string"
        ? req.payload["criteria"].split(/\r?\n/)
        : [];
    const evidenceIds = Array.isArray(req.payload?.["evidenceIds"])
      ? req.payload["evidenceIds"].filter((x): x is string => typeof x === "string")
      : [];
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    return syncIssueAcceptanceCriteria({
      issueKey,
      operationKey,
      approved: req.payload?.["approved"] === true,
      criteria,
      evidenceIds,
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  resolver.define("previewConfluenceSectionPatch", async (req: ActionRequest): Promise<ConfluenceWriterResult> => {
    const pageId = typeof req.payload?.["pageId"] === "string" ? req.payload["pageId"] : "";
    const targetBlockHash = typeof req.payload?.["targetBlockHash"] === "string" ? req.payload["targetBlockHash"] : "";
    const replacementText = typeof req.payload?.["replacementText"] === "string" ? req.payload["replacementText"] : "";
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    const evidenceIds = Array.isArray(req.payload?.["evidenceIds"])
      ? req.payload["evidenceIds"].filter((x): x is string => typeof x === "string")
      : [];
    return previewConfluenceSectionPatch({ pageId, operationKey, targetBlockHash, replacementText, evidenceIds });
  });

  resolver.define("applyConfluenceSectionPatch", async (req: ActionRequest): Promise<ConfluenceWriterResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    const pageId = typeof req.payload?.["pageId"] === "string" ? req.payload["pageId"] : "";
    const targetBlockHash = typeof req.payload?.["targetBlockHash"] === "string" ? req.payload["targetBlockHash"] : "";
    const replacementText = typeof req.payload?.["replacementText"] === "string" ? req.payload["replacementText"] : "";
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    const evidenceIds = Array.isArray(req.payload?.["evidenceIds"])
      ? req.payload["evidenceIds"].filter((x): x is string => typeof x === "string")
      : [];
    return applyConfluenceSectionPatch({
      pageId,
      operationKey,
      approved: req.payload?.["approved"] === true,
      targetBlockHash,
      replacementText,
      evidenceIds,
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  // P4: promote a rescued Jira comment decision to a linked Confluence page
  resolver.define("previewPromoteComment", async (req: ActionRequest): Promise<ConfluenceWriterResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    const decisionId = typeof req.payload?.["decisionId"] === "string" ? req.payload["decisionId"] : "";
    const pageId = typeof req.payload?.["pageId"] === "string" ? req.payload["pageId"] : "";
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    if (issueKey === null) return { ok: false, reason: "INVALID_INPUT" };
    return previewPromoteCommentDecision({
      issueKey,
      decisionId,
      pageId,
      operationKey,
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  resolver.define("applyPromoteComment", async (req: ActionRequest): Promise<ConfluenceWriterResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    const issueKey = sanitizeIssueKey(req.payload?.["issueKey"]);
    const decisionId = typeof req.payload?.["decisionId"] === "string" ? req.payload["decisionId"] : "";
    const pageId = typeof req.payload?.["pageId"] === "string" ? req.payload["pageId"] : "";
    const operationKey = typeof req.payload?.["operationKey"] === "string" ? req.payload["operationKey"] : "";
    if (issueKey === null) return { ok: false, reason: "INVALID_INPUT" };
    return promoteCommentToConfluence({
      issueKey,
      decisionId,
      pageId,
      operationKey,
      approved: req.payload?.["approved"] === true,
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  // P4: cascade Acceptance Criteria sync across all accessible issues linked to a page
  resolver.define("previewBatchSyncImpactedIssues", async (req: ActionRequest): Promise<BatchSyncPreviewResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    const sourceId = typeof req.payload?.["sourceId"] === "string" ? req.payload["sourceId"] : "";
    return previewBatchSync({
      sourceId,
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  resolver.define("applyBatchSyncImpactedIssues", async (req: ActionRequest): Promise<BatchSyncApplyResult> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    const sourceId = typeof req.payload?.["sourceId"] === "string" ? req.payload["sourceId"] : "";
    const issueKeys = Array.isArray(req.payload?.["issueKeys"])
      ? req.payload["issueKeys"].filter((k): k is string => typeof k === "string")
      : undefined;
    return applyBatchSync({
      sourceId,
      approved: req.payload?.["approved"] === true,
      ...(issueKeys !== undefined ? { issueKeys } : {}),
      cloudId,
      accountId,
      nowIso: new Date().toISOString(),
    });
  });

  resolver.define("getTeamRadar", async (req: ActionRequest): Promise<TeamRadarSummary> => {
    const nowIso = new Date().toISOString();
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    if (cloudId.length === 0) return { checkedAt: nowIso, perspective: null, suppressedCount: 0, projects: [], persons: [], coordinationGaps: [], truncatedEdges: false };
    try {
      const store = createEntityStore({ backend: createKvsBackend({ client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"], beginsWith: WhereConditions.beginsWith }), cloudId, clock: systemClock });
      const rows = await store.list<Record<string, unknown>>("ci-source", "jira:", 200);
      // store.list returns the stored records themselves. Older rows could
      // arrive wrapped as {key, value}; accept both so a legacy row is never
      // silently dropped by a shape check.
      const allIssues = rows
        .map((r) => (isRecord(r.value) ? r.value : r) as unknown as SourceRecord)
        .filter((r) => r.kind === "jiraIssue");
      const verifiedKeys = new Set<string>();
      const tasks: TeamRadarTask[] = [];
      let suppressedCount = 0;
      for (const issue of allIssues) {
        try {
          const response = await api.asUser().requestJira(
            route`/rest/api/3/issue/${issue.sourceId}?fields=summary,status,assignee,parent,updated,statuscategorychangedate`,
          );
          if (!response.ok) { suppressedCount++; continue; }
          verifiedKeys.add(issue.sourceId);
          const rawBody: unknown = await response.json();
          const body: Record<string, unknown> = isRecord(rawBody) ? rawBody : {};
          const fields: Record<string, unknown> = isRecord(body.fields) ? body.fields : {};
          const parentRaw: unknown = fields.parent;
          const parentKey = isRecord(parentRaw) && typeof parentRaw.key === "string" ? parentRaw.key : null;
          const assigneeRaw: unknown = fields.assignee;
          const statusRaw: unknown = fields.status;
          tasks.push({
            issueKey: issue.sourceId,
            projectKey: issue.sourceId.split("-")[0] ?? "PROJ",
            parentKey,
            assigneeAccountId: isRecord(assigneeRaw) && typeof assigneeRaw.accountId === "string" ? assigneeRaw.accountId : issue.assigneeAccountId,
            statusName: isRecord(statusRaw) && typeof statusRaw.name === "string" ? statusRaw.name : (issue.statusName ?? null),
            statusCategory: issue.statusCategory ?? null,
            startedAt: issue.startedAt ?? null,
            updatedAt: typeof fields.updated === "string" ? fields.updated : issue.sourceUpdatedAt,
            title: typeof fields.summary === "string" ? fields.summary : issue.title,
          });
        } catch { suppressedCount++; }
      }
      const rep = createRepositories(store);
      const edgesData = await rep.edges.listAll(500);
      const activeDriftGaps: { issueKey: string }[] = [];
      const activeRequirementGaps: { issueKey: string; sourceId: string; evidenceIds: readonly string[] }[] = [];
      for (const issue of allIssues) {
        if (!verifiedKeys.has(issue.sourceId)) continue;
        try {
          const gaps = await rep.gaps.listByWorkItem(issue.id);
          for (const gap of gaps) {
            if (gap.ruleId === "temporalDrift") activeDriftGaps.push({ issueKey: issue.sourceId });
            if (gap.ruleId === "requirementChange" && gap.evidenceIds.length > 0) {
              const pageEv = gap.evidenceIds.find((id) => id.startsWith("page:")) ?? gap.evidenceIds[0] ?? "";
              activeRequirementGaps.push({ issueKey: issue.sourceId, sourceId: pageEv, evidenceIds: gap.evidenceIds });
            }
          }
        } catch { /* keep suppressed already counted */ }
      }
      const contradictions: TeamGivenContext["contradictions"] = [];
      // P2 live note: radar tasks now include the verified CI-4 parent,
      // so parentKey is a real Jira parent object, not an inferred edge.
      const ctx: TeamGivenContext = { checkedAt: nowIso, tasks, edges: edgesData.edges, activeDriftGaps, activeRequirementGaps, contradictions, suppressedCount, truncatedEdges: edgesData.truncated };
      const rawRole = req.payload?.["role"];
      const viewRole: TeamRoleView | null = rawRole === "tech-lead" || rawRole === "pm" || rawRole === "qa" || rawRole === "developer" ? rawRole : null;
      return applyTeamRadar(ctx, viewRole);
    } catch {
      return { checkedAt: nowIso, perspective: null, suppressedCount: 0, projects: [], persons: [], coordinationGaps: [], truncatedEdges: false };
    }
  });
}
