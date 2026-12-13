/**
 * L8: the only write path in the app.
 *
 * Every call:
 * - is `asUser()`, never `asApp()`;
 * - needs an explicit approval and a stable operation key;
 * - stores the result under that key before it returns, so a repeated click
 *   is idempotent;
 * - leaves one audit row.
 *
 * Nothing here is imported by a trigger or the scheduled sweep.
 */

import api, { assumeTrustedRoute, route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { createEntityStore, type EntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { appendAudit, buildAuditRecord } from "../core/audit";
import { systemClock, uuidIds } from "../core/hooks";
import {
  planRemediation,
  projectKeyOf,
  type RemediationInput,
} from "../rovo/remediation";

export interface ApplyRemediationInput extends RemediationInput {
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

export interface RemediationResult {
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
  preview?: string;
  result?: unknown;
  /** HTTP status of a failed Jira write (never the body). */
  httpStatus?: number;
  /** Error name of a failed Jira write when no response arrived. */
  errorName?: string;
}

interface HttpResult {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function backendFromKvs() {
  return createKvsBackend({
    client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
    beginsWith: WhereConditions.beginsWith,
  });
}

function storeFor(cloudId: string): EntityStore {
  return createEntityStore({ backend: backendFromKvs(), cloudId, clock: systemClock });
}

/** First subtask issue type of the project, or null when the project has none. */
async function subtaskTypeName(user: ReturnType<typeof api.asUser>, projectKey: string): Promise<string | null> {
  try {
    const response: HttpResult = await user.requestJira(
      route`/rest/api/3/issue/createmeta?projectKeys=${projectKey}&expand=projects.issuetypes`,
    );
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as {
      projects?: Array<{ issuetypes?: Array<{ name?: unknown; subtask?: unknown }> }>;
    };
    for (const project of body.projects ?? []) {
      for (const type of project.issuetypes ?? []) {
        if (type.subtask === true && typeof type.name === "string") {
          return type.name;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function send(
  user: ReturnType<typeof api.asUser>,
  method: "POST",
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; body: unknown } | { ok: false; status: number; errorName: string }> {
  try {
    // The plan path is built by this app from a validated issue key, never
    // from caller text. `route` encodeURIComponent's each interpolation, so
    // `route`${path}` encoded every slash and Jira returned nothing (live
    // 2026-12-13, status 0). assumeTrustedRoute keeps the path as a path.
    const response = (await user.requestJira(assumeTrustedRoute(path), {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    })) as unknown as HttpResult;
    if (!response.ok) {
      return { ok: false, status: response.status, errorName: "" };
    }
    return { ok: true, body: await response.json().catch(() => ({})) };
  } catch (error) {
    const errorName =
      error instanceof Error && error.name.length > 0 ? error.name : "UnknownError";
    return { ok: false, status: 0, errorName };
  }
}

export async function applyRemediation(input: ApplyRemediationInput): Promise<RemediationResult> {
  const planned = planRemediation(input);
  if (!planned.ok) {
    return { ok: false, reason: planned.reason };
  }
  if (input.cloudId.length === 0) {
    return { ok: false, reason: "NO_CONTEXT" };
  }

  const store = storeFor(input.cloudId);
  const key = planned.plan.operationKey;
  try {
    const existing = await store.get<Record<string, unknown>>("ci-remediation", key);
    if (existing !== undefined) {
      return {
        ok: true,
        idempotent: true,
        preview: planned.plan.preview,
        result: existing["result"],
      };
    }
  } catch {
    // A failed read cannot prove the write did not happen. Refuse.
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }

  const user = api.asUser();
  const body = { ...planned.plan.payload.body } as Record<string, unknown>;

  if (planned.plan.kind === "createSubtask") {
    const fields = { ...(body["fields"] as Record<string, unknown>) };
    const typeName = await subtaskTypeName(user, projectKeyOf(planned.plan.issueKey));
    if (typeName === null) {
      return { ok: false, reason: "NO_SUBTASK_TYPE" };
    }
    fields["issuetype"] = { name: typeName };
    body["fields"] = fields;
  }

  const sent = await send(user, planned.plan.payload.method, planned.plan.payload.path, body);
  if (!sent.ok) {
    if (sent.status === 403) {
      return { ok: false, reason: "AS_USER_REQUIRED" };
    }
    if (sent.status === 404) {
      return { ok: false, reason: "TARGET_NOT_FOUND", httpStatus: sent.status, errorName: sent.errorName };
    }
    return { ok: false, reason: "WRITE_FAILED", httpStatus: sent.status, errorName: sent.errorName };
  }

  try {
    await store.put("ci-remediation", key, {
      cloudId: input.cloudId,
      operationKey: key,
      kind: planned.plan.kind,
      issueKey: planned.plan.issueKey,
      at: input.nowIso,
      result: sent.body,
    });
    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId: input.cloudId,
          actor: "user",
          action: `remediation.${planned.plan.kind}`,
          targetId: input.accountId === null ? planned.plan.issueKey : `${planned.plan.issueKey}#${input.accountId}`,
        },
        systemClock,
        uuidIds,
      ),
    );
  } catch {
    // The write happened; only the record did not. Say so plainly.
    return {
      ok: true,
      preview: planned.plan.preview,
      reason: "WRITE_DONE_NOT_RECORDED",
      result: sent.body,
    };
  }

  return { ok: true, preview: planned.plan.preview, result: sent.body };
}

/** Preview only: no write, no store read. */
export function previewRemediation(input: RemediationInput): RemediationResult {
  // A preview writes nothing, so it builds the plan even before the user
  // approves. `applyRemediation` still refuses anything not approved.
  const planned = planRemediation({ ...input, approved: true });
  if (!planned.ok) {
    return { ok: false, reason: planned.reason };
  }
  return {
    ok: true,
    preview: planned.plan.preview,
    result: { operationKey: planned.plan.operationKey, payload: planned.plan.payload },
  };
}
