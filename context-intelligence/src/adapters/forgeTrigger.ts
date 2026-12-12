/**
 * Forge wiring for product triggers (step 2.6).
 *
 * Only this file touches `api.asApp()`. Two rules:
 * - an app read supplies ids, versions, timestamps and hashes, never text;
 * - the event payload supplies an id only.
 *
 * The handler never throws and never logs content. It returns a small coded
 * result and writes the rest to storage.
 */

import api, { route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { classifyStatus } from "../core/authz";
import { cloudIdFromContext } from "../core/events";
import { siteUrlFromSelf } from "../core/ingest";
import { createEntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { createRepositories } from "./repositories";
import { processEvent, type PipelineOutcome, type SourceRead } from "./eventPipeline";
import { createDlq } from "./dlq";
import { sha256Hex } from "../core/sha256";

interface HttpResult {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

async function readJson(request: () => Promise<HttpResult>): Promise<SourceRead> {
  let response: HttpResult;
  try {
    response = await request();
  } catch {
    return { outcome: "unavailable" };
  }
  if (!response.ok) {
    return { outcome: classifyStatus(response.status) };
  }
  try {
    return { outcome: "ok", body: await response.json() };
  } catch {
    return { outcome: "unavailable" };
  }
}

/** Confluence base URL from a page payload, or null. */
function siteUrlFromPage(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const links = (body as { _links?: Record<string, unknown> })._links;
  if (links === undefined) {
    return null;
  }
  const base = typeof links.base === "string" ? links.base : null;
  if (base !== null && /^https?:\/\//.test(base)) {
    return base.replace(/\/+$/, "");
  }
  const webui = typeof links.webui === "string" ? links.webui : null;
  if (webui !== null && /^https?:\/\//.test(webui)) {
    return siteUrlFromSelf(webui);
  }
  return null;
}

/**
 * Handle one product event.
 * `product` is fixed per trigger module, so a Confluence event can never be
 * processed by the Jira handler by mistake.
 */
export async function handleProductEvent(
  product: "jira" | "confluence",
  event: unknown,
  context: unknown,
): Promise<PipelineOutcome> {
  const contextRecord =
    typeof context === "object" && context !== null ? (context as Record<string, unknown>) : {};
  const cloudId =
    cloudIdFromContext(contextRecord.cloudId) ??
    cloudIdFromContext(contextRecord.installContext) ??
    cloudIdFromContext(contextRecord.installation);

  if (cloudId === null) {
    // No tenant: write nothing, invent nothing.
    return {
      status: "rejected",
      eventType: null,
      sourceId: null,
      signalId: null,
      impactId: null,
      reason: "NO_INSTALL_CONTEXT",
      gapsCreated: 0,
      gapsResolved: 0,
      attempts: 0,
    };
  }

  const siteUrlRef: { value: string | null } = { value: null };
  const store = createEntityStore({
    backend: createKvsBackend({
      client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
      beginsWith: WhereConditions.beginsWith,
    }),
    cloudId,
    clock: { nowIso: () => new Date().toISOString() },
  });

  const cloudHash = sha256Hex(cloudId).slice(0, 8);
  const outcome = await processEvent(event, {
    cloudId,
    store,
    repos: createRepositories(store),
    // L3: a transient read or storage failure is queued for the hourly sweep.
    dlq: createDlq({ store }),
    get siteUrl() {
      return siteUrlRef.value;
    },
    now: new Date().toISOString(),
    readIssue: async (sourceId) => {
      const result = await readJson(() =>
        api
          .asApp()
          .requestJira(
            route`/rest/api/3/issue/${sourceId}?fields=summary,status,assignee,issuetype,labels,updated,issuelinks,description`,
          ),
      );
      if (result.outcome === "ok") {
        siteUrlRef.value = siteUrlFromSelf((result.body as { self?: unknown }).self) ?? siteUrlRef.value;
      }
      return result;
    },
    readPage: async (sourceId) => {
      const result = await readJson(() =>
        api.asApp().requestConfluence(route`/wiki/api/v2/pages/${sourceId}?body-format=storage`),
      );
      if (result.outcome === "ok") {
        siteUrlRef.value = siteUrlFromPage(result.body) ?? siteUrlRef.value;
      }
      return result;
    },
  });
  console.log(JSON.stringify({ ci: "trigger.cloud", product, cloudHash }));
  return outcome;
}

/** Wrap a product handler so a thrown error becomes a coded result. */
export function productTrigger(product: "jira" | "confluence") {
  return async (event: unknown, context: unknown): Promise<PipelineOutcome> => {
    try {
      const outcome = await handleProductEvent(product, event, context);
      // Coded diagnostics only: status, reason and id counts. Never payload
      // text, titles or bodies (see module header).
      console.log(
        JSON.stringify({
          ci: "trigger.outcome",
          product,
          status: outcome.status,
          reason: outcome.reason,
          sourceId: outcome.sourceId,
          gapsCreated: outcome.gapsCreated,
          gapsResolved: outcome.gapsResolved,
        }),
      );
      return outcome;
    } catch {
      return {
        status: "failed",
        eventType: null,
        sourceId: null,
        signalId: null,
        impactId: null,
        reason: "INTERNAL",
        gapsCreated: 0,
        gapsResolved: 0,
        attempts: 0,
      };
    }
  };
}
