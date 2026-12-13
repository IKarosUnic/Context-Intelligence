/**
 * Forge binding for the panel flow (steps 2.2–2.6, L7 hydration).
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
 *
 * L7: one read serves the panel and the Rovo/MCP tools. `loadIssueContext`
 * keeps its old signature; `loadIssueContextDetailed` returns the same
 * response plus the raw gaps, verified ids, open edges and section diffs.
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
import { runRules, requirementChangeGap, temporalDriftFindings } from "../core/rules";
import { blastRadius, temporalDrift } from "../core/propagation";
import { coalesceGaps } from "../core/relevance";
import { unknownLinkLiteralTelemetry } from "../core/linkLabels";
import { normaliseProfile, DEFAULT_PROFILE, type CoordinationSignal, type HumanProfile } from "../core/humanContext";
import { relatedCodeModules, type CodeMatch } from "../core/codeContext";
import { contradictionsBetween, type NormativeContradiction } from "../core/contradictions";
import { buildProfileView, type BriefSectionInput } from "../intelligence/adapter";
import { loadCodeIndex } from "./codeIndex";
import { loadImplementationSyncProposals } from "./implementationSync";
import type { ImplementationSyncProposal } from "../core/impact";
import { buildIssueContextResponse, degradedResponse, type IssueContextResponse } from "../core/panel";
import { classifyStatus, denialFor, type ReadOutcome, type ReasonCode } from "../core/authz";
import { POLICY_V1 } from "../core/policy";
import type { Assessment, ContextGap, SourceRecord } from "../core/types";
import {
  diffSectionDocuments,
  sectionDocumentId,
  sectionsFromAdf,
  sectionsFromXhtml,
  type SectionDocument,
} from "../core/adfDiff";
import {
  emptyHydration,
  expandVerifiedBlocks,
  mergeCarriedGaps,
  type HydratedIssueContext,
  type SectionTreePair,
} from "../core/hydration";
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

/** Confluence v2 page body, storage format. Null when the shape is absent. */
function storageBodyOf(body: unknown): string | null {
  if (body === null || typeof body !== "object") {
    return null;
  }
  const container = (body as { body?: unknown }).body;
  if (container === null || typeof container !== "object") {
    return null;
  }
  const storage = (container as { storage?: unknown }).storage;
  if (storage === null || typeof storage !== "object") {
    return null;
  }
  const value = (storage as { value?: unknown }).value;
  return typeof value === "string" ? value : null;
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
  return (await loadIssueContextDetailed(input)).response;
}

/**
 * L7: the same verified read, with everything a Rovo/MCP tool needs.
 *
 * A degraded read returns an empty hydration: no gap, no edge, no record.
 */
