/**
 * Ingestion: raw Jira and Confluence payloads to SourceRecord.
 *
 * Pure functions. No HTTP, no clock, no storage. Every field that a user may
 * see is set only for a user read (P5): an app-identity read stores ids,
 * versions, timestamps and hashes, and no text.
 *
 * Deterministic: the same payload and context give the same record, except for
 * the timestamps passed in by the caller.
 */

import { adfToText, extractAdfPageLinks, pageIdFromUrl, type PageLink } from "./adf";
import { hashIssue, hashPage } from "./versioning";
import { buildTextFields } from "./versioning";
import { normaliseLines } from "./text";
import { POLICY_V1 } from "./policy";
import { xhtmlToText } from "./xhtml";
import type { BodyState, SourceRecord, StatusCategory } from "./types";

export type Actor = "user" | "app";

export interface IngestContext {
  cloudId: string;
  /** Site base URL, e.g. https://team.atlassian.net. No trailing slash. */
  siteUrl: string;
  fetchedAt: string;
  actor: Actor;
  /** Who read the text. Required when `actor` is `user`. */
  accountId?: string | null;
}

export type DescriptionState = "present" | "absent" | "unreadable";

export interface IssueLinkRef {
  key: string;
  /** Raw link type name, lower-cased later: blocks, depends on, relates to… Kept for hashing/back-compat. */
  type: string;
  /** Exact inward literal from the payload type (L1-D), or null when absent. Never guessed. */
  inwardLabel?: string | null;
  /** Exact outward literal from the payload type (L1-D), or null when absent. Never guessed. */
  outwardLabel?: string | null;
  direction: "inward" | "outward";
  /**
   * L7/D8: set only when this entry comes from the Jira `parent` field.
   * It is hierarchy, not a link type, so it is never matched by a literal.
   */
  hierarchy?: "parent";
  /** Present when the payload included the linked issue's status. */
  statusCategory?: StatusCategory | null;
  updatedAt?: string;
}

export interface IssueIngest {
  record: SourceRecord;
  labels: string[];
  issueType: string | null;
  descriptionText: string;
  /**
   * State fact only (decision D6): the converted description text was empty.
   * No gap is created from this alone; a declared policy may later use it.
   * The text itself is never stored beyond the existing excerpt rules.
   */
  descriptionEmpty: boolean;
  /**
   * L1-A state fact: "present" field read (may be empty/null text),
   * "absent" field key missing (not on screen / not requested / filtered),
   * "unreadable" field present but malformed/non-ADF. Only "present" lets
   * the panel claim the description was checked. Absent/unreadable must
   * yield unknown + insufficient_evidence, never treated as empty.
   */
  descriptionState: DescriptionState;
  links: IssueLinkRef[];
  pageRefs: PageLink[];
  /** Referenced pages dropped by the per-issue cap (known before slicing). */
  pagesDropped: number;
  /** True when issue-link reading hit its cap. */
  linksTruncated: boolean;
}

