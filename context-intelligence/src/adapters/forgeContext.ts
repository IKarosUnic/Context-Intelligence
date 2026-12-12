/**
 * Forge binding for the panel flow (steps 2.2–2.6).
 *
 * This is the only resolver-side file that talks to Jira, Confluence or Forge
 * storage. Everything it calls is pure and unit-tested with fixtures.
 *
 * Identity: every product read here is `asUser()`. There is no `asApp()`
 * content read in this path (P1, P5).
 *
 * 403 vs 404 (step 2.6 fix):
 * - the upstream status is classified by `classifyStatus`, never relabelled;
 * - a page the user may not read is skipped, counted, and never named;
 * - only a confirmed 404 becomes a broken-link gap;
 * - our own problem (no cloudId, bad key, storage down) has its own code.
 */

import api, { route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import {
  ingestConfluencePage,
  ingestJiraIssue,
  siteUrlFromSelf,
  type IngestContext,
} from "../core/ingest";
import { readReferencedPages } from "../core/pageReads";
import { buildGraph } from "../core/graph";
import { runRules, temporalDriftFindings } from "../core/rules";
import { blastRadius, temporalDrift } from "../core/propagation";
import { coalesceGaps } from "../core/relevance";
import { unknownLinkLiteralTelemetry } from "../core/linkLabels";
import { normaliseProfile, DEFAULT_PROFILE, type HumanProfile } from "../core/humanContext";
import { buildIssueContextResponse, degradedResponse, type IssueContextResponse } from "../core/panel";
import { classifyStatus, denialFor, type ReadOutcome, type ReasonCode } from "../core/authz";
import { POLICY_V1 } from "../core/policy";
import type { Assessment, ContextGap, SourceRecord } from "../core/types";
import { createEntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { createRepositories } from "./repositories";
import { appendAudit, buildAuditRecord } from "../core/audit";
import { systemClock, uuidIds } from "../core/hooks";

interface HttpResult {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

export { siteUrlFromSelf };

function backendFromKvs() {
  return createKvsBackend({
    client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
    beginsWith: WhereConditions.beginsWith,
  });
}

interface ReadResult {
  outcome: ReadOutcome;
  body?: unknown;
}

async function readJson(request: () => Promise<HttpResult>): Promise<ReadResult> {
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
    // A 200 with an unreadable body is not a successful read.
    return { outcome: "unavailable" };
  }
}

export interface LoadIssueContextInput {
  issueKey: string;
  cloudId: string;
  accountId: string | null;
  /** ISO timestamp from the caller; injectable for tests. */
  nowIso: string;
}

/**
 * Read, persist, analyse and return one issue panel response.
 * Storage is best effort: if a write fails, the read result is still returned,
 * because the panel must not lie about what the user can see.
 */
export async function loadIssueContext(
  input: LoadIssueContextInput,
): Promise<IssueContextResponse> {
  const { issueKey, cloudId, accountId, nowIso } = input;
  if (cloudId.length === 0) {
    return degradedResponse(nowIso, "No cloud identifier was available for this site.", {
      code: "NO_CONTEXT",
      httpStatus: 503,
    });
  }

  const user = api.asUser();
  const store = createEntityStore({ backend: backendFromKvs(), cloudId, clock: systemClock });
  const repos = createRepositories(store);

  // Previous check, best effort. A storage failure must not block the read.
  let lastCheckedAt: string | null = null;
  let previous: Assessment | null = null;
  try {
    previous = await repos.assessments.get(`jira:${issueKey}`);
    lastCheckedAt = previous?.computedAt ?? null;
  } catch {
    previous = null;
  }

  const issueResult = await readJson(() =>
    user.requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,assignee,issuetype,labels,updated,issuelinks,statuscategorychangedate`,
    ),
  );
  if (issueResult.outcome !== "ok") {
    const denial = denialFor(issueResult.outcome, "issue");
    return degradedResponse(nowIso, denial.message, {
      code: denial.code,
      httpStatus: denial.httpStatus,
      lastCheckedAt,
    });
  }

  // L6 live fix: the Jira Cloud v3 endpoint is singular (`remotelink`).
  // The plural form answers 404, which made every panel report an incomplete
  // remote-link search.
  const remoteResult = await readJson(() =>
    user.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`),
  );

  const siteUrl = siteUrlFromSelf((issueResult.body as { self?: unknown }).self);
  if (siteUrl === null) {
    return degradedResponse(nowIso, "The issue response had no site URL.", {
      code: "INTERNAL",
      httpStatus: 503,
      lastCheckedAt,
    });
  }

  const context: IngestContext = {
    cloudId,
    siteUrl,
    fetchedAt: nowIso,
    actor: "user",
    accountId,
  };
  const issueIngest = ingestJiraIssue(
    {
      issue: issueResult.body,
      // A remote-link failure is a coverage gap, not a missing link.
      remoteLinks: remoteResult.outcome === "ok" ? remoteResult.body : [],
    },
    context,
  );
  if (issueIngest === null) {
    return degradedResponse(nowIso, "The issue response could not be read.", {
      code: "INTERNAL",
      httpStatus: 503,
      lastCheckedAt,
    });
  }

  // The page loop lives in core/pageReads.ts so tests drive the real
  // traversal with fixture outcomes (M-2, M-4). This binding only supplies
  // the Forge reads, as the user, and the page ingest.
  const pageReads = await readReferencedPages({
    refs: issueIngest.pageRefs,
    pagesDropped: issueIngest.pagesDropped,
    linksTruncated: issueIngest.linksTruncated,
    issueTruncated: issueIngest.record.truncated,
    cloudId,
    fetchedAt: nowIso,
    ingestPage: (body) => ingestConfluencePage(body, context),
    readPage: async (pageId) => {
      const result = await readJson(() =>
        user.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`),
      );
      return result.body === undefined
        ? { outcome: result.outcome }
        : { outcome: result.outcome, body: result.body };
    },
  });
  const { readable, coverage } = pageReads;

  const discoveryFailed = remoteResult.outcome !== "ok";

  const gaps = runRules({
    issue: issueIngest.record,
    labels: issueIngest.labels,
    issueType: issueIngest.issueType,
    pageRefs: issueIngest.pageRefs,
    pages: pageReads.rulePages,
    linkedIssues: issueIngest.links,
    detectedAt: nowIso,
  });

  const verified = new Set<string>([issueIngest.record.id]);
  for (const page of readable) {
    verified.add(page.record.id);
  }

  let degradedReason: string | undefined;
  let errorCode: ReasonCode | undefined;

  try {
    await repos.sources.save(issueIngest.record);
    for (const page of readable) {
      await repos.sources.save(page.record);
    }

    const graph = buildGraph(
      {
        issue: issueIngest.record,
        pages: readable.map((page) => page.record),
        links: issueIngest.links,
        observedAt: nowIso,
      },
      cloudId,
    );
    for (const entity of graph.entities) {
      await repos.entities.save(entity);
    }
    for (const edge of graph.edges) {
      await repos.edges.save(edge);
    }

    const stored = await repos.gaps.listByWorkItem(issueIngest.record.id);
    for (const gap of gaps) {
      await repos.gaps.save(gap);
    }
    const nextIds = new Set(gaps.map((gap) => gap.id));
    for (const old of stored) {
      if (old.resolvedAt !== undefined || old.supersededById !== undefined) {
        continue;
      }
      if (!nextIds.has(old.id)) {
        await repos.gaps.resolve(old.id, nowIso);
      }
    }

    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId,
          actor: "user",
          action: "panel.getIssueContext",
          targetId: accountId === null ? issueKey : `${issueKey}#${accountId}`,
        },
        systemClock,
        uuidIds,
      ),
    );
  } catch {
    degradedReason = "Result shown from this request only; it was not stored.";
    errorCode = "STORAGE_UNAVAILABLE";
  }

  const driftFacts = temporalDrift(issueIngest.record, readable.map((x)=>x.record), nowIso);
  const driftGaps = temporalDriftFindings(issueIngest.record, readable.map((x)=>x.record), nowIso);
  const graphForBlast = buildGraph({ issue: issueIngest.record, pages: readable.map((page) => page.record), links: issueIngest.links, observedAt: nowIso }, cloudId);
  const blast = blastRadius(graphForBlast.edges, `work:${issueKey.toUpperCase()}`);
  const briefs = coalesceGaps(gaps, { blastScore: blast.totalScore, driftGapIds: new Set(driftGaps.map(g=>g.id)) });
  let profile: HumanProfile | null = null;
  try { const raw = accountId ? await repos.profiles.get(accountId) : null; profile = accountId ? normaliseProfile(raw ?? DEFAULT_PROFILE, cloudId, accountId, nowIso) : null; } catch { profile = null; }
  const response = buildIssueContextResponse({
    issue: issueIngest.record,
    pages: readable.map((page) => page.record),
    gaps,
    coverage,
    verifiedSourceIds: verified,
    checkedAt: nowIso,
    cloudId,
    lastCheckedAt,
    discoveryFailed,
    descriptionUnavailable: issueIngest.descriptionState !== "present",
    descriptionState: issueIngest.descriptionState,
    briefs, blastRadius: blast, temporalDrift: driftFacts, profile, linkTelemetry: unknownLinkLiteralTelemetry(issueIngest.links),
    needsSpec: issueIngest.labels.includes(POLICY_V1.needsSpecLabel),
    ...(degradedReason === undefined ? {} : { degradedReason }),
    ...(errorCode === undefined ? {} : { errorCode }),
  });

  // The assessment of this request is what a later "last checked" reads.
  try {
    if (response.assessment !== null) {
      await repos.assessments.save(response.assessment);
    }
  } catch {
    // Already reported through `degradedReason` when the earlier write failed.
  }

  return response;
}

/** Exposed for tests and for the audit trail: the rule ids in play. */
export type { ContextGap, SourceRecord };
