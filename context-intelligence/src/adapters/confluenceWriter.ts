/**
 * P3: Direct Confluence section/block patcher (preview + human-approved PUT).
 *
 * Re-reads the page via `api.asUser()` to get the current `version.number`,
 * replaces ONLY the targeted block matching `targetBlockHash`, and sends
 * `PUT /wiki/api/v2/pages/{id}` with `version.number + 1`.
 */

import api, { assumeTrustedRoute } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { createEntityStore, type EntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { appendAudit, buildAuditRecord } from "../core/audit";
import { systemClock, uuidIds, type Clock, type IdFactory } from "../core/hooks";
import { blockHashOf, diffBlockText, type TextDiffSegment } from "../core/adfDiff";
import { insertDecisionIntoStorage, type CommentDecision } from "../core/commentDecisions";
import { xhtmlToText } from "../core/xhtml";
import { loadCommentDecisions } from "./discoveryContext";

export interface PatchConfluenceSectionInput {
  pageId: string;
  operationKey: string;
  approved: boolean;
  targetBlockHash: string;
  replacementText: string;
  evidenceIds: readonly string[];
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

export interface ConfluenceWriterResult {
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
  preview?: string;
  diffMode?: "words" | "lines";
  diffSegments?: TextDiffSegment[];
  beforeText?: string;
  afterText?: string;
  versionNumber?: number;
  httpStatus?: number;
  errorName?: string;
}

export interface ConfluencePageState {
  id: string;
  title: string;
  status: string;
  versionNumber: number;
  storageXhtml: string;
}

export interface ConfluenceWriterDeps {
  readPage?: (pageId: string) => Promise<{ ok: true; page: ConfluencePageState } | { ok: false; status: number }>;
  updatePage?: (
    pageId: string,
    body: Record<string, unknown>,
  ) => Promise<{ ok: true; versionNumber: number } | { ok: false; status: number; errorName: string }>;
  store?: EntityStore;
  clock?: Clock;
  ids?: IdFactory;
}

const PAGE_ID = /^\d+$/;
const BLOCK_HASH = /^[0-9a-f]{16}$/i;
const OPERATION_KEY = /^[A-Za-z0-9:._-]{8,160}$/;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Pure block-level patch over Confluence storage XHTML. Matches the first block
 * whose normalised `blockHashOf` equals `targetBlockHash` and replaces only
 * that block's inner content, preserving all surrounding markup and sections.
 */
export function patchConfluenceStorageBlock(
  storageXhtml: string,
  targetBlockHash: string,
  replacementText: string,
):
  | {
      ok: true;
      patchedXhtml: string;
      beforeText: string;
      afterText: string;
      diffMode: "words" | "lines";
      diffSegments: TextDiffSegment[];
    }
  | { ok: false; reason: "BLOCK_NOT_FOUND" } {
  const target = targetBlockHash.trim().toLowerCase();
  const blockRegex = /<(p|li|td|th|blockquote|pre)(\b[^>]*)>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(storageXhtml)) !== null) {
    const tag = match[1]!;
    const attrs = match[2] ?? "";
    const inner = match[3] ?? "";
    const beforeText = xhtmlToText(inner).replace(/[ \t\r\n]+/g, " ").trim();
    if (beforeText.length === 0) {
      continue;
    }
    if (blockHashOf(beforeText) === target) {
      const afterText = replacementText.replace(/[ \t\r\n]+/g, " ").trim();
      const replaced = `<${tag}${attrs}>${escapeXml(afterText)}</${tag}>`;
      const patchedXhtml =
        storageXhtml.slice(0, match.index) +
        replaced +
        storageXhtml.slice(match.index + match[0].length);
      const diff = diffBlockText(beforeText, afterText);
      return {
        ok: true,
        patchedXhtml,
        beforeText,
        afterText,
        diffMode: diff.mode,
        diffSegments: diff.segments,
      };
    }
  }
  return { ok: false, reason: "BLOCK_NOT_FOUND" };
}

