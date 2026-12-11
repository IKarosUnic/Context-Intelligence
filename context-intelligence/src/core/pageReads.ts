/**
 * Page-read loop for the panel flow: pure, with the HTTP read injected.
 *
 * This is the exact traversal `forgeContext.ts` runs with Forge reads
 * (`asUser()`), extracted so tests can drive it with fixture outcomes
 * instead of hand-setting the counters it produces (findings M-2, M-4, H-2).
 * The adapter keeps only the part that needs Forge: building the reader.
 *
 * Counter contract (each referenced page counted once, by outcome):
 * - readable with useful content  -> pagesWithContent
 * - readable, empty text          -> pagesEmpty
 * - readable, no storage body     -> pagesBodyUnavailable
 * - 403 (forbidden)               -> pagesForbidden AND pagesUnreadable;
 *   no record is built, so no id, title or URL can leak (P11).
 * - 404 (notFound)                -> pagesNotFound, plus a placeholder so
 *   the broken-link rule can fire. The placeholder is never evidence.
 * - timeout / parse failure       -> pagesUnreadable (page_unavailable).
 * - dropped by the per-issue cap  -> pagesNotChecked, known from ingest
 *   BEFORE slicing (pagesDropped), never recomputed from a sliced list.
 */

import { missingPageRecord } from "./ingest";
import { POLICY_V1 } from "./policy";
import type { ReadOutcome } from "./authz";
import type { AssessmentCoverage, SourceRecord } from "./types";
import type { RulePage } from "./rules";

export interface PageReadResult {
  outcome: ReadOutcome;
  body?: unknown;
}

export type PageReader = (pageId: string) => Promise<PageReadResult>;

export interface PageReads {
  /** Pages read or confirmed absent, ready for runRules. */
  rulePages: RulePage[];
  /** Readable records only, in ref order (for storage and the graph). */
  readable: Array<{ record: SourceRecord; access: "readable" }>;
  /** Complete coverage counters for this request. */
  coverage: AssessmentCoverage;
}

/**
 * Read every referenced page up to the per-issue cap, in order.
 *
 * `pagesDropped` and `linksTruncated` come from ingest, computed before any
 * slicing. The cap is applied here once, to the already-sliced refs ingest
 * returned, so the dropped count cannot be lost between layers (M-2).
 */
export async function readReferencedPages(input: {
  refs: Array<{ pageId: string; url: string }>;
  pagesDropped: number;
  linksTruncated: boolean;
  issueTruncated: boolean;
  cloudId: string;
  fetchedAt: string;
  readPage: PageReader;
  ingestPage?: (body: unknown) => { record: SourceRecord } | null;
}): Promise<PageReads> {
  const refs = input.refs.slice(0, POLICY_V1.maxPagesPerIssue);
  const ingestPage =
    input.ingestPage ??
    ((body: unknown) => {
      throw new Error("readReferencedPages requires an ingestPage");
    });

  const rulePages: RulePage[] = [];
  const readable: PageReads["readable"] = [];
  let pagesWithContent = 0;
  let pagesEmpty = 0;
  let pagesBodyUnavailable = 0;
  let pagesNotFound = 0;
  let pagesForbidden = 0;
  let pagesUnreadable = 0;

  for (const ref of refs) {
    const pageResult = await input.readPage(ref.pageId);

    if (pageResult.outcome === "ok") {
      const pageIngest = ingestPage(pageResult.body);
      if (pageIngest === null) {
        // A 200 whose body cannot be parsed is an unreadable page.
        pagesUnreadable += 1;
        continue;
      }
      if (pageIngest.record.bodyState === "bodyUnavailable") {
        pagesBodyUnavailable += 1;
      } else if (pageIngest.record.hasContent === true) {
        pagesWithContent += 1;
      } else {
        pagesEmpty += 1;
      }
      readable.push({ record: pageIngest.record, access: "readable" });
      rulePages.push({ record: pageIngest.record, access: "readable" });
      continue;
    }

    if (pageResult.outcome === "forbidden") {
      // No record, no id, no title, no url. The page takes no part in a gap.
      pagesForbidden += 1;
      pagesUnreadable += 1;
      continue;
    }

    if (pageResult.outcome === "notFound") {
      // A confirmed 404 is safe to describe: the link is already in the issue.
      pagesNotFound += 1;
      rulePages.push({
        record: missingPageRecord(ref.pageId, ref.url, input.cloudId, input.fetchedAt),
        access: "notFound",
      });
      continue;
    }

    pagesUnreadable += 1;
  }

  const pagesNotChecked = input.pagesDropped;
  const pagesTruncated = pagesNotChecked > 0;
  const linksTruncated = input.linksTruncated || (input.issueTruncated && !pagesTruncated);

  const coverage: AssessmentCoverage = {
    issueRead: 1,
    pagesWithContent,
    pagesEmpty,
    pagesBodyUnavailable,
    pagesNotFound,
    pagesForbidden,
    pagesUnreadable,
    pagesNotChecked,
    linksTruncated,
    pagesTruncated,
    truncated: linksTruncated || pagesTruncated,
  };

  return { rulePages, readable, coverage };
}
