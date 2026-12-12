/**
 * `getIssueContext` resolver (steps 2.2–2.5).
 *
 * Thin: validate the request, call the Forge binding, always return a typed
 * response. A failure becomes an honest degraded response, never an invented
 * verdict.
 */

import type Resolver from "@forge/resolver";
import { degradedResponse, type IssueContextResponse } from "../core/panel";
import { sanitizeIssueKey } from "../shared/status";
import { loadIssueContext } from "../adapters/forgeContext";
import { normaliseProfile } from "../core/humanContext";
import { createEntityStore } from "../adapters/store";
import { createKvsBackend } from "../adapters/kvsBackend";
import { createRepositories } from "../adapters/repositories";
import { createDlq } from "../adapters/dlq";
import kvs, { WhereConditions } from "@forge/kvs";
import { systemClock } from "../core/hooks";

interface ContextRequest {
  payload?: Record<string, unknown>;
  context?: {
    cloudId?: unknown;
    accountId?: unknown;
    extension?: { issue?: { key?: unknown } };
  };
}

export function registerContext(resolver: Resolver): void {
  resolver.define("getIssueContext", async (req: ContextRequest): Promise<IssueContextResponse> => {
    const nowIso = new Date().toISOString();
    const payload = req.payload ?? {};
    const issueKey =
      sanitizeIssueKey(payload["issueKey"]) ??
      sanitizeIssueKey(req.context?.extension?.issue?.key);

    if (issueKey === null) {
      return degradedResponse(nowIso, "No issue key in the request.");
    }

    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;

    try {
      return await loadIssueContext({ issueKey, cloudId, accountId, nowIso });
    } catch {
      return degradedResponse(nowIso, "The context check failed.");
    }
  });
}

/**
 * L6: storage and recovery-queue health for the panel. Counts only: no row
 * content, no source id, no account id leaves this resolver.
 */
export interface RecoveryStatusResponse {
  storageOk: boolean;
  dlqPending: number;
  dlqExhausted: number;
  checkedAt: string;
}

export function registerRecoveryStatus(resolver: Resolver): void {
  resolver.define("getRecoveryStatus", async (req: ContextRequest): Promise<RecoveryStatusResponse> => {
    const checkedAt = new Date().toISOString();
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    if (cloudId.length === 0) {
      return { storageOk: false, dlqPending: 0, dlqExhausted: 0, checkedAt };
    }
    try {
      const store = createEntityStore({
        backend: createKvsBackend({
          client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
          beginsWith: WhereConditions.beginsWith,
        }),
        cloudId,
        clock: systemClock,
      });
      const rows = await createDlq({ store }).list(100);
      return {
        storageOk: true,
        dlqPending: rows.rows.filter((row) => row.status === "pending").length,
        dlqExhausted: rows.rows.filter((row) => row.status === "exhausted").length,
        checkedAt,
      };
    } catch {
      return { storageOk: false, dlqPending: 0, dlqExhausted: 0, checkedAt };
    }
  });
}

export function registerProfile(resolver: Resolver): void {
  resolver.define("saveHumanProfile", async (req: ContextRequest) => {
    const nowIso = new Date().toISOString();
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    if (!cloudId || !accountId) return { ok: false } as const;
    const profile = normaliseProfile(req.payload ?? {}, cloudId, accountId, nowIso);
    try {
      const store = createEntityStore({ backend: createKvsBackend({ client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"], beginsWith: WhereConditions.beginsWith }), cloudId, clock: systemClock });
      await createRepositories(store).profiles.save(profile);
      return { ok: true, profile } as const;
    } catch { return { ok: false } as const; }
  });
  resolver.define("getHumanProfile", async (req: ContextRequest) => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    const accountId = typeof req.context?.accountId === "string" ? req.context.accountId : null;
    if (!cloudId || !accountId) return null;
    try {
      const store = createEntityStore({ backend: createKvsBackend({ client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"], beginsWith: WhereConditions.beginsWith }), cloudId, clock: systemClock });
      const raw = await createRepositories(store).profiles.get(accountId);
      return raw ? normaliseProfile(raw, cloudId, accountId, new Date().toISOString()) : null;
    } catch { return null; }
  });
}