interface HttpResult {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function defaultStore(cloudId: string): EntityStore {
  return createEntityStore({
    backend: createKvsBackend({
      client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
      beginsWith: WhereConditions.beginsWith,
    }),
    cloudId,
    clock: systemClock,
  });
}

export async function readPageAsUser(
  pageId: string,
): Promise<{ ok: true; page: ConfluencePageState } | { ok: false; status: number }> {
  try {
    const response = (await api
      .asUser()
      .requestConfluence(assumeTrustedRoute(`/wiki/api/v2/pages/${pageId}?body-format=storage`), {
        headers: { Accept: "application/json" },
      })) as unknown as HttpResult;
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const raw = (await response.json()) as {
      id?: unknown;
      title?: unknown;
      status?: unknown;
      version?: { number?: unknown };
      body?: { storage?: { value?: unknown } };
    };
    const storageXhtml = typeof raw?.body?.storage?.value === "string" ? raw.body.storage.value : "";
    const versionNumber =
      typeof raw?.version?.number === "number" && Number.isFinite(raw.version.number)
        ? raw.version.number
        : 1;
    return {
      ok: true,
      page: {
        id: typeof raw?.id === "string" ? raw.id : pageId,
        title: typeof raw?.title === "string" ? raw.title : `Page ${pageId}`,
        status: typeof raw?.status === "string" ? raw.status : "current",
        versionNumber,
        storageXhtml,
      },
    };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function updatePageAsUser(
  pageId: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; versionNumber: number } | { ok: false; status: number; errorName: string }> {
  try {
    const response = (await api
      .asUser()
      .requestConfluence(assumeTrustedRoute(`/wiki/api/v2/pages/${pageId}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      })) as unknown as HttpResult;
    if (!response.ok) {
      return { ok: false, status: response.status, errorName: "" };
    }
    const raw = (await response.json().catch(() => ({}))) as { version?: { number?: unknown } };
    const nextVersion =
      typeof raw?.version?.number === "number" ? raw.version.number : 0;
    return { ok: true, versionNumber: nextVersion };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      errorName: error instanceof Error && error.name.length > 0 ? error.name : "UnknownError",
    };
  }
}

export async function previewConfluenceSectionPatch(
  input: Omit<PatchConfluenceSectionInput, "approved" | "cloudId" | "accountId" | "nowIso">,
  deps: ConfluenceWriterDeps = {},
): Promise<ConfluenceWriterResult> {
  const pageId = input.pageId.trim();
  const targetBlockHash = input.targetBlockHash.trim().toLowerCase();
  const replacementText = input.replacementText.trim();
  if (!PAGE_ID.test(pageId) || !BLOCK_HASH.test(targetBlockHash) || replacementText.length === 0) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  const read = await (deps.readPage ?? readPageAsUser)(pageId);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.status === 403 ? "AS_USER_REQUIRED" : read.status === 404 ? "TARGET_NOT_FOUND" : "READ_FAILED",
      httpStatus: read.status,
    };
  }
  const patched = patchConfluenceStorageBlock(
    read.page.storageXhtml,
    targetBlockHash,
    replacementText,
  );
  if (!patched.ok) {
    return { ok: false, reason: patched.reason };
  }
  const nextVersion = read.page.versionNumber + 1;
  const preview = [
    `Patch Confluence page:${pageId} ("${read.page.title}") v${read.page.versionNumber} → v${nextVersion}`,
    `Target block: #${targetBlockHash}`,
    `Evidence: ${input.evidenceIds.join(", ") || "none recorded"}`,
    `Before: ${patched.beforeText}`,
    `After: ${patched.afterText}`,
  ].join("\n");
  return {
    ok: true,
    preview,
    diffMode: patched.diffMode,
    diffSegments: patched.diffSegments,
    beforeText: patched.beforeText,
    afterText: patched.afterText,
    versionNumber: nextVersion,
  };
}

export async function applyConfluenceSectionPatch(
  input: PatchConfluenceSectionInput,
  deps: ConfluenceWriterDeps = {},
): Promise<ConfluenceWriterResult> {
  if (input.approved !== true) {
    return { ok: false, reason: "NOT_APPROVED" };
  }
  const pageId = input.pageId.trim();
  const targetBlockHash = input.targetBlockHash.trim().toLowerCase();
  const replacementText = input.replacementText.trim();
  if (
    !PAGE_ID.test(pageId) ||
    !OPERATION_KEY.test(input.operationKey) ||
    !BLOCK_HASH.test(targetBlockHash) ||
    replacementText.length === 0
  ) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  if (input.cloudId.length === 0) {
    return { ok: false, reason: "NO_CONTEXT" };
  }

  const store = deps.store ?? defaultStore(input.cloudId);
  try {
    const existing = await store.get<Record<string, unknown>>("ci-remediation", input.operationKey);
    if (existing !== undefined) {
      return {
        ok: true,
        idempotent: true,
        preview: typeof existing["preview"] === "string" ? existing["preview"] : undefined,
        versionNumber:
          typeof existing["versionNumber"] === "number" ? existing["versionNumber"] : undefined,
      };
    }
  } catch {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }

  const read = await (deps.readPage ?? readPageAsUser)(pageId);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.status === 403 ? "AS_USER_REQUIRED" : read.status === 404 ? "TARGET_NOT_FOUND" : "READ_FAILED",
      httpStatus: read.status,
    };
  }

  const patched = patchConfluenceStorageBlock(
    read.page.storageXhtml,
    targetBlockHash,
    replacementText,
  );
  if (!patched.ok) {
    return { ok: false, reason: patched.reason };
  }

  const nextVersion = read.page.versionNumber + 1;
  const body: Record<string, unknown> = {
    id: read.page.id,
    status: read.page.status,
    title: read.page.title,
    body: {
      representation: "storage",
      value: patched.patchedXhtml,
    },
    version: {
      number: nextVersion,
      message: `Context Intelligence approved patch (#${targetBlockHash})`,
    },
  };

  const updated = await (deps.updatePage ?? updatePageAsUser)(pageId, body);
  if (!updated.ok) {
    if (updated.status === 403) {
      return { ok: false, reason: "AS_USER_REQUIRED", httpStatus: 403 };
    }
    if (updated.status === 404) {
      return { ok: false, reason: "TARGET_NOT_FOUND", httpStatus: 404 };
    }
    return {
      ok: false,
      reason: "WRITE_FAILED",
      httpStatus: updated.status,
      errorName: updated.errorName,
    };
  }

  const finalVersion = updated.versionNumber > 0 ? updated.versionNumber : nextVersion;
  const preview = [
    `Patched Confluence page:${pageId} ("${read.page.title}") v${read.page.versionNumber} → v${finalVersion}`,
    `Target block: #${targetBlockHash}`,
    `Before: ${patched.beforeText}`,
    `After: ${patched.afterText}`,
  ].join("\n");

  try {
    await store.put("ci-remediation", input.operationKey, {
      cloudId: input.cloudId,
      operationKey: input.operationKey,
      kind: "applyConfluenceSectionPatch",
      pageId,
      targetBlockHash,
      versionNumber: finalVersion,
      at: input.nowIso,
      preview,
    });
    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId: input.cloudId,
          actor: "user",
          action: "remediation.applyConfluenceSectionPatch",
          targetId: input.accountId === null ? `page:${pageId}` : `page:${pageId}#${input.accountId}`,
        },
        deps.clock ?? systemClock,
        deps.ids ?? uuidIds,
      ),
    );
  } catch {
    return {
      ok: true,
      preview,
      diffMode: patched.diffMode,
      diffSegments: patched.diffSegments,
      versionNumber: finalVersion,
      reason: "WRITE_DONE_NOT_RECORDED",
    };
  }

  return {
    ok: true,
    preview,
    diffMode: patched.diffMode,
    diffSegments: patched.diffSegments,
    beforeText: patched.beforeText,
    afterText: patched.afterText,
    versionNumber: finalVersion,
  };
}

export interface PromoteCommentInput {
  issueKey: string;
  decisionId: string;
  pageId: string;
  operationKey: string;
  approved: boolean;
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

export interface PromoteCommentDeps extends ConfluenceWriterDeps {
  resolveDecision?: (issueKey: string, decisionId: string) => Promise<CommentDecision | null>;
}

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
const DECISION_ID_RE = /^cd:[0-9a-f]{12}$/i;

export async function previewPromoteCommentDecision(
  input: Omit<PromoteCommentInput, "approved">,
  deps: PromoteCommentDeps = {},
): Promise<ConfluenceWriterResult> {
  const issueKey = input.issueKey.trim().toUpperCase();
  const decisionId = input.decisionId.trim().toLowerCase();
  const pageId = input.pageId.trim();
  if (!ISSUE_KEY_RE.test(issueKey) || !DECISION_ID_RE.test(decisionId) || !PAGE_ID.test(pageId)) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  const decision = deps.resolveDecision
    ? await deps.resolveDecision(issueKey, decisionId)
    : (
        await loadCommentDecisions({
          issueKey,
          cloudId: input.cloudId,
          accountId: input.accountId,
          nowIso: input.nowIso,
        })
      ).decisions.find((d) => d.id.toLowerCase() === decisionId) ?? null;

  if (decision === null) {
    return { ok: false, reason: "DECISION_NOT_FOUND" };
  }
  if (decision.targetPageId !== pageId) {
    return { ok: false, reason: "INVALID_INPUT" };
  }

  const read = await (deps.readPage ?? readPageAsUser)(pageId);
  if (!read.ok) {
    return {
      ok: false,
      reason:
        read.status === 403
          ? "AS_USER_REQUIRED"
          : read.status === 404
            ? "TARGET_NOT_FOUND"
            : "READ_FAILED",
      httpStatus: read.status,
    };
  }

  const inserted = insertDecisionIntoStorage(read.page.storageXhtml, decision);
  if (!inserted.ok) {
    return { ok: false, reason: inserted.reason };
  }

  const nextVersion = read.page.versionNumber + 1;
  const diff = diffBlockText("", inserted.afterText);
  const preview = [
    `Promote decision ${decision.id} from ${issueKey} to Confluence page:${pageId} ("${read.page.title}") v${read.page.versionNumber} → v${nextVersion}`,
    `Evidence: ${decision.evidenceIds.join(", ")}`,
    `Insert: ${inserted.afterText}`,
  ].join("\n");

  return {
    ok: true,
    preview,
    diffMode: diff.mode,
    diffSegments: diff.segments,
    beforeText: "",
    afterText: inserted.afterText,
    versionNumber: nextVersion,
  };
}

export async function promoteCommentToConfluence(
  input: PromoteCommentInput,
  deps: PromoteCommentDeps = {},
): Promise<ConfluenceWriterResult> {
  if (input.approved !== true) {
    return { ok: false, reason: "NOT_APPROVED" };
  }
  const issueKey = input.issueKey.trim().toUpperCase();
  const decisionId = input.decisionId.trim().toLowerCase();
  const pageId = input.pageId.trim();
  if (
    !ISSUE_KEY_RE.test(issueKey) ||
    !DECISION_ID_RE.test(decisionId) ||
    !PAGE_ID.test(pageId) ||
    !OPERATION_KEY.test(input.operationKey)
  ) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  if (input.cloudId.length === 0) {
    return { ok: false, reason: "NO_CONTEXT" };
  }

  const store = deps.store ?? defaultStore(input.cloudId);
  try {
    const existing = await store.get<Record<string, unknown>>("ci-remediation", input.operationKey);
    if (existing !== undefined) {
      return {
        ok: true,
        idempotent: true,
        preview: typeof existing["preview"] === "string" ? existing["preview"] : undefined,
        versionNumber:
          typeof existing["versionNumber"] === "number" ? existing["versionNumber"] : undefined,
      };
    }
  } catch {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }

  const decision = deps.resolveDecision
    ? await deps.resolveDecision(issueKey, decisionId)
    : (
        await loadCommentDecisions({
          issueKey,
          cloudId: input.cloudId,
          accountId: input.accountId,
          nowIso: input.nowIso,
        })
      ).decisions.find((d) => d.id.toLowerCase() === decisionId) ?? null;

  if (decision === null) {
    return { ok: false, reason: "DECISION_NOT_FOUND" };
  }
  if (decision.targetPageId !== pageId) {
    return { ok: false, reason: "INVALID_INPUT" };
  }

  const read = await (deps.readPage ?? readPageAsUser)(pageId);
  if (!read.ok) {
    return {
      ok: false,
      reason:
        read.status === 403
          ? "AS_USER_REQUIRED"
          : read.status === 404
            ? "TARGET_NOT_FOUND"
            : "READ_FAILED",
      httpStatus: read.status,
    };
  }

  const inserted = insertDecisionIntoStorage(read.page.storageXhtml, decision);
  if (!inserted.ok) {
    return { ok: false, reason: inserted.reason };
  }

  const nextVersion = read.page.versionNumber + 1;
  const body: Record<string, unknown> = {
    id: read.page.id,
    status: read.page.status,
    title: read.page.title,
    body: {
      representation: "storage",
      value: inserted.patchedXhtml,
    },
    version: {
      number: nextVersion,
      message: `Context Intelligence: decisión promovida desde ${issueKey}`,
    },
  };

  const updated = await (deps.updatePage ?? updatePageAsUser)(pageId, body);
  if (!updated.ok) {
    if (updated.status === 403) {
      return { ok: false, reason: "AS_USER_REQUIRED", httpStatus: 403 };
    }
    if (updated.status === 404) {
      return { ok: false, reason: "TARGET_NOT_FOUND", httpStatus: 404 };
    }
    return {
      ok: false,
      reason: "WRITE_FAILED",
      httpStatus: updated.status,
      errorName: updated.errorName,
    };
  }

  const finalVersion = updated.versionNumber > 0 ? updated.versionNumber : nextVersion;
  const diff = diffBlockText("", inserted.afterText);
  const preview = [
    `Promoted decision ${decision.id} from ${issueKey} to Confluence page:${pageId} ("${read.page.title}") v${read.page.versionNumber} → v${finalVersion}`,
    `Evidence: ${decision.evidenceIds.join(", ")}`,
    `Insert: ${inserted.afterText}`,
  ].join("\n");

  try {
    await store.put("ci-remediation", input.operationKey, {
      cloudId: input.cloudId,
      operationKey: input.operationKey,
      kind: "promoteCommentToConfluence",
      pageId,
      issueKey,
      decisionId,
      versionNumber: finalVersion,
      at: input.nowIso,
      preview,
    });
    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId: input.cloudId,
          actor: "user",
          action: "remediation.promoteCommentToConfluence",
          targetId:
            input.accountId === null ? `page:${pageId}` : `page:${pageId}#${input.accountId}`,
        },
        deps.clock ?? systemClock,
        deps.ids ?? uuidIds,
      ),
    );
  } catch {
    return {
      ok: true,
      preview,
      diffMode: diff.mode,
      diffSegments: diff.segments,
      afterText: inserted.afterText,
      versionNumber: finalVersion,
      reason: "WRITE_DONE_NOT_RECORDED",
    };
  }

  return {
    ok: true,
    preview,
    diffMode: diff.mode,
    diffSegments: diff.segments,
    beforeText: "",
    afterText: inserted.afterText,
    versionNumber: finalVersion,
  };
}
