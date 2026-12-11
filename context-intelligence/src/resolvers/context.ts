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