export async function loadIssueContextDetailed(
  input: LoadIssueContextInput,
): Promise<HydratedIssueContext> {
  const { issueKey, cloudId, accountId, nowIso } = input;
  if (cloudId.length === 0) {
    return emptyHydration(
      degradedResponse(nowIso, "No cloud identifier was available for this site.", {
        code: "NO_CONTEXT",
        httpStatus: 503,
      }),
    );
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

  // L7/D8: `parent` is requested so a child issue proves its Epic in one read.
  const issueResult = await readJson(() =>
    user.requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,assignee,issuetype,labels,updated,issuelinks,statuscategorychangedate,parent`,
    ),
  );
  if (issueResult.outcome !== "ok") {
    const denial = denialFor(issueResult.outcome, "issue");
    return emptyHydration(
      degradedResponse(nowIso, denial.message, {
        code: denial.code,
        httpStatus: denial.httpStatus,
        lastCheckedAt,
      }),
    );
  }

  // L6 live fix: the Jira Cloud v3 endpoint is singular (`remotelink`).
  // The plural form answers 404, which made every panel report an incomplete
  // remote-link search.
  const remoteResult = await readJson(() =>
    user.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`),
  );

  const siteUrl = siteUrlFromSelf((issueResult.body as { self?: unknown }).self);
  if (siteUrl === null) {
    return emptyHydration(
      degradedResponse(nowIso, "The issue response had no site URL.", {
        code: "INTERNAL",
        httpStatus: 503,
        lastCheckedAt,
      }),
    );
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
    return emptyHydration(
      degradedResponse(nowIso, "The issue response could not be read.", {
        code: "INTERNAL",
        httpStatus: 503,
        lastCheckedAt,
      }),
    );
  }

  // The page loop lives in core/pageReads.ts so tests drive the real
  // traversal with fixture outcomes (M-2, M-4). This binding only supplies
  // the Forge reads, as the user, and the page ingest.
  const pageBodies = new Map<string, unknown>();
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
      if (result.outcome === "ok") {
        pageBodies.set(pageId, result.body);
      }
      return result.body === undefined
        ? { outcome: result.outcome }
        : { outcome: result.outcome, body: result.body };
    },
  });
  const { readable, coverage } = pageReads;

  // L8: the description as sections, so a contradiction can cite the exact
  // description block (`jira:KEY#hash`) and not only the issue title.
  const rawDescription = (issueResult.body as { fields?: { description?: unknown } }).fields
    ?.description;
  const issueDocument: SectionDocument =
    rawDescription !== null && typeof rawDescription === "object"
      ? sectionsFromAdf(rawDescription)
      : sectionsFromXhtml(
          issueIngest.descriptionText.length === 0
            ? "<p></p>"
            : `<p>${escapeXml(issueIngest.descriptionText)}</p>`,
        );

  const discoveryFailed = remoteResult.outcome !== "ok";

  // L7 live fix: a linked page that changed its requirement content is a gap
  // for the panel too, not only for the trigger path. The tree of the current
  // body is stored, the previous tree is read, and only a real content change
  // is diffed. The first read stores the tree and produces no gap.
  //
  // Why the trigger alone is not enough: the trigger reads the page as the
  // app, finds no edge to the issue yet, and therefore writes no gap for the
  // panel. And a panel read that overwrites the tree before diffing would
  // erase the only baseline, so the previous tree is kept here.
  const sectionTrees: SectionTreePair[] = [];
  const sectionGaps: ContextGap[] = [];
  // Current tree of every readable linked page, diff or not. Discovery and
  // contradictions need the document itself, not only a changed version.
  const linkedDocuments: Array<{ sourceId: string; document: SectionDocument }> = [];
  try {
    for (const page of readable) {
      const storage = storageBodyOf(pageBodies.get(page.record.sourceId));
      if (storage === null) {
        continue;
      }
      const next = sectionsFromXhtml(storage);
      if (next.sections.length === 0) {
        continue;
      }
      linkedDocuments.push({ sourceId: page.record.id, document: next });
      const stored = await repos.sections.get(page.record.id);
      if (stored !== null && stored.contentHash !== page.record.contentHash) {
        const before: SectionDocument = { sections: stored.sections, truncated: stored.truncated };
        const diff = diffSectionDocuments(before, next, page.record.id);
        sectionTrees.push({ sourceId: page.record.id, before, after: next, diff });
        for (const change of diff.changes) {
          const gap = requirementChangeGap(issueIngest.record, change, nowIso);
          if (gap !== null) {
            sectionGaps.push(gap);
          }
        }
      }
      // Store the current tree last. A later read then compares against the
      // version this user just saw, and a panel read after an edit still has
      // the previous tree if this write failed.
      await repos.sections.save({
        id: sectionDocumentId(page.record.id),
        cloudId,
        sourceId: page.record.id,
        contentHash: page.record.contentHash,
        sections: next.sections,
        truncated: next.truncated,
        builtAt: nowIso,
      });
    }
  } catch {
    // Storage is best effort: a failed tree write never hides the panel.
  }

  // L7: a `requirementChange` gap the trigger stored is carried into this
  // read, so the panel and Rovo report it with its block evidence instead of
  // resolving it away. Best effort: a storage failure adds nothing.
  let storedGaps: ContextGap[] = [];
  try {
    storedGaps = await repos.gaps.listByWorkItem(issueIngest.record.id);
  } catch {
    storedGaps = [];
  }
  const gaps = mergeCarriedGaps(
    [
      ...runRules({
        issue: issueIngest.record,
        labels: issueIngest.labels,
        issueType: issueIngest.issueType,
        pageRefs: issueIngest.pageRefs,
        pages: pageReads.rulePages,
        linkedIssues: issueIngest.links,
        detectedAt: nowIso,
      }),
      ...sectionGaps,
    ],
    storedGaps,
  );

  const verified = new Set<string>([issueIngest.record.id]);
  for (const page of readable) {
    verified.add(page.record.id);
  }
  // L7: a block id is verified by the page read that produced it.
  const verifiedAll = expandVerifiedBlocks(gaps, verified);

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

    for (const gap of gaps) {
      await repos.gaps.save(gap);
    }
    const nextIds = new Set(gaps.map((gap) => gap.id));
    for (const old of storedGaps) {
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

  // P1: match the indexed modules against the task and its requirements. A
  // failed or empty index yields no suggestion, never a guessed path.
  let codeMatches: CodeMatch[] = [];
  try {
    const stored = await loadCodeIndex(cloudId);
    if (stored !== null) {
      const texts = [
        issueIngest.record.title ?? "",
        issueIngest.descriptionText,
        ...gaps.map((gap) => gap.explanation),
        ...sectionTrees.flatMap((pair) => pair.diff.changes.map((change) => change.headingPath.join(" "))),
      ];
      codeMatches = relatedCodeModules(stored.index, texts);
    }
  } catch {
    codeMatches = [];
  }

  const briefSections: BriefSectionInput[] = [];
  for (const gap of gaps) {
    if (gap.sectionId === undefined || gap.headingPath === undefined || gap.changeKind === undefined) {
      continue;
    }
    if (gap.changeKind === "cosmetic") {
      continue;
    }
    const evidence: Array<{ sourceId: string; blockHash: string }> = [];
    for (const id of gap.evidenceIds) {
      const at = id.indexOf("#");
      if (at <= 0) {
        continue;
      }
      evidence.push({ sourceId: id.slice(0, at), blockHash: id.slice(at + 1) });
    }
    if (evidence.length === 0) {
      continue;
    }
    briefSections.push({
      sectionId: gap.sectionId,
      headingPath: [...gap.headingPath],
      changeKind: gap.changeKind,
      evidence,
    });
  }
  const coordinationChanges: CoordinationSignal[] = sectionTrees.flatMap((pair) =>
    pair.diff.changes
      .filter((change) => change.changeKind !== "cosmetic")
      .map((change) => ({
        sourceId: pair.sourceId,
        changedAt: nowIso,
        evidenceIds: change.evidence.map((item) => `${item.sourceId}#${item.blockHash}`),
      })),
  );
  const profileView = buildProfileView({
    profile,
    gaps,
    sections: briefSections,
    verifiedEvidenceIds: verifiedAll,
    codeMatches,
    driftCount: driftGaps.length,
    changes: coordinationChanges,
  });

  const response = buildIssueContextResponse({
    issue: issueIngest.record,
    pages: readable.map((page) => page.record),
    gaps,
    coverage,
    verifiedSourceIds: verifiedAll,
    checkedAt: nowIso,
    cloudId,
    lastCheckedAt,
    discoveryFailed,
    descriptionUnavailable: issueIngest.descriptionState !== "present",
    descriptionState: issueIngest.descriptionState,
    briefs, blastRadius: blast, temporalDrift: driftFacts, profile, profileView, codeMatches, linkTelemetry: unknownLinkLiteralTelemetry(issueIngest.links),
    contradictions: (() => {
      const docs: Array<{ sourceId: string; document: SectionDocument }> = [];
      if (verifiedAll.has(issueIngest.record.id)) {
        docs.push({ sourceId: issueIngest.record.id, document: issueDocument });
      }
      for (const doc of linkedDocuments) {
        if (verifiedAll.has(doc.sourceId)) {
          docs.push(doc);
        }
      }
      return contradictionsBetween(docs, { maxResults: 20 });
    })(),
    pendingSyncProposals: await (async (): Promise<ImplementationSyncProposal[]> => {
      try {
        return await loadImplementationSyncProposals(cloudId, issueKey, store);
      } catch {
        return [];
      }
    })(),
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

  return {
    response,
    gaps,
    verifiedSourceIds: verifiedAll,
    edges: graphForBlast.edges,
    issue: issueIngest.record,
    pages: readable.map((page) => page.record),
    sectionTrees,
    linkedDocuments,
    issueDocument,
    profile,
    codeMatches,
  };
}

/** Minimal XML escape for the plain-text description fallback. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Exposed for tests and for the audit trail: the rule ids in play. */
export type { ContextGap, SourceRecord };
