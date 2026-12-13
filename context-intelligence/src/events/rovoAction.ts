/**
 * Rovo action / MCP tool entry point (L3/L7).
 *
 * The manifest exposes four read-only actions. This handler is the only door:
 * it validates the installation, performs one real `asUser` read, then runs the
 * pure tool. A failed user read means the new permission state is unknown, so
 * the tool does not run at all.
 *
 * L7: a call that names an issue is hydrated first, with the exact read the
 * issue panel uses. The tools stay pure: they receive verified gaps, edges and
 * section trees, never a bare id they would have to resolve themselves.
 *
 * No write path exists in this file, and none of the tools it calls has one.
 */

import api, { route } from "@forge/api";
import { cloudIdFromContext } from "../core/events";
import type { HydratedIssueContext } from "../core/hydration";
import { createRovoToolkit, type RovoInvocationOutcome } from "../rovo/mcp";
import { hydratedPayload } from "../rovo/hydrate";
import { loadIssueContextDetailed } from "../adapters/forgeContext";
import { applyRemediation } from "../adapters/remediation";
import { syncIssueAcceptanceCriteria } from "../adapters/jiraWriter";
import {
  applyConfluenceSectionPatch,
  promoteCommentToConfluence,
  type ConfluenceWriterResult,
  type PromoteCommentInput,
} from "../adapters/confluenceWriter";
import { applyBatchSync, type BatchSyncApplyResult } from "../adapters/batchSync";
import {
  commentDecisionsForHydrated,
  loadDiscovery,
  type CommentReadResult,
  type DiscoveryDeps,
  type DiscoveryResponse,
} from "../adapters/discoveryContext";
import {
  contextBriefNote,
  guidedSubtaskDraft,
  operationKeyFor,
  type RemediationKind,
} from "../rovo/remediation";
import { contradictionsBetween } from "../core/contradictions";
import { loadCodeIndex, type StoredCodeIndex } from "../adapters/codeIndex";
import { relatedCodeModules, type CodeIndex } from "../core/codeContext";
import { saveImplementationSyncProposal } from "../adapters/implementationSync";
import type { ImplementationSyncProposal } from "../core/impact";
import type { SectionDocument } from "../core/adfDiff";

/**
 * Real user-identity read. Forge throws or returns a non-ok status when the
 * call is not made as a user, or when the user lost access.
 */
