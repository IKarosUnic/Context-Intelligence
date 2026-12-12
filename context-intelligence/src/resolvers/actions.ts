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
import { saveCodeIndex, type SaveCodeIndexResult } from "../adapters/codeIndex";
import type { RemediationInput } from "../rovo/remediation";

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
}
