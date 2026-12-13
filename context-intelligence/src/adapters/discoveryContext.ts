/**
 * L8: verified discovery read.
 *
 * Candidates are pages this site already read for this user, minus the pages
 * linked to the issue. Every candidate is read again `asUser()` before it is
 * scored: a 403 or a 404 removes it silently and only a count remains. The
 * pure engines then see only pages this user can read now.
 */

import api, { route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import { createEntityStore, type EntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { sectionsFromXhtml, type SectionDocument } from "../core/adfDiff";
import {
  discover,
  discoveryDocumentFrom,
  type DiscoveryMatch,
} from "../core/discovery";
import { contradictionsBetween, claimsFrom, type NormativeContradiction } from "../core/contradictions";
import {
  extractCommentDecisions,
  type CommentDecision,
  type JiraCommentInput,
} from "../core/commentDecisions";
import { loadIssueContextDetailed, type LoadIssueContextInput } from "./forgeContext";
import type { SourceRecord } from "../core/types";
import type { HydratedIssueContext } from "../core/hydration";
import { systemClock } from "../core/hooks";
import { sha256Hex } from "../core/sha256";

export interface DiscoveryMatchView extends DiscoveryMatch {
  url: string;
}

export interface DiscoveryResponse {
  issueKey: string;
  checkedAt: string;
  candidatesChecked: number;
  candidatesSkipped: number;
  discovery: DiscoveryMatchView[];
  contradictions: NormativeContradiction[];
  commentDecisions: CommentDecision[];
  commentsRead: number;
  degradedReason?: string;
  errorCode?: string;
}

export interface CommentReadResult {
  ok: boolean;
  status: number;
  comments: JiraCommentInput[];
}

export interface CommentDecisionsResponse {
  issueKey: string;
  checkedAt: string;
  commentsRead: number;
  commentsUnavailable?: boolean;
  decisions: CommentDecision[];
  degradedReason?: string;
}

interface HttpResult {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

/** One page read, reduced to what discovery needs. */
export interface PageReadResult {
  status: number;
  body?: unknown;
}

/**
 * Injectable for tests. Production passes nothing: the real read is the panel
 * read, the real store is the tenant store, and the real page read is asUser.
 */
export interface DiscoveryDeps {
  hydrate?: (input: LoadIssueContextInput) => Promise<HydratedIssueContext>;
  store?: EntityStore;
  readPage?: (pageId: string) => Promise<PageReadResult>;
  readComments?: (issueKey: string) => Promise<CommentReadResult>;
}

/**
 * Read Jira issue comments via `api.asUser()`. Any error or non-ok status
 * yields `ok: false` and an empty list; never throws or leaks payloads.
 */
export async function readIssueCommentsAsUser(issueKey: string): Promise<CommentReadResult> {
  try {
    const response: HttpResult = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=50&orderBy=-created`);
    if (!response.ok) {
      return { ok: false, status: response.status, comments: [] };
    }
    const raw = (await response.json()) as { comments?: unknown };
    const list = Array.isArray(raw?.comments) ? raw.comments : [];
    const comments: JiraCommentInput[] = [];
    for (const entry of list) {
      if (entry === null || typeof entry !== "object") {
        continue;
      }
      const item = entry as {
        id?: unknown;
        created?: unknown;
        body?: unknown;
        author?: { displayName?: unknown; accountId?: unknown } | null;
      };
      const id =
        typeof item.id === "string" || typeof item.id === "number"
          ? String(item.id)
          : "";
      if (id.length === 0) {
        continue;
      }
      comments.push({
        id,
        authorDisplayName:
          item.author && typeof item.author.displayName === "string"
            ? item.author.displayName
            : null,
        authorAccountId:
          item.author && typeof item.author.accountId === "string"
            ? item.author.accountId
            : null,
        created: typeof item.created === "string" ? item.created : "",
        body: item.body ?? null,
      });
    }
    return { ok: true, status: response.status, comments };
  } catch {
    return { ok: false, status: 0, comments: [] };
  }
}

/**
 * Run deterministic comment decision extraction over one already-hydrated
 * issue context. Only linked `page:*` documents present in `verifiedSourceIds`
 * can be targeted.
 */
export async function commentDecisionsForHydrated(
  hydrated: HydratedIssueContext,
  deps: { readComments?: (issueKey: string) => Promise<CommentReadResult> } = {},
): Promise<{
  commentsRead: number;
  commentsUnavailable: boolean;
  decisions: CommentDecision[];
}> {
  const issueKey = hydrated.response.issue?.key ?? hydrated.issue?.sourceId ?? "";
  if (issueKey.length === 0) {
    return { commentsRead: 0, commentsUnavailable: false, decisions: [] };
  }
  const verifiedPages = (hydrated.linkedDocuments ?? []).filter(
    (doc) => doc.sourceId.startsWith("page:") && hydrated.verifiedSourceIds.has(doc.sourceId),
  );
  const readResult = await (deps.readComments ?? readIssueCommentsAsUser)(issueKey);
  if (!readResult.ok) {
    return { commentsRead: 0, commentsUnavailable: true, decisions: [] };
  }
  const decisions = extractCommentDecisions({
    issueKey,
    issueUrl: hydrated.response.issue?.url ?? null,
    comments: readResult.comments,
    linkedDocuments: verifiedPages,
  });
  return {
    commentsRead: readResult.comments.length,
    commentsUnavailable: false,
    decisions,
  };
}

export async function loadCommentDecisions(
  input: LoadIssueContextInput,
  deps: {
    hydrate?: (input: LoadIssueContextInput) => Promise<HydratedIssueContext>;
    readComments?: (issueKey: string) => Promise<CommentReadResult>;
  } = {},
): Promise<CommentDecisionsResponse> {
  if (input.cloudId.length === 0) {
    return {
      issueKey: input.issueKey,
      checkedAt: input.nowIso,
      commentsRead: 0,
      decisions: [],
      degradedReason: "No cloud identifier was available for this site.",
    };
  }
  const hydrated = await (deps.hydrate ?? loadIssueContextDetailed)(input);
  if (hydrated.response.issue === null || hydrated.issue === null) {
    return {
      issueKey: input.issueKey,
      checkedAt: input.nowIso,
      commentsRead: 0,
      decisions: [],
      degradedReason: hydrated.response.degradedReason ?? "The issue could not be read.",
    };
  }
  const res = await commentDecisionsForHydrated(hydrated, { readComments: deps.readComments });
  return {
    issueKey: hydrated.response.issue.key,
    checkedAt: input.nowIso,
    commentsRead: res.commentsRead,
    ...(res.commentsUnavailable ? { commentsUnavailable: true } : {}),
    decisions: res.decisions,
  };
}

async function readPageAsUser(pageId: string): Promise<PageReadResult> {
  try {
    const response: HttpResult = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    if (!response.ok) {
      return { status: response.status };
    }
    return { status: response.status, body: await response.json() };
  } catch {
    return { status: 0 };
  }
}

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

function pageIdOf(sourceId: string): string | null {
  return /^page:(\d+)$/.exec(sourceId)?.[1] ?? null;
}

/**
 * URL of a Confluence page re-read asUser. The v2 read carries `_links.webui`
 * (relative); the parent path may be absent, so fall back to the numeric page
 * URL. Returns "" only when neither shape is present. A discovered page
 * seeded by the trigger has no stored record URL, and an empty URL would
 * disable the link action in the panel (live E2E CI-4).
 */
function pageUrlOf(body: unknown, siteUrl: string | null): string {
  if (body !== null && typeof body === "object") {
    const links = (body as { _links?: unknown })._links;
    if (links !== null && typeof links === "object") {
      const webui = (links as { webui?: unknown }).webui;
      if (typeof webui === "string" && webui.length > 0) {
        if (siteUrl !== null && siteUrl.length > 0 && !webui.startsWith("http")) {
          return `${siteUrl.replace(/\/+$/, "")}${webui.startsWith("/") ? "" : "/"}${webui}`;
        }
        return webui;
      }
    }
  }
  return "";
}

function siteUrlOf(body: unknown): string | null {
  if (body === null || typeof body !== "object") {
    return null;
  }
  const links = (body as { _links?: unknown })._links;
  if (links === null || typeof links !== "object") {
    return null;
  }
  const base = (links as { base?: unknown }).base;
  if (typeof base === "string" && /^https?:\/\//.test(base)) {
    return base.replace(/\/+$/, "");
  }
  const self = (links as { webui?: unknown }).webui;
  if (typeof self === "string" && self.startsWith("http")) {
    const match = /^(https?:\/\/[^/]+)/.exec(self);
    return match?.[1] ?? null;
  }
  return null;
}

function recordText(document: SectionDocument): string {
  const parts: string[] = [];
  for (const section of document.sections) {
    parts.push(section.headingPath.join(" "));
    for (const block of section.blocks) {
      parts.push(block.text);
    }
  }
  return parts.join("\n");
}

/**
 * Offsets are capped and every failure is a skip, never a suggestion.
 */
export async function loadDiscovery(
  input: LoadIssueContextInput,
  deps: DiscoveryDeps = {},
): Promise<DiscoveryResponse> {
  const empty: DiscoveryResponse = {
    issueKey: input.issueKey,
    checkedAt: input.nowIso,
    candidatesChecked: 0,
    candidatesSkipped: 0,
    discovery: [],
    contradictions: [],
    commentDecisions: [],
    commentsRead: 0,
  };
  if (input.cloudId.length === 0) {
    return { ...empty, degradedReason: "No cloud identifier was available for this site.", errorCode: "NO_CONTEXT" };
  }

  const hydrated = await (deps.hydrate ?? loadIssueContextDetailed)(input);
  if (hydrated.response.issue === null || hydrated.issue === null) {
    return {
      ...empty,
      degradedReason: hydrated.response.degradedReason ?? "The issue could not be read.",
      ...(hydrated.response.errorCode === undefined ? {} : { errorCode: hydrated.response.errorCode }),
    };
  }

  const linked = new Set(hydrated.pages.map((page) => page.id));
  const store =
    deps.store ??
    createEntityStore({
      backend: createKvsBackend({
        client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
        beginsWith: WhereConditions.beginsWith,
      }),
      cloudId: input.cloudId,
      clock: systemClock,
    });

  // L8 live fix: discovery must also see stored section trees whose source
  // record was never saved through a panel read. The trigger seeds the tree
  // (hashes only, no text) when a page is created or updated; this read then
  // re-reads the page asUser before scoring. A tree without a source record
  // still yields a candidate id.
  let storedSectionIds: string[] = [];
  try {
    // Section trees are stored under the source id itself (`ci-section:page:12345`),
    // see `repositories.sections.save`. The row `.id` field holds
    // `sections:page:12345`. List with the key the repository actually writes;
    // listing with `sections:page:` matches zero rows and discovery went blind.
    const sectionRows = await store.list<Record<string, unknown>>("ci-section", "page:", 200);
    storedSectionIds = sectionRows
      .map((row) => (typeof row["sourceId"] === "string" ? (row["sourceId"] as string) : ""))
      .filter((id) => id.startsWith("page:"));
  } catch {
    storedSectionIds = [];
  }

  let stored: SourceRecord[] = [];
  try {
    stored = (await store.list<Record<string, unknown>>(
      "ci-source",
      "page:",
      200,
    )) as unknown as SourceRecord[];
  } catch {
    stored = [];
  }

  const storedById = new Map(stored.filter((row) => row.kind === "confluencePage").map((row) => [row.id, row]));
  for (const id of storedSectionIds) {
    if (!storedById.has(id)) {
      storedById.set(id, {
        id,
        cloudId: input.cloudId,
        kind: "confluencePage",
        sourceId: id.slice("page:".length),
        url: "",
        title: null,
        excerpt: null,
        contentHash: "0".repeat(64),
        snapshotVersion: null,
        sourceUpdatedAt: input.nowIso,
        ingestedAt: input.nowIso,
        lastSeenAt: input.nowIso,
        bodyState: "present",
        textOwnerAccountId: null,
        statusCategory: null,
        assigneeAccountId: null,
        deleted: false,
        truncated: false,
      } as SourceRecord);
    }
  }

  const candidates = [...storedById.values()]
    .filter((row) => row.kind === "confluencePage" && !linked.has(row.id))
    .slice(0, 8);
  const readPage = deps.readPage ?? readPageAsUser;
  const readable: Array<{ record: SourceRecord; document: SectionDocument }> = [];
  let skipped = 0;
  for (const record of candidates) {
    const pageId = pageIdOf(record.id);
    if (pageId === null) {
      skipped += 1;
      continue;
    }
    const read = await readPage(pageId);
    if (read.status < 200 || read.status >= 300 || read.body === undefined) {
      skipped += 1;
      continue;
    }
    const storage = storageBodyOf(read.body);
    if (storage === null) {
      skipped += 1;
      continue;
    }
    const document = sectionsFromXhtml(storage);
    if (document.sections.length === 0) {
      skipped += 1;
      continue;
    }
    const readUrl = pageUrlOf(read.body, siteUrlOf(read.body));
    readable.push({
      record:
        record.url.length === 0 && readUrl.length > 0 ? { ...record, url: readUrl } : record,
      document,
    });
  }

  const issueText = [
    hydrated.response.issue.summary ?? "",
    recordText(hydrated.issueDocument),
  ].join("\n");
  const documents = readable.map((item) =>
    discoveryDocumentFrom(
      item.record.id,
      "confluencePage",
      item.record.title ?? item.record.id,
      item.document,
    ),
  );
  const matches = discover(
    {
      issueKey: hydrated.issue.id,
      title: hydrated.response.issue.summary ?? hydrated.issue.title ?? hydrated.issue.id,
      text: issueText,
      sections: hydrated.issueDocument.sections.map((section) => ({
        sectionId: section.sectionId,
        headingPath: [...section.headingPath],
        blocks: section.blocks.map((block) => ({ blockHash: block.blockHash, text: block.text })),
      })),
    },
    documents,
    { excludeSourceIds: linked },
  );
  // Live scoring diagnostics: the best candidate scores, whatever the
  // threshold outcome, so a 0-match round is explainable in `forge logs`.
  const probe = discover(
    {
      issueKey: hydrated.issue.id,
      title: hydrated.response.issue.summary ?? hydrated.issue.title ?? hydrated.issue.id,
      text: issueText,
      sections: hydrated.issueDocument.sections.map((section) => ({
        sectionId: section.sectionId,
        headingPath: [...section.headingPath],
        blocks: section.blocks.map((block) => ({ blockHash: block.blockHash, text: block.text })),
      })),
    },
    documents,
    { excludeSourceIds: linked, minScore: 0, minMatchedTerms: 1 },
  );

  const byId = new Map(readable.map((item) => [item.record.id, item.record]));
  const discovery = matches.map((match) => ({
    ...match,
    url: byId.get(match.sourceId)?.url ?? "",
  }));

  const withIssue = [
    { sourceId: hydrated.issue.id, document: hydrated.issueDocument },
    // L8 live fix: `sectionTrees` only carries a linked page when it changed
    // in this very read, so a later read compared the candidate against an
    // empty set and every contradiction vanished. The current linked
    // documents are always present.
    ...(hydrated.linkedDocuments ?? hydrated.sectionTrees.map((tree) => ({ sourceId: tree.sourceId, document: tree.after }))),
    ...readable.map((item) => ({
      sourceId: item.record.id,
      document: item.document,
    })),
  ];
  const contradictions = contradictionsBetween(withIssue, { maxResults: 20 });

  let commentDecisions: CommentDecision[] = [];
  let commentsRead = 0;
  try {
    const mined = await commentDecisionsForHydrated(hydrated, {
      readComments: deps.readComments,
    });
    commentDecisions = mined.decisions;
    commentsRead = mined.commentsRead;
  } catch {
    commentDecisions = [];
    commentsRead = 0;
  }

  // Coded diagnostics only (counts and scores, never page/issue text): they
  // make a live "0 matches" readable in `forge logs` without exposing data.
  // Claim counts/values per document explain a vanished contradiction
  // without ever logging the claim text itself.
  const claimDiag = withIssue.map((item) => ({
    src: item.sourceId,
    claims: claimsFrom(item.sourceId, item.document).map((c) => `${c.kind}:${c.value}`),
  }));
  const candidateIds = [...storedById.keys()];
  const candidateKinds = [...storedById.values()].map((row) => row.kind);
  console.log(
    JSON.stringify({
      ci: "discovery.outcome",
      cloudHash: sha256Hex(input.cloudId).slice(0, 8),
      candidates: candidates.length,
      candidateIds,
      candidateKinds,
      checked: readable.length,
      skipped,
      linked: linked.size,
      linkedDocs: withIssue.length - 1 - readable.length,
      discovery: discovery.length,
      contradictions: contradictions.length,
      commentDecisions: commentDecisions.length,
      commentsRead,
      probeScores: probe.map((m) => ({ src: m.sourceId, score: m.score, terms: m.matchedTerms })),
      scores: discovery.map((m) => m.score),
      matchedTerms: discovery.map((m) => m.matchedTerms.length),
      claims: claimDiag,
    }),
  );

  return {
    issueKey: hydrated.issue.id,
    checkedAt: input.nowIso,
    candidatesChecked: readable.length,
    candidatesSkipped: skipped,
    discovery,
    contradictions,
    commentDecisions,
    commentsRead,
  };
}