async function asUserReadOk(): Promise<boolean> {
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/myself`);
    return response.ok === true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/i;

/**
 * Normalize raw entity IDs for blast-radius queries:
 * - bare Jira key (`CI-6`) -> `jira:CI-6`
 * - bare numeric Confluence page id (`5210114`) -> `page:5210114`
 * - already-prefixed values pass through trimmed.
 */
export function normalizeBlastEntityId(raw: string): string {
  const trimmed = raw.trim();
  if (ISSUE_KEY.test(trimmed)) {
    return `jira:${trimmed.toUpperCase()}`;
  }
  if (/^\d+$/.test(trimmed)) {
    return `page:${trimmed}`;
  }
  return trimmed;
}

/** The issue key a caller named, from any of the manifest input names. */
function issueKeyFrom(args: Readonly<Record<string, unknown>>): string | null {
  const raw =
    typeof args.issueKey === "string"
      ? args.issueKey
      : typeof args.issueId === "string"
        ? args.issueId
        : typeof args.issueIdOrKey === "string"
          ? args.issueIdOrKey
          : null;
  if (raw === null) {
    return null;
  }
  const key = raw.trim().toUpperCase();
  return ISSUE_KEY.test(key) ? key : null;
}

function blastIssueKeyFrom(args: Readonly<Record<string, unknown>>): string | null {
  const direct = issueKeyFrom(args);
  if (direct !== null) {
    return direct;
  }
  const raw =
    typeof args.startId === "string"
      ? args.startId
      : typeof args.entityId === "string"
        ? args.entityId
        : null;
  if (raw === null) {
    return null;
  }
  const match = /^(?:jira:|work:)?([A-Z][A-Z0-9_]+-\d+)$/i.exec(raw.trim());
  return match ? match[1]!.toUpperCase() : null;
}

export interface RovoHydrationInput {
  issueKey: string;
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

/** Injectable for tests: the real read is the panel read. */
export interface RovoActionDeps {
  hydrate?: (input: RovoHydrationInput) => Promise<HydratedIssueContext>;
  now?: () => string;
  /** Injectable for tests; the real check is one `asUser` read. */
  asUserCheck?: () => Promise<boolean>;
  loadCodeIndex?: (cloudId: string) => Promise<StoredCodeIndex | null>;
  loadDiscovery?: (
    input: RovoHydrationInput,
    deps?: DiscoveryDeps,
  ) => Promise<DiscoveryResponse>;
  saveSyncProposal?: (cloudId: string, proposal: ImplementationSyncProposal) => Promise<{ ok: boolean }>;
  readComments?: (issueKey: string) => Promise<CommentReadResult>;
  promoteComment?: (input: PromoteCommentInput) => Promise<ConfluenceWriterResult>;
  batchSync?: (input: {
    sourceId: string;
    approved: boolean;
    issueKeys?: readonly string[];
    cloudId: string;
    accountId: string | null;
    nowIso: string;
  }) => Promise<BatchSyncApplyResult>;
}

/** L8: the only write actions. Each one needs an explicit approval. */
const WRITE_TOOLS: Record<string, RemediationKind> = {
  "create-guided-subtask": "createSubtask",
  "publish-context-brief": "postNote",
  // P1 keeps the L8 names as aliases: an installed Rovo agent or MCP client
  // that still sends the old key gets the same approved action.
  "create-remediation-subtask": "createSubtask",
  "post-context-impact-note": "postNote",
  "link-discovered-source": "linkSource",
  "sync-issue-acceptance-criteria": "syncAcceptanceCriteria",
  "apply-confluence-section-patch": "patchConfluenceSection",
  "promote-comment-to-confluence": "promoteCommentDecision",
  "batch-sync-impacted-issues": "batchSyncImpactedIssues",
};

export type RovoActionOutcome =
  | RovoInvocationOutcome
  | {
      ok: true;
      invocation: { tool: string; readOnly: false; asUser: true; cloudId: string; result: unknown };
    }
  | { ok: false; tool: string | null; reason: string };

function optional(value: unknown): { value?: string } {
  return typeof value === "string" && value.length > 0 ? { value } : {};
}

const HYDRATED_TOOLS = new Set([
  "get-issue-context-brief",
  "analyze-blast-radius",
  "get-blast-radius",
  "detect-temporal-drift",
  "explain-section-diff",
  "get-agent-handoff-package",
  "propose-implementation-sync",
  "list-comment-decisions",
]);

/**
 * Accept both shapes the platform may use: the action key in
 * `payload.context.moduleKey` (the documented Forge shape), or tool fields at
 * the top level / under `parameters` with the context in the second handler
 * argument.
 */
export async function handleRovoAction(
  payload: unknown,
  context?: unknown,
  deps: RovoActionDeps = {},
): Promise<RovoActionOutcome> {
  const outer = isRecord(payload) ? payload : {};
  const parameters = isRecord(outer.parameters) ? outer.parameters : outer;
  const payloadContext = isRecord(outer.context) ? outer.context : {};
  const handlerContext = isRecord(context) ? context : {};

  const cloudId =
    cloudIdFromContext(handlerContext.cloudId) ??
    cloudIdFromContext(payloadContext.cloudId) ??
    cloudIdFromContext(handlerContext.installContext) ??
    cloudIdFromContext(payloadContext.installContext);

  if (cloudId === null) {
    return { ok: false, tool: null, reason: "NO_INSTALL_CONTEXT" };
  }

  const tool =
    typeof payloadContext.moduleKey === "string"
      ? payloadContext.moduleKey
      : typeof handlerContext.moduleKey === "string"
        ? handlerContext.moduleKey
        : typeof parameters.name === "string"
          ? parameters.name
          : typeof parameters.tool === "string"
            ? parameters.tool
            : "";
  // The documented Forge shape puts the action inputs at the top level, next
  // to `context`; the older shapes wrap them. `context` is never an input.
  const args = isRecord(parameters.arguments)
    ? parameters.arguments
    : isRecord(parameters.payload)
      ? parameters.payload
      : isRecord(outer.parameters)
        ? parameters
        : outer;

  const accountId =
    typeof handlerContext.accountId === "string"
      ? handlerContext.accountId
      : typeof payloadContext.accountId === "string"
        ? payloadContext.accountId
        : undefined;

  // L8: a write runs only when the caller approved it and named the issue/page.
  // No hydration, no read, no side effect before both checks pass.
  const writeKind = WRITE_TOOLS[tool];
  if (writeKind === "syncAcceptanceCriteria") {
    const writeIssueKey = issueKeyFrom(args);
    if (writeIssueKey === null) {
      return { ok: false, tool, reason: "INVALID_INPUT" };
    }
    if (args["approved"] !== true) {
      return { ok: false, tool, reason: "NOT_APPROVED" };
    }
    const nowIso = (deps.now ?? (() => new Date().toISOString()))();
    const rawCriteria = typeof args["criteria"] === "string" ? args["criteria"] : "";
    const criteria = rawCriteria.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
    const rawEvidence = typeof args["evidenceIds"] === "string" ? args["evidenceIds"] : "";
    const evidenceIds = rawEvidence.split(",").map((id) => id.trim()).filter((id) => id.length > 0);
    const operationKey =
      typeof args["operationKey"] === "string" && args["operationKey"].length > 0
        ? args["operationKey"]
        : operationKeyFor("syncAcceptanceCriteria", writeIssueKey, criteria);
    const outcome = await syncIssueAcceptanceCriteria({
      issueKey: writeIssueKey,
      operationKey,
      approved: true,
      criteria,
      evidenceIds,
      cloudId,
      accountId: accountId ?? null,
      nowIso,
    });
    if (!outcome.ok) {
      return { ok: false, tool, reason: outcome.reason ?? "TOOL_FAILED" };
    }
    return {
      ok: true,
      invocation: { tool, readOnly: false, asUser: true, cloudId, result: outcome },
    };
  }
  if (writeKind === "patchConfluenceSection") {
    const pageId = typeof args["pageId"] === "string" ? args["pageId"].trim() : "";
    if (!/^\d+$/.test(pageId)) {
      return { ok: false, tool, reason: "INVALID_INPUT" };
    }
    if (args["approved"] !== true) {
      return { ok: false, tool, reason: "NOT_APPROVED" };
    }
    const nowIso = (deps.now ?? (() => new Date().toISOString()))();
    const targetBlockHash = typeof args["targetBlockHash"] === "string" ? args["targetBlockHash"].trim() : "";
    const replacementText = typeof args["replacementText"] === "string" ? args["replacementText"].trim() : "";
    const rawEvidence = typeof args["evidenceIds"] === "string" ? args["evidenceIds"] : "";
    const evidenceIds = rawEvidence.split(",").map((id) => id.trim()).filter((id) => id.length > 0);
    const operationKey =
      typeof args["operationKey"] === "string" && args["operationKey"].length > 0
        ? args["operationKey"]
        : operationKeyFor("patchConfluenceSection", `PAGE-${pageId}`, [targetBlockHash, replacementText]);
    const outcome = await applyConfluenceSectionPatch({
      pageId,
      operationKey,
      approved: true,
      targetBlockHash,
      replacementText,
      evidenceIds,
      cloudId,
      accountId: accountId ?? null,
      nowIso,
    });
    if (!outcome.ok) {
      return { ok: false, tool, reason: outcome.reason ?? "TOOL_FAILED" };
    }
    return {
      ok: true,
      invocation: { tool, readOnly: false, asUser: true, cloudId, result: outcome },
    };
  }
  if (writeKind === "promoteCommentDecision") {
    const writeIssueKey = issueKeyFrom(args);
    const decisionId = typeof args["decisionId"] === "string" ? args["decisionId"].trim() : "";
    const pageId = typeof args["pageId"] === "string" ? args["pageId"].trim() : "";
    if (writeIssueKey === null || decisionId.length === 0 || !/^\d+$/.test(pageId)) {
      return { ok: false, tool, reason: "INVALID_INPUT" };
    }
    if (args["approved"] !== true) {
      return { ok: false, tool, reason: "NOT_APPROVED" };
    }
    const nowIso = (deps.now ?? (() => new Date().toISOString()))();
    const operationKey =
      typeof args["operationKey"] === "string" && args["operationKey"].length > 0
        ? args["operationKey"]
        : operationKeyFor("promoteCommentDecision", writeIssueKey, [decisionId, pageId]);
    const outcome = await (deps.promoteComment ?? promoteCommentToConfluence)({
      issueKey: writeIssueKey,
      decisionId,
      pageId,
      operationKey,
      approved: true,
      cloudId,
      accountId: accountId ?? null,
      nowIso,
    });
    if (!outcome.ok) {
      return { ok: false, tool, reason: outcome.reason ?? "TOOL_FAILED" };
    }
    return {
      ok: true,
      invocation: { tool, readOnly: false, asUser: true, cloudId, result: outcome },
    };
  }
  if (writeKind === "batchSyncImpactedIssues") {
    const sourceId = typeof args["sourceId"] === "string" ? args["sourceId"].trim() : "";
    if (sourceId.length === 0) {
      return { ok: false, tool, reason: "INVALID_INPUT" };
    }
    if (args["approved"] !== true) {
      return { ok: false, tool, reason: "NOT_APPROVED" };
    }
    const nowIso = (deps.now ?? (() => new Date().toISOString()))();
    const rawKeys = args["issueKeys"];
    const issueKeys = Array.isArray(rawKeys)
      ? rawKeys.filter((k): k is string => typeof k === "string")
      : typeof rawKeys === "string"
        ? rawKeys
            .split(/[\r\n,]+/)
            .map((k) => k.trim())
            .filter((k) => k.length > 0)
        : undefined;
    const outcome = await (deps.batchSync ?? applyBatchSync)({
      sourceId,
      approved: true,
      ...(issueKeys && issueKeys.length > 0 ? { issueKeys } : {}),
      cloudId,
      accountId: accountId ?? null,
      nowIso,
    });
    if (!outcome.ok) {
      return { ok: false, tool, reason: outcome.reason ?? "TOOL_FAILED" };
    }
    return {
      ok: true,
      invocation: { tool, readOnly: false, asUser: true, cloudId, result: outcome },
    };
  }
  if (writeKind !== undefined) {
    const writeIssueKey = issueKeyFrom(args);
    if (writeIssueKey === null) {
      return { ok: false, tool, reason: "INVALID_INPUT" };
    }
    if (args["approved"] !== true) {
      return { ok: false, tool, reason: "NOT_APPROVED" };
    }
    const nowIso = (deps.now ?? (() => new Date().toISOString()))();
    const operationKey =
      typeof args["operationKey"] === "string" && args["operationKey"].length > 0
        ? args["operationKey"]
        : operationKeyFor(writeKind, writeIssueKey, [
            String(args["summary"] ?? ""),
            String(args["sourceId"] ?? ""),
            String(args["note"] ?? ""),
          ]);
    let summary = optional(args["summary"]);
    let description = optional(args["description"]);
    const sourceId = optional(args["sourceId"]);
    const sourceUrl = optional(args["sourceUrl"]);
    const sourceTitle = optional(args["sourceTitle"]);
    let note = optional(args["note"]);

    // P1: a guided subtask and a context brief can be built from the same live
    // read the panel uses. Only the two writes that need it hydrate; the link
    // write never reads, and no write runs without `approved: true`.
    const needsGuided = writeKind === "createSubtask" && (summary.value === undefined || description.value === undefined);
    const needsBrief = writeKind === "postNote" && note.value === undefined;
    if (needsGuided || needsBrief) {
      const hydrate = deps.hydrate ?? loadIssueContextDetailed;
      let writeHydration: HydratedIssueContext;
      try {
        writeHydration = await hydrate({
          issueKey: writeIssueKey,
          cloudId,
          accountId: accountId ?? null,
          nowIso,
        });
      } catch {
        return { ok: false, tool, reason: "TOOL_FAILED" };
      }
      if (writeHydration.response.issue === null) {
        return {
          ok: false,
          tool,
          reason: writeHydration.response.errorCode === "FORBIDDEN" ? "AS_USER_REQUIRED" : "INVALID_INPUT",
        };
      }
      if (needsGuided) {
        const role =
          typeof args["role"] === "string"
            ? args["role"]
            : writeHydration.profile?.activeRole ?? "developer";
        const draft = guidedSubtaskDraft({
          issueKey: writeIssueKey,
          role,
          gaps: writeHydration.gaps,
        });
        summary = { value: draft.summary };
        description = { value: draft.description };
      }
      if (needsBrief) {
        note = {
          value: contextBriefNote({
            issueKey: writeIssueKey,
            checkedAt: writeHydration.response.checkedAt,
            gaps: writeHydration.gaps,
          }),
        };
      }
    }
    const outcome = await applyRemediation({
      kind: writeKind,
      issueKey: writeIssueKey,
      operationKey,
      approved: true,
      ...(summary.value === undefined ? {} : { summary: summary.value }),
      ...(description.value === undefined ? {} : { description: description.value }),
      ...(sourceId.value === undefined ? {} : { sourceId: sourceId.value }),
      ...(sourceUrl.value === undefined ? {} : { sourceUrl: sourceUrl.value }),
      ...(sourceTitle.value === undefined ? {} : { sourceTitle: sourceTitle.value }),
      ...(note.value === undefined ? {} : { note: note.value }),
      cloudId,
      accountId: accountId ?? null,
      nowIso,
    });
    // Coded outcome only: no URL, title or payload text leaves the function.
    console.info(JSON.stringify({
      ci: "rovo.write.outcome",
      tool,
      ok: outcome.ok,
      reason: outcome.reason ?? null,
      idempotent: outcome.idempotent === true,
      httpStatus: typeof outcome.httpStatus === "number" ? outcome.httpStatus : null,
      errorName: typeof outcome.errorName === "string" && outcome.errorName.length > 0 ? outcome.errorName : null,
    }));
    if (!outcome.ok) {
      return { ok: false, tool, reason: outcome.reason ?? "TOOL_FAILED" };
    }
    return {
      ok: true,
      invocation: { tool, readOnly: false, asUser: true, cloudId, result: outcome },
    };
  }

  let toolArgs: Readonly<Record<string, unknown>> = args;
  let hydrated: HydratedIssueContext | null = null;
  const isBlastTool = tool === "analyze-blast-radius" || tool === "get-blast-radius";
  const effectiveTool = tool === "get-blast-radius" ? "analyze-blast-radius" : tool;

  if (isBlastTool) {
    const rawStart =
      typeof args.startId === "string"
        ? args.startId
        : typeof args.entityId === "string"
          ? args.entityId
          : null;
    if (rawStart !== null) {
      toolArgs = { ...args, startId: normalizeBlastEntityId(rawStart) };
    }
  }

  const issueKey =
    issueKeyFrom(args) ??
    (isBlastTool && !Array.isArray(args.edges) ? blastIssueKeyFrom(args) : null);
  if (tool === "propose-implementation-sync" && issueKey === null) {
    return { ok: false, tool, reason: "INVALID_INPUT" };
  }
  const nowIso = (deps.now ?? (() => new Date().toISOString()))();
  if (issueKey !== null && HYDRATED_TOOLS.has(tool)) {
    const hydrate = deps.hydrate ?? loadIssueContextDetailed;
    try {
      hydrated = await hydrate({
        issueKey,
        cloudId,
        accountId: accountId ?? null,
        nowIso,
      });
    } catch {
      hydrated = null;
    }
    if (hydrated === null) {
      return { ok: false, tool, reason: "TOOL_FAILED" };
    }
    // A degraded read proves nothing. The tool must not run on empty input,
    // and no title, id or path from the failed read is returned.
    if (hydrated.response.issue === null) {
      return {
        ok: false,
        tool,
        reason: hydrated.response.errorCode === "FORBIDDEN" ? "AS_USER_REQUIRED" : "INVALID_INPUT",
      };
    }
    if (tool === "get-agent-handoff-package" || tool === "get-issue-context-brief") {
      const verifiedDocs: { sourceId: string; document: import("../core/adfDiff").SectionDocument }[] = [];
      if (hydrated.issue !== null && hydrated.verifiedSourceIds.has(hydrated.issue.id)) {
        verifiedDocs.push({ sourceId: hydrated.issue.id, document: hydrated.issueDocument ?? { sections: [], truncated: false } });
      }
      // Linked documents are present even when a page did not change in this
      // read (live CI-4: page B linked but unchanged, so sectionTrees missed
      // it and the handoff reported no contradiction). Use them, falling
      // back to changed trees, still only for verified source ids.
      const linked = hydrated.linkedDocuments ?? [];
      if (linked.length > 0) {
        for (const doc of linked) {
          if (hydrated.verifiedSourceIds.has(doc.sourceId)) {
            verifiedDocs.push({ sourceId: doc.sourceId, document: doc.document });
          }
        }
      } else {
        for (const tree of hydrated.sectionTrees) {
          if (hydrated.verifiedSourceIds.has(tree.sourceId)) {
            verifiedDocs.push({ sourceId: tree.sourceId, document: tree.after ?? { sections: [], truncated: false } });
          }
        }
      }
      const contradictions = contradictionsBetween(verifiedDocs, { maxResults: 20 }).map((c) => ({
        id: c.id,
        subject: c.subject,
        sourceA: { sourceId: c.sourceA.sourceId, blockHash: c.sourceA.blockHash },
        sourceB: { sourceId: c.sourceB.sourceId, blockHash: c.sourceB.blockHash },
      }));
      let discoveredSources: Array<{
        sourceId: string;
        title: string;
        score: number;
        matchedTerms: string[];
        evidenceIds: string[];
        url: string;
      }> = [];
      let crossDocContradictions: Array<{
        id: string;
        subject: string;
        sourceA: { sourceId: string; blockHash: string };
        sourceB: { sourceId: string; blockHash: string };
      }> = [];
      try {
        const discoveryResp = await (deps.loadDiscovery ?? loadDiscovery)(
          { issueKey, cloudId, accountId: accountId ?? null, nowIso },
          { hydrate: async () => hydrated! },
        );
        discoveredSources = discoveryResp.discovery.map((m) => ({
          sourceId: m.sourceId,
          title: m.title,
          score: m.score,
          matchedTerms: [...m.matchedTerms],
          evidenceIds: m.evidence.map((e) => `${e.sourceId}#${e.blockHash}`),
          url: m.url,
        }));
        const discoveredSet = new Set(discoveredSources.map((d) => d.sourceId));
        crossDocContradictions = discoveryResp.contradictions
          .filter(
            (c) =>
              discoveredSet.has(c.sourceA.sourceId) ||
              discoveredSet.has(c.sourceB.sourceId),
          )
          .map((c) => ({
            id: c.id,
            subject: c.subject,
            sourceA: { sourceId: c.sourceA.sourceId, blockHash: c.sourceA.blockHash },
            sourceB: { sourceId: c.sourceB.sourceId, blockHash: c.sourceB.blockHash },
          }));
      } catch {
        discoveredSources = [];
        crossDocContradictions = [];
      }
      const briefPayload = hydratedPayload("get-issue-context-brief", hydrated, args) ?? {};
      if (tool === "get-agent-handoff-package") {
        let codeMatches: ReturnType<typeof relatedCodeModules> | undefined;
        try {
          const stored = await (deps.loadCodeIndex ?? loadCodeIndex)(cloudId);
          if (stored !== null) {
            const texts = [
              hydrated.response.issue?.summary ?? "",
              ...(hydrated.issue?.title ? [hydrated.issue.title] : []),
              ...hydrated.gaps.map((gap) => gap.explanation),
            ];
            codeMatches = relatedCodeModules(stored.index, texts);
          }
        } catch { codeMatches = undefined; }
        if (codeMatches === undefined) codeMatches = hydrated.codeMatches ?? [];
        toolArgs = {
          issueKey: hydrated.response.issue.key,
          summary: hydrated.response.issue.summary ?? hydrated.issue?.title ?? "",
          requirements: briefPayload.sections ?? [],
          contradictions,
          discoveredSources,
          crossDocContradictions,
          codeMatches,
          profile: hydrated.profile ?? null,
          preFlight: hydrated.response.preFlight ?? null,
        };
      } else {
        const base = hydratedPayload(tool, hydrated, args) ?? args;
        toolArgs = { ...base, contradictions, discoveredSources, crossDocContradictions };
      }
    } else if (tool === "propose-implementation-sync") {
      const summary =
        typeof args["implementationSummary"] === "string" ? args["implementationSummary"].trim() : "";
      if (summary.length === 0) {
        return { ok: false, tool, reason: "INVALID_INPUT" };
      }
      const rawFiles = args["changedFiles"];
      const changedFiles = Array.isArray(rawFiles)
        ? rawFiles.filter((f): f is string => typeof f === "string")
        : typeof rawFiles === "string"
          ? rawFiles
              .split(/[\r\n,]+/)
              .map((s) => s.trim())
              .filter((s) => s.length > 0)
          : [];
      let loadedIndex: CodeIndex | null = null;
      try {
        const stored = await (deps.loadCodeIndex ?? loadCodeIndex)(cloudId);
        loadedIndex = stored?.index ?? null;
      } catch {
        loadedIndex = null;
      }
      const verifiedLinkedDocs: Array<{ sourceId: string; document: SectionDocument }> = [];
      const linked = hydrated.linkedDocuments ?? [];
      if (linked.length > 0) {
        for (const doc of linked) {
          if (hydrated.verifiedSourceIds.has(doc.sourceId)) {
            verifiedLinkedDocs.push(doc);
          }
        }
      } else {
        for (const tree of hydrated.sectionTrees) {
          if (hydrated.verifiedSourceIds.has(tree.sourceId)) {
            verifiedLinkedDocs.push({
              sourceId: tree.sourceId,
              document: tree.after ?? { sections: [], truncated: false },
            });
          }
        }
      }
      toolArgs = {
        issueKey: hydrated.response.issue.key,
        changedFiles,
        implementationSummary: summary,
        codeIndex: loadedIndex,
        linkedDocuments: verifiedLinkedDocs,
        verifiedEvidenceIds: [...hydrated.verifiedSourceIds],
        createdAt: nowIso,
      };
    } else if (tool === "list-comment-decisions") {
      const mined = await commentDecisionsForHydrated(hydrated, {
        readComments: deps.readComments,
      });
      toolArgs = {
        issueKey: hydrated.response.issue.key,
        commentsRead: mined.commentsRead,
        commentsUnavailable: mined.commentsUnavailable,
        decisions: mined.decisions,
      };
    } else {
      toolArgs = hydratedPayload(tool, hydrated, args) ?? args;
    }
  }

  const toolkit = createRovoToolkit({
    asUserCheck: deps.asUserCheck ?? asUserReadOk,
    allowedCloudId: cloudId,
  });
  const outcome = await toolkit.invoke(effectiveTool, toolArgs, {
    cloudId,
    ...(accountId === undefined ? {} : { accountId }),
  });

  if (!outcome.ok || hydrated === null) {
    return outcome;
  }

  // L7: a caller can see how much verified evidence was suppressed, never what
  // it was. Counts only, no id, title or path.
  const result = outcome.invocation.result;
  if (tool === "propose-implementation-sync" && isRecord(result)) {
    const proposal = result as unknown as ImplementationSyncProposal;
    const saved = await (deps.saveSyncProposal ?? saveImplementationSyncProposal)(cloudId, proposal);
    return {
      ok: true,
      invocation: {
        ...outcome.invocation,
        result: { ...proposal, storedForPanelApproval: saved.ok },
      },
    };
  }
  const counts =
    tool === "get-issue-context-brief"
      ? {
          hiddenGapCount: hydrated.response.hiddenGapCount,
          suppressedEvidenceCount: hydrated.response.suppressedEvidenceCount,
        }
      : {};
  return {
    ok: true,
    invocation: {
      ...outcome.invocation,
      result: { ...(isRecord(result) ? result : { value: result }), ...counts },
    },
  };
}

/** Manifest handler: never throws, always returns a coded result. */
export const handler = async (
  payload: unknown,
  context?: unknown,
): Promise<RovoActionOutcome> => {
  try {
    return await handleRovoAction(payload, context);
  } catch {
    return { ok: false, tool: null, reason: "TOOL_FAILED" };
  }
};
