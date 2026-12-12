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
import { contradictionsBetween, type NormativeContradiction } from "../core/contradictions";
import { loadIssueContextDetailed, type LoadIssueContextInput } from "./forgeContext";
import type { SourceRecord } from "../core/types";
import type { HydratedIssueContext } from "../core/hydration";
import { systemClock } from "../core/hooks";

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
  degradedReason?: string;
  errorCode?: string;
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
    const sectionRows = await store.list<Record<string, unknown>>("ci-section", "sections:page:", 200);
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
    readable.push({ record, document });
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

  const byId = new Map(readable.map((item) => [item.record.id, item.record]));
  const discovery = matches.map((match) => ({
    ...match,
    url: byId.get(match.sourceId)?.url ?? "",
  }));

  const withIssue = [
    { sourceId: hydrated.issue.id, document: hydrated.issueDocument },
    ...hydrated.sectionTrees.map((tree) => ({ sourceId: tree.sourceId, document: tree.after })),
    ...readable.map((item) => ({
      sourceId: item.record.id,
      document: item.document,
    })),
  ];
  const contradictions = contradictionsBetween(withIssue, { maxResults: 20 });

  return {
    issueKey: hydrated.issue.id,
    checkedAt: input.nowIso,
    candidatesChecked: readable.length,
    candidatesSkipped: skipped,
    discovery,
    contradictions,
  };
}
