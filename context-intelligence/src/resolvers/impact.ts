/**
 * `getImpactReport` resolver (step 2.6, part D).
 *
 * The stored report is a candidate. This resolver re-reads the changed source
 * and every affected work item as the requesting user, and returns only what
 * that user can verify. A report never states that Jira was changed.
 */

import type Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { classifyStatus, type ReasonCode } from "../core/authz";
import { createEntityStore } from "../adapters/store";
import { createKvsBackend } from "../adapters/kvsBackend";
import { createRepositories } from "../adapters/repositories";
import { deliverImpactReport, type DeliveredImpact } from "../adapters/impactDelivery";

interface ImpactRequest {
  payload?: Record<string, unknown>;
  context?: { cloudId?: unknown };
}

export type ImpactResponse =
  | { ok: true; report: DeliveredImpact }
  | { ok: false; errorCode: ReasonCode; message: string };

const SIGNAL_ID = /^(?:imp:)?sig:[0-9a-f]{40}$/;

async function readableAsUser(
  request: () => Promise<{ ok: boolean; status: number }>,
): Promise<"ok" | "forbidden" | "notFound" | "unavailable"> {
  try {
    const response = await request();
    return classifyStatus(response.status);
  } catch {
    return "unavailable";
  }
}

function reportIdFrom(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const id = value.startsWith("imp:") ? value : `imp:${value}`;
  return SIGNAL_ID.test(id) ? id : null;
}

export function registerImpact(resolver: Resolver): void {
  resolver.define("getImpactReport", async (req: ImpactRequest): Promise<ImpactResponse> => {
    const cloudId = typeof req.context?.cloudId === "string" ? req.context.cloudId : "";
    if (cloudId.length === 0) {
      return {
        ok: false,
        errorCode: "NO_CONTEXT",
        message: "No cloud identifier was available for this site.",
      };
    }

    const reportId = reportIdFrom(req.payload?.["reportId"] ?? req.payload?.["signalId"]);
    if (reportId === null) {
      return { ok: false, errorCode: "INVALID_INPUT", message: "No report was named." };
    }

    try {
      const store = createEntityStore({
        backend: createKvsBackend({
          client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
          beginsWith: WhereConditions.beginsWith,
        }),
        cloudId,
        clock: { nowIso: () => new Date().toISOString() },
      });
      const report = await createRepositories(store).impacts.get(reportId);
      if (report === null) {
        return {
          ok: false,
          errorCode: "NOT_FOUND",
          message: "That impact report was not found.",
        };
      }

      const user = api.asUser();
      const delivered = await deliverImpactReport(report, {
        now: new Date().toISOString(),
        readIssue: async (key) => ({
          outcome: (await readableAsUser(() =>
            user.requestJira(route`/rest/api/3/issue/${key}?fields=summary`),
          )),
        }),
        readPage: async (pageId) => ({
          outcome: (await readableAsUser(() =>
            user.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`),
          )),
        }),
      });
      return { ok: true, report: delivered };
    } catch {
      return {
        ok: false,
        errorCode: "STORAGE_UNAVAILABLE",
        message: "The impact report could not be read. Try again.",
      };
    }
  });
}

/** Export for the panel: the storage key shape of an impact report. */
export function impactReportId(signalId: string): string {
  return signalId.startsWith("imp:") ? signalId : `imp:${signalId}`;
}

