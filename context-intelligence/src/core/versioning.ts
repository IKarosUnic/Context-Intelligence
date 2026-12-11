/**
 * Content hashing and version bookkeeping (tests V1–V7).
 *
 * One hash function, one canonical form per source kind. Same meaning gives the
 * same hash; a formatting change that renders the same text does not.
 *
 * Determinism rules:
 * - fixed field order, one line per field;
 * - sorted lists (labels, links) so order does not matter;
 * - text is normalised before hashing;
 * - no clock, no randomness, no locale-dependent comparison.
 */

import { sha256Hex } from "./sha256";
import { collapseWhitespace, normaliseLines, toExcerpt, toTitle } from "./text";
import type { SourceRecord, StatusCategory } from "./types";

export interface IssueHashInput {
  summary: string;
  descriptionText: string;
  statusCategory: StatusCategory | null;
  assigneeAccountId: string | null;
  labels: string[];
  links: Array<{ key: string; type: string }>;
}

export interface PageHashInput {
  spaceId: string;
  title: string;
  bodyText: string;
}

/** Locale-independent sort so the hash is stable on any machine. */
function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function canonicalIssueInput(input: IssueHashInput): string {
  const labels = sortedUnique(input.labels.map((l) => collapseWhitespace(l)));
  const links = sortedUnique(
    input.links.map((l) => `${l.type} ${collapseWhitespace(l.key).toUpperCase()}`),
  );

  return [
    `summary:${collapseWhitespace(input.summary)}`,
    `description:${normaliseLines(input.descriptionText)}`,
    `status:${input.statusCategory ?? ""}`,
    `assignee:${input.assigneeAccountId ?? ""}`,
    `labels:${labels.join(",")}`,
    `links:${links.join(";")}`,
  ].join("\n");
}

export function canonicalPageInput(input: PageHashInput): string {
  return [
    `space:${collapseWhitespace(input.spaceId)}`,
    `title:${collapseWhitespace(input.title)}`,
    `body:${normaliseLines(input.bodyText)}`,
  ].join("\n");
}

export function hashIssue(input: IssueHashInput): string {
  return sha256Hex(canonicalIssueInput(input));
}

export function hashPage(input: PageHashInput): string {
  return sha256Hex(canonicalPageInput(input));
}

export function hashText(input: string): string {
  return sha256Hex(input);
}

export interface VersionResult {
  record: SourceRecord;
  /** True only when the content hash changed. */
  changed: boolean;
  /**
   * True when the record carries a persistable difference at the same hash:
   * refreshed `hasContent`, `bodyState`, `truncated`, `lastSeenAt` or
   * `deleted` (finding M-1). Same hash, so no new generation and no
   * `previousHash` churn; the refreshed row must still be written, or a
   * legacy row keeps its stale content facts forever.
   */
  refreshed: boolean;
}

/**
 * Merge an incoming read into the stored record.
 *
 * - Same hash: keep the stored record, refresh `lastSeenAt`. No signal, no
 *   `previousHash` churn. This is the idempotency rule for re-ingestion.
 * - Different hash: `previousHash` becomes the old hash. One generation only.
 * - The new read always wins on `bodyState`, `truncated`, and timestamps,
 *   because those describe the latest observation.
 */
export function applySourceVersion(
  existing: SourceRecord | null,
  incoming: SourceRecord,
): VersionResult {
  if (existing === null) {
    return { record: incoming, changed: true, refreshed: true };
  }

  if (existing.contentHash === incoming.contentHash) {
    const refreshedFields = [
      existing.bodyState !== incoming.bodyState,
      existing.hasContent !== incoming.hasContent,
      existing.truncated !== incoming.truncated,
      existing.lastSeenAt !== incoming.lastSeenAt,
      existing.deleted !== incoming.deleted,
      existing.confluenceStatus !== incoming.confluenceStatus,
      existing.confluenceSubtype !== incoming.confluenceSubtype,
    ].some(Boolean);
    return {
      record: {
        ...existing,
        // Content facts always describe the latest observation (like
        // `bodyState`): a legacy row without `hasContent` must not survive a
        // re-read unchanged, and a changed observation wins immediately.
        bodyState: incoming.bodyState,
        hasContent: incoming.hasContent,
        truncated: incoming.truncated,
        lastSeenAt: incoming.lastSeenAt,
        deleted: incoming.deleted,
        confluenceStatus: incoming.confluenceStatus,
        confluenceSubtype: incoming.confluenceSubtype,
      },
      changed: false,
      refreshed: refreshedFields,
    };
  }

  const { previousHash: _previous, ...rest } = incoming;
  return {
    record: { ...rest, previousHash: existing.contentHash },
    changed: true,
    refreshed: true,
  };
}

/** Normalise a raw description/title into a stored excerpt and title. */
export function buildTextFields(input: {
  title: string | null;
  bodyText: string | null;
}): { title: string | null; excerpt: string | null } {
  if (input.title === null) {
    return { title: null, excerpt: null };
  }
  const title = toTitle(input.title).value;
  const excerpt = input.bodyText === null ? null : toExcerpt(input.bodyText).value;
  return { title, excerpt };
}
