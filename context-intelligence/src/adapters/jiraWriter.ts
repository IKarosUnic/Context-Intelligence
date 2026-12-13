/**
 * P3: Direct Jira Acceptance Criteria editor (preview + human-approved PUT).
 *
 * Always executes `api.asUser()`, never `asApp()`, requires `approved: true`,
 * preserves all non-AC sections of the existing ADF description, and is
 * idempotent per `operationKey`.
 */

import api, { assumeTrustedRoute } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { createEntityStore, type EntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { appendAudit, buildAuditRecord } from "../core/audit";
import { systemClock, uuidIds, type Clock, type IdFactory } from "../core/hooks";
import type { TextDiffSegment } from "../core/adfDiff";
import { planAcceptanceCriteriaSync } from "../rovo/remediation";

export interface SyncAcceptanceCriteriaInput {
  issueKey: string;
  operationKey: string;
  approved: boolean;
  criteria: readonly string[];
  evidenceIds: readonly string[];
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

export interface JiraWriterResult {
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
  preview?: string;
  diffMode?: "words" | "lines";
  diffSegments?: TextDiffSegment[];
  beforeText?: string;
  afterText?: string;
  httpStatus?: number;
  errorName?: string;
}

export interface JiraWriterDeps {
  readIssue?: (issueKey: string) => Promise<{ ok: true; description: unknown } | { ok: false; status: number }>;
  updateIssue?: (
    path: string,
    body: Record<string, unknown>,
  ) => Promise<{ ok: true } | { ok: false; status: number; errorName: string }>;
  store?: EntityStore;
  clock?: Clock;
  ids?: IdFactory;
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

async function readIssueAsUser(
  issueKey: string,
): Promise<{ ok: true; description: unknown } | { ok: false; status: number }> {
  try {
    const response = (await api
      .asUser()
      .requestJira(assumeTrustedRoute(`/rest/api/3/issue/${issueKey}?fields=description`), {
        headers: { Accept: "application/json" },
      })) as unknown as HttpResult;
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const body = (await response.json()) as { fields?: { description?: unknown } };
    return { ok: true, description: body?.fields?.description ?? null };
  } catch {
    return { ok: false, status: 0 };
  }
}

async function updateIssueAsUser(
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; status: number; errorName: string }> {
  try {
    const response = (await api.asUser().requestJira(assumeTrustedRoute(path), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    })) as unknown as HttpResult;
    if (!response.ok) {
      return { ok: false, status: response.status, errorName: "" };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      errorName: error instanceof Error && error.name.length > 0 ? error.name : "UnknownError",
    };
  }
}

export async function previewIssueAcceptanceCriteria(
  input: Omit<SyncAcceptanceCriteriaInput, "approved" | "cloudId" | "accountId" | "nowIso">,
  deps: JiraWriterDeps = {},
): Promise<JiraWriterResult> {
  const issueKey = input.issueKey.trim().toUpperCase();
  const read = await (deps.readIssue ?? readIssueAsUser)(issueKey);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.status === 403 ? "AS_USER_REQUIRED" : read.status === 404 ? "TARGET_NOT_FOUND" : "READ_FAILED",
      httpStatus: read.status,
    };
  }
  const planned = planAcceptanceCriteriaSync({
    issueKey,
    operationKey: input.operationKey,
    approved: true,
    existingDescription: read.description,
    criteria: input.criteria,
    evidenceIds: input.evidenceIds,
  });
  if (!planned.ok) {
    return { ok: false, reason: planned.reason };
  }
  return {
    ok: true,
    preview: planned.plan.preview,
    diffMode: planned.plan.diffMode,
    diffSegments: planned.plan.diffSegments,
    beforeText: planned.plan.beforeText,
    afterText: planned.plan.afterText,
  };
}

export async function syncIssueAcceptanceCriteria(
  input: SyncAcceptanceCriteriaInput,
  deps: JiraWriterDeps = {},
): Promise<JiraWriterResult> {
  if (input.approved !== true) {
    return { ok: false, reason: "NOT_APPROVED" };
  }
  if (input.cloudId.length === 0) {
    return { ok: false, reason: "NO_CONTEXT" };
  }
  const issueKey = input.issueKey.trim().toUpperCase();
  const store = deps.store ?? defaultStore(input.cloudId);
  try {
    const existing = await store.get<Record<string, unknown>>("ci-remediation", input.operationKey);
    if (existing !== undefined) {
      return {
        ok: true,
        idempotent: true,
        preview: typeof existing["preview"] === "string" ? existing["preview"] : undefined,
      };
    }
  } catch {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }

  const read = await (deps.readIssue ?? readIssueAsUser)(issueKey);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.status === 403 ? "AS_USER_REQUIRED" : read.status === 404 ? "TARGET_NOT_FOUND" : "READ_FAILED",
      httpStatus: read.status,
    };
  }

  const planned = planAcceptanceCriteriaSync({
    issueKey,
    operationKey: input.operationKey,
    approved: true,
    existingDescription: read.description,
    criteria: input.criteria,
    evidenceIds: input.evidenceIds,
  });
  if (!planned.ok) {
    return { ok: false, reason: planned.reason };
  }

  const updated = await (deps.updateIssue ?? updateIssueAsUser)(
    planned.plan.payload.path,
    planned.plan.payload.body,
  );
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

  try {
    await store.put("ci-remediation", input.operationKey, {
      cloudId: input.cloudId,
      operationKey: input.operationKey,
      kind: "syncAcceptanceCriteria",
      issueKey,
      at: input.nowIso,
      preview: planned.plan.preview,
      result: { ok: true, issueKey },
    });
    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId: input.cloudId,
          actor: "user",
          action: "remediation.syncAcceptanceCriteria",
          targetId: input.accountId === null ? issueKey : `${issueKey}#${input.accountId}`,
        },
        deps.clock ?? systemClock,
        deps.ids ?? uuidIds,
      ),
    );
  } catch {
    return {
      ok: true,
      preview: planned.plan.preview,
      diffMode: planned.plan.diffMode,
      diffSegments: planned.plan.diffSegments,
      reason: "WRITE_DONE_NOT_RECORDED",
    };
  }

  return {
    ok: true,
    preview: planned.plan.preview,
    diffMode: planned.plan.diffMode,
    diffSegments: planned.plan.diffSegments,
    beforeText: planned.plan.beforeText,
    afterText: planned.plan.afterText,
  };
}