export interface PageIngest {
  record: SourceRecord;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const PAGE_ID = /^\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function statusCategoryOf(value: unknown): StatusCategory | null {
  const key = isRecord(value) ? str(value.key) : null;
  return key === "new" || key === "indeterminate" || key === "done" ? key : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function trimSiteUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

/** Base URL from an issue `self` link: no config, no invented context field. */
export function siteUrlFromSelf(self: unknown): string | null {
  if (typeof self !== "string") {
    return null;
  }
  const match = /^(https?:\/\/[^/]+)\//.exec(self);
  return match?.[1] ?? null;
}

/**
 * A placeholder for a page that answered 404.
 * It holds an id and a url, states that it has no body, and is never stored as a
 * source record or shown as evidence. It exists so the broken-link rule can see
 * a confirmed absence without inventing a page.
 */
export function missingPageRecord(
  pageId: string,
  url: string,
  cloudId: string,
  at: string,
): SourceRecord {
  return {
    id: `page:${pageId}`,
    cloudId,
    kind: "confluencePage",
    sourceId: pageId,
    url: toUrlValue(url),
    title: null,
    excerpt: null,
    contentHash: "0".repeat(64),
    snapshotVersion: null,
    sourceUpdatedAt: at,
    ingestedAt: at,
    lastSeenAt: at,
    bodyState: "unreadable",
    textOwnerAccountId: null,
    statusCategory: null,
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
    hasContent: false,
    confluenceStatus: null,
    confluenceSubtype: null,
  };
}

function toUrlValue(url: string): string {
  return url.length > POLICY_V1.urlChars ? url.slice(0, POLICY_V1.urlChars) : url;
}

/**
 * A page the issue links to but the app has not read.
 * It carries an id and a url so the graph can hold the relationship, and it
 * states that it has no body. No text is invented.
 */
export function linkedPageRecord(
  pageId: string,
  url: string,
  cloudId: string,
  at: string,
): SourceRecord {
  return missingPageRecord(pageId, url, cloudId, at);
}

/** Jira issue JSON (REST v3) plus optional remote links. */
function descriptionStateOf(fields: Record<string, unknown>, descriptionText: string): DescriptionState {
  if (!("description" in fields)) return "absent";
  const d = fields.description;
  if (d === null) return "present"; // explicitly null: field present, no text (D6 empty)
  if (typeof d === "string") {
    // Plain-string form is readable only when it yields text; an empty /
    // whitespace string carries no description the extractor can prove.
    return normaliseLines(descriptionText).length > 0 ? "present" : "unreadable";
  }
  if (isRecord(d)) {
    if (d.type === "doc" || Array.isArray(d.content)) return "present";
    return "unreadable";
  }
  return "unreadable";
}

export function ingestJiraIssue(
  input: { issue: unknown; remoteLinks?: unknown },
  context: IngestContext,
): IssueIngest | null {
  if (!isRecord(input.issue)) {
    return null;
  }
  const key = str(input.issue.key)?.toUpperCase() ?? null;
  if (key === null || !ISSUE_KEY.test(key)) {
    return null;
  }
  const fields = isRecord(input.issue.fields) ? input.issue.fields : {};

  const summary = str(fields.summary) ?? "";
  const descriptionNode = fields.description;
  // Plain-string descriptions (non-ADF runtimes) are readable text as-is;
  // adfToText only understands ADF nodes. This keeps L1-A state and the
  // extracted text in agreement (review A1).
  const descriptionText =
    typeof descriptionNode === "string"
      ? descriptionNode
      : isRecord(descriptionNode)
        ? adfToText(descriptionNode)
        : "";
  const labels = asArray(fields.labels)
    .filter((l): l is string => typeof l === "string")
    .slice(0, 200);
  const statusCategory = statusCategoryOf(isRecord(fields.status) ? fields.status.statusCategory : null);
  const statusName = isRecord(fields.status) ? str(fields.status.name) : null;
  const startedAt = statusCategory === "indeterminate" || statusCategory === "done"
    ? str(fields.statuscategorychangedate)
    : null;
  const assigneeAccountId = isRecord(fields.assignee) ? str(fields.assignee.accountId) : null;
  const issueType = isRecord(fields.issuetype) ? str(fields.issuetype.name) : null;
  const sourceUpdatedAt = str(fields.updated) ?? context.fetchedAt;

  const links: IssueLinkRef[] = [];
  let linkTruncated = false;
  for (const raw of asArray(fields.issuelinks)) {
    if (links.length >= POLICY_V1.maxIssueLinks) {
      linkTruncated = true;
      break;
    }
    if (!isRecord(raw)) {
      continue;
    }
    const type = isRecord(raw.type) ? str(raw.type.name) ?? "relates to" : "relates to";
    const outward = isRecord(raw.outwardIssue) ? raw.outwardIssue : null;
    const inward = isRecord(raw.inwardIssue) ? raw.inwardIssue : null;
    const target = outward ?? inward;
    const targetKey = isRecord(target) ? str(target.key)?.toUpperCase() ?? null : null;
    if (targetKey === null || !ISSUE_KEY.test(targetKey)) {
      continue;
    }
    const targetFields = isRecord(target) && isRecord(target.fields) ? target.fields : {};
    const rawType = isRecord(raw.type) ? raw.type : {};
    links.push({
      key: targetKey,
      type: type.toLowerCase(),
      inwardLabel: str(rawType.inward),
      outwardLabel: str(rawType.outward),
      direction: outward !== null ? "outward" : "inward",
      statusCategory: statusCategoryOf(
        isRecord(targetFields.status) ? targetFields.status.statusCategory : null,
      ),
      updatedAt: str(targetFields.updated) ?? undefined,
    });
  }

  // L7/D8: the Jira `parent` field is hierarchy, read only when present.
  // An absent or unreadable parent adds no link and no edge.
  const parentNode = isRecord(fields.parent) ? fields.parent : null;
  const parentKey = parentNode === null ? null : str(parentNode.key)?.toUpperCase() ?? null;
  if (
    parentKey !== null &&
    ISSUE_KEY.test(parentKey) &&
    links.length < POLICY_V1.maxIssueLinks
  ) {
    const parentFields = isRecord(parentNode?.fields) ? parentNode.fields : {};
    links.push({
      key: parentKey,
      type: "parent",
      inwardLabel: null,
      outwardLabel: null,
      direction: "outward",
      hierarchy: "parent",
      statusCategory: statusCategoryOf(
        isRecord(parentFields.status) ? parentFields.status.statusCategory : null,
      ),
      updatedAt: str(parentFields.updated) ?? undefined,
    });
  } else if (parentKey !== null && ISSUE_KEY.test(parentKey)) {
    linkTruncated = true;
  }

  const pageRefs: PageLink[] = [];
  const seenPages = new Set<string>();
  for (const link of extractAdfPageLinks(descriptionNode)) {
    if (!seenPages.has(link.pageId)) {
      seenPages.add(link.pageId);
      pageRefs.push(link);
    }
  }
  for (const raw of asArray(input.remoteLinks)) {
    if (!isRecord(raw) || !isRecord(raw.object)) {
      continue;
    }
    const url = str(raw.object.url);
    if (url === null) {
      continue;
    }
    const absolute = url.startsWith("http") ? url : `${trimSiteUrl(context.siteUrl)}${url.startsWith("/") ? "" : "/"}${url}`;
    const pageId = pageIdFromUrl(absolute);
    if (pageId !== null && !seenPages.has(pageId)) {
      seenPages.add(pageId);
      pageRefs.push({ pageId, url: absolute });
    }
  }

  const text =
    context.actor === "user"
      ? buildTextFields({ title: summary, bodyText: descriptionText })
      : { title: null, excerpt: null };
  const textOwnerAccountId = text.title === null ? null : context.accountId ?? null;

  const contentHash = hashIssue({
    summary,
    descriptionText,
    statusCategory,
    assigneeAccountId,
    labels,
    links: [
      ...links.map((l) => ({
        key: l.key,
        // L1-D review X1: hash the exact literals + direction so a literal
        // change is a content change, not a silent same-hash refresh.
        type: `${l.type}|${l.direction}|${(l.inwardLabel ?? "").trim().toLowerCase()}|${(l.outwardLabel ?? "").trim().toLowerCase()}`,
      })),
      ...pageRefs.map((p) => ({ key: `page:${p.pageId}`, type: "documents" })),
    ],
  });

  const record: SourceRecord = {
    id: `jira:${key}`,
    cloudId: context.cloudId,
    kind: "jiraIssue",
    sourceId: key,
    url: `${trimSiteUrl(context.siteUrl)}/browse/${key}`,
    title: text.title,
    excerpt: text.excerpt,
    contentHash,
    snapshotVersion: sourceUpdatedAt,
    sourceUpdatedAt,
    ingestedAt: context.fetchedAt,
    lastSeenAt: context.fetchedAt,
    bodyState: "present",
    textOwnerAccountId,
    statusCategory,
    statusName,
    startedAt,
    descriptionState: descriptionStateOf(fields, descriptionText),
    assigneeAccountId,
    deleted: false,
    truncated: linkTruncated || pageRefs.length > POLICY_V1.maxPagesPerIssue,
  };

  return {
    record,
    labels,
    issueType,
    descriptionText,
    descriptionEmpty: normaliseLines(descriptionText).length === 0,
    descriptionState: descriptionStateOf(fields, descriptionText),
    links,
    pageRefs: pageRefs.slice(0, POLICY_V1.maxPagesPerIssue),
    // Computed before the slice above discards the information: the count of
    // referenced pages the per-issue cap dropped without any read attempt.
    pagesDropped: Math.max(0, pageRefs.length - POLICY_V1.maxPagesPerIssue),
    linksTruncated: linkTruncated,
  };
}

/**
 * Confluence page JSON (REST v2, body-format=storage).
 * A missing body is `bodyUnavailable`, never an empty body that looks unchanged.
 */
export function ingestConfluencePage(input: unknown, context: IngestContext): PageIngest | null {
  if (!isRecord(input)) {
    return null;
  }
  const id = str(input.id);
  if (id === null || !PAGE_ID.test(id)) {
    return null;
  }

  const title = str(input.title) ?? "";
  const spaceId = str(input.spaceId) ?? "";
  const version = isRecord(input.version) ? input.version : {};
  const versionNumber = typeof version.number === "number" ? String(version.number) : null;
  const sourceUpdatedAt = str(version.createdAt) ?? context.fetchedAt;

  const body = isRecord(input.body) && isRecord(input.body.storage) ? input.body.storage : null;
  const storageValue = body === null ? null : str(body.value);
  const bodyState: BodyState = storageValue === null ? "bodyUnavailable" : "present";
  const bodyText = storageValue === null ? "" : xhtmlToText(storageValue);

  const webui = isRecord(input._links) ? str(input._links.webui) : null;
  const url =
    webui === null
      ? `${trimSiteUrl(context.siteUrl)}/wiki/pages/${id}`
      : webui.startsWith("http")
        ? webui
        : `${trimSiteUrl(context.siteUrl)}${webui.startsWith("/") ? "" : "/"}${webui}`;

  const text =
    context.actor === "user"
      ? buildTextFields({ title, bodyText: bodyText.length > 0 ? bodyText : null })
      : { title: null, excerpt: null };
  const textOwnerAccountId = text.title === null ? null : context.accountId ?? null;

  const record: SourceRecord = {
    id: `page:${id}`,
    cloudId: context.cloudId,
    kind: "confluencePage",
    sourceId: id,
    url,
    title: text.title,
    excerpt: text.excerpt,
    contentHash: hashPage({ spaceId, title, bodyText }),
    snapshotVersion: versionNumber,
    sourceUpdatedAt,
    ingestedAt: context.fetchedAt,
    lastSeenAt: context.fetchedAt,
    bodyState,
    textOwnerAccountId,
    statusCategory: null,
    assigneeAccountId: null,
    deleted: false,
    truncated: false,
    hasContent: bodyState === "present" && normaliseLines(bodyText).length > 0,
    confluenceStatus: str(input.status),
    confluenceSubtype: str(input.subtype),
  };

  return { record };
}
